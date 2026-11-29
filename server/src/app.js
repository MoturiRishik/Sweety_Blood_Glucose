const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { SLOTS, SLOT_LABELS, MAX_PER_DAY, HttpError, todayIn, isValidDate, validateReading } = require('./validation');
const { rangesFor, stats } = require('./reports');

const COLS = 'id, reading_date, slot, value';
// pg returns DATE as a string (see db.js); other drivers may return a Date, so normalise.
const toDay = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const shape = (r) => ({ id: r.id, date: toDay(r.reading_date), slot: r.slot, value: r.value });
const slotOrder = (a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot);

function createApp(pool, opts = {}) {
  const secret = opts.jwtSecret || process.env.JWT_SECRET || 'dev-secret';
  const tz = opts.timezone || process.env.APP_TIMEZONE || 'Asia/Kolkata';
  const app = express();
  app.use(cors());
  app.use(express.json());
  const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
  const sign = (u) => jwt.sign({ id: u.id }, secret, { expiresIn: '7d' });

  const auth = (req, res, next) => {
    try {
      req.userId = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), secret).id;
      next();
    } catch { res.status(401).json({ error: 'Please log in.' }); }
  };

  // ---- Auth ----
  app.post('/api/auth/register', wrap(async (req, res) => {
    const { name, email, password } = req.body || {};
    if (!name || !String(name).trim()) throw new HttpError(400, 'Please enter your name.', 'name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')) throw new HttpError(400, 'Please enter a valid email.', 'email');
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters.', 'password');
    const mail = email.toLowerCase();
    const exists = await pool.query('SELECT id FROM users WHERE email=$1', [mail]);
    if (exists.rows.length) throw new HttpError(409, 'An account with this email already exists.', 'email');
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query('INSERT INTO users (name,email,password_hash) VALUES ($1,$2,$3) RETURNING id,name,email', [String(name).trim(), mail, hash]);
    res.status(201).json({ token: sign(rows[0]), user: rows[0] });
  }));

  app.post('/api/auth/login', wrap(async (req, res) => {
    const { email, password } = req.body || {};
    const { rows } = await pool.query('SELECT * FROM users WHERE email=$1', [String(email || '').toLowerCase()]);
    const u = rows[0];
    if (!u || !(await bcrypt.compare(String(password || ''), u.password_hash)))
      throw new HttpError(401, 'Invalid email or password.');
    res.json({ token: sign(u), user: { id: u.id, name: u.name, email: u.email } });
  }));

  // ---- Readings ----
  // Checks the rules that need existing data: max per day and one reading per slot.
  async function checkDay(userId, r, excludeId) {
    const { rows } = await pool.query('SELECT id, slot FROM readings WHERE user_id=$1 AND reading_date=$2', [userId, r.date]);
    const others = rows.filter((x) => x.id !== excludeId);
    if (others.length >= MAX_PER_DAY) throw new HttpError(400, `You can add only ${MAX_PER_DAY} readings per day.`, 'date');
    if (others.some((x) => x.slot === r.slot))
      throw new HttpError(409, `You already have an ${SLOT_LABELS[r.slot]} reading for this date.`, 'slot');
  }

  app.get('/api/readings', auth, wrap(async (req, res) => {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const total = Number((await pool.query('SELECT COUNT(*) AS c FROM readings WHERE user_id=$1', [req.userId])).rows[0].c);
    const { rows } = await pool.query(
      `SELECT ${COLS} FROM readings WHERE user_id=$1 ORDER BY reading_date DESC, id LIMIT $2 OFFSET $3`,
      [req.userId, limit, (page - 1) * limit]);
    res.json({ data: rows.map(shape), page, limit, total });
  }));

  app.post('/api/readings', auth, wrap(async (req, res) => {
    const r = validateReading(req.body || {}, todayIn(tz));
    await checkDay(req.userId, r);
    const { rows } = await pool.query(
      `INSERT INTO readings (user_id, reading_date, slot, value) VALUES ($1,$2,$3,$4) RETURNING ${COLS}`,
      [req.userId, r.date, r.slot, r.value]);
    res.status(201).json(shape(rows[0]));
  }));

  app.put('/api/readings/:id', auth, wrap(async (req, res) => {
    const id = Number(req.params.id);
    const found = await pool.query('SELECT id FROM readings WHERE id=$1 AND user_id=$2', [id, req.userId]);
    if (!found.rows.length) throw new HttpError(404, 'Reading not found.');
    const r = validateReading(req.body || {}, todayIn(tz));
    await checkDay(req.userId, r, id);
    const { rows } = await pool.query(
      `UPDATE readings SET reading_date=$1, slot=$2, value=$3 WHERE id=$4 AND user_id=$5 RETURNING ${COLS}`,
      [r.date, r.slot, r.value, id, req.userId]);
    res.json(shape(rows[0]));
  }));

  app.delete('/api/readings/:id', auth, wrap(async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM readings WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.userId]);
    if (!rowCount) throw new HttpError(404, 'Reading not found.');
    res.status(204).end();
  }));

  // ---- Reports: daily | month-to-date | monthly ----
  app.get('/api/reports/:type', auth, wrap(async (req, res) => {
    const date = req.query.date || todayIn(tz);
    if (!isValidDate(date)) throw new HttpError(400, 'Please enter a valid date.', 'date');
    if (date > todayIn(tz)) throw new HttpError(400, 'Date cannot be in the future.', 'date');
    const range = rangesFor(date)[req.params.type];
    if (!range) throw new HttpError(404, 'Unknown report type.');
    const { rows } = await pool.query(
      `SELECT ${COLS} FROM readings WHERE user_id=$1 AND reading_date>=$2 AND reading_date<=$3 ORDER BY reading_date`,
      [req.userId, range.from, range.to]);
    const body = { type: req.params.type, ...range, ...stats(rows.map((x) => x.value)) };
    const list = rows.map(shape);
    if (req.params.type === 'daily') body.readings = list.sort(slotOrder);
    res.json(body);
  }));

  // ---- Errors ----
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err.status) return res.status(err.status).json({ error: err.message, field: err.field });
    if (err.code === '23505') return res.status(409).json({ error: 'That reading already exists.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
module.exports = { createApp };
