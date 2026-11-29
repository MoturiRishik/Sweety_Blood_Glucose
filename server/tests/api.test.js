const request = require('supertest');
const { newDb } = require('pg-mem');
const { createApp } = require('../src/app');
const { initSchema } = require('../src/db');
const { rangesFor, stats } = require('../src/reports');

async function setup() {
  const { Pool } = newDb().adapters.createPg();
  const pool = new Pool();
  await initSchema(pool);
  return { pool, app: createApp(pool, { jwtSecret: 't', timezone: 'UTC' }) };
}
async function signup(app, email = 'a@test.com') {
  const res = await request(app).post('/api/auth/register').send({ name: 'Ann', email, password: 'password1' });
  return res.body.token;
}
const add = (app, token, body) => request(app).post('/api/readings').set('Authorization', `Bearer ${token}`).send(body);
const get = (app, token, url) => request(app).get(url).set('Authorization', `Bearer ${token}`);

describe('auth', () => {
  test('registers with a bcrypt-hashed password and logs in', async () => {
    const { app, pool } = await setup();
    await signup(app);
    const { rows } = await pool.query('SELECT password_hash FROM users');
    expect(rows[0].password_hash).not.toBe('password1');
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
    const res = await request(app).post('/api/auth/login').send({ email: 'A@test.com', password: 'password1' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });
  test('rejects duplicate email, short password and wrong password', async () => {
    const { app } = await setup();
    await signup(app);
    expect((await request(app).post('/api/auth/register').send({ name: 'x', email: 'a@test.com', password: 'password1' })).status).toBe(409);
    expect((await request(app).post('/api/auth/register').send({ name: 'x', email: 'b@test.com', password: 'short' })).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email: 'a@test.com', password: 'nope' })).status).toBe(401);
  });
  test('readings require a token', async () => {
    const { app } = await setup();
    expect((await request(app).get('/api/readings')).status).toBe(401);
  });
});

describe('reading validation', () => {
  test.each([
    [{ date: '2026-10-01', slot: 'morning' }, 'Please enter a glucose value.'],
    [{ value: '', date: '2026-10-01', slot: 'morning' }, 'Please enter a glucose value.'],
    [{ value: 39, date: '2026-10-01', slot: 'morning' }, 'Value must be between 40 and 600 mg/dl.'],
    [{ value: 601, date: '2026-10-01', slot: 'morning' }, 'Value must be between 40 and 600 mg/dl.'],
    [{ value: 120.5, date: '2026-10-01', slot: 'morning' }, 'Value must be between 40 and 600 mg/dl.'],
    [{ value: 'abc', date: '2026-10-01', slot: 'morning' }, 'Value must be between 40 and 600 mg/dl.'],
    [{ value: 120, date: '2999-01-01', slot: 'morning' }, 'Date cannot be in the future.'],
  ])('rejects %j', async (body, message) => {
    const { app } = await setup();
    const token = await signup(app);
    const res = await add(app, token, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(message);
  });
  test('accepts boundary values 40 and 600', async () => {
    const { app } = await setup();
    const token = await signup(app);
    expect((await add(app, token, { value: 40, date: '2026-10-01', slot: 'morning' })).status).toBe(201);
    expect((await add(app, token, { value: 600, date: '2026-10-01', slot: 'after_lunch' })).status).toBe(201);
  });
  test('only one reading per slot per day', async () => {
    const { app } = await setup();
    const token = await signup(app);
    await add(app, token, { value: 100, date: '2026-10-01', slot: 'after_lunch' });
    const res = await add(app, token, { value: 110, date: '2026-10-01', slot: 'after_lunch' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('You already have an After lunch reading for this date.');
  });
  test('maximum 4 readings per day', async () => {
    const { app } = await setup();
    const token = await signup(app);
    for (const slot of ['morning', 'after_breakfast', 'after_lunch', 'after_dinner'])
      expect((await add(app, token, { value: 100, date: '2026-10-01', slot })).status).toBe(201);
    const res = await add(app, token, { value: 100, date: '2026-10-01', slot: 'morning' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('You can add only 4 readings per day.');
  });
});

describe('reading CRUD', () => {
  test('users only see their own readings and cannot touch others', async () => {
    const { app } = await setup();
    const a = await signup(app, 'a@test.com');
    const b = await signup(app, 'b@test.com');
    const created = (await add(app, a, { value: 100, date: '2026-10-01', slot: 'morning' })).body;
    expect((await get(app, b, '/api/readings')).body.data).toHaveLength(0);
    expect((await get(app, a, '/api/readings')).body.data).toHaveLength(1);
    expect((await request(app).delete(`/api/readings/${created.id}`).set('Authorization', `Bearer ${b}`)).status).toBe(404);
    expect((await request(app).put(`/api/readings/${created.id}`).set('Authorization', `Bearer ${b}`).send({ value: 90, date: '2026-10-01', slot: 'morning' })).status).toBe(404);
  });
  test('edit (including keeping same slot) and delete', async () => {
    const { app } = await setup();
    const t = await signup(app);
    const r = (await add(app, t, { value: 100, date: '2026-10-01', slot: 'morning' })).body;
    const put = await request(app).put(`/api/readings/${r.id}`).set('Authorization', `Bearer ${t}`).send({ value: 150, date: '2026-10-01', slot: 'morning' });
    expect(put.status).toBe(200);
    expect(put.body.value).toBe(150);
    expect((await request(app).delete(`/api/readings/${r.id}`).set('Authorization', `Bearer ${t}`)).status).toBe(204);
    expect((await get(app, t, '/api/readings')).body.total).toBe(0);
  });
  test('edit cannot collide with another slot on the same day', async () => {
    const { app } = await setup();
    const t = await signup(app);
    await add(app, t, { value: 100, date: '2026-10-01', slot: 'morning' });
    const r2 = (await add(app, t, { value: 100, date: '2026-10-01', slot: 'after_lunch' })).body;
    const res = await request(app).put(`/api/readings/${r2.id}`).set('Authorization', `Bearer ${t}`).send({ value: 100, date: '2026-10-01', slot: 'morning' });
    expect(res.status).toBe(409);
  });
  test('pagination', async () => {
    const { app } = await setup();
    const t = await signup(app);
    for (let d = 1; d <= 5; d++) await add(app, t, { value: 100, date: `2026-10-0${d}`, slot: 'morning' });
    const res = await get(app, t, '/api/readings?page=2&limit=2');
    expect(res.body.data).toHaveLength(2);
    expect(res.body.total).toBe(5);
  });
});

describe('reports', () => {
  test('date ranges for 15 Oct 2026', () => {
    expect(rangesFor('2026-10-15')).toEqual({
      daily: { from: '2026-10-15', to: '2026-10-15' },
      'month-to-date': { from: '2026-10-01', to: '2026-10-15' },
      monthly: { from: '2026-09-01', to: '2026-09-30' },
    });
  });
  test('previous month across year end and leap year', () => {
    expect(rangesFor('2026-01-10').monthly).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(rangesFor('2024-03-05').monthly).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  });
  test('stats round to 1 decimal and handle empty', () => {
    expect(stats([120, 130, 111, 150])).toEqual({ count: 4, highest: 150, lowest: 111, average: 127.8 });
    expect(stats([100, 101, 101])).toMatchObject({ average: 100.7 });
    expect(stats([])).toEqual({ count: 0, highest: null, lowest: null, average: null });
  });
  test('daily, month-to-date, monthly and empty state via API', async () => {
    const { app } = await setup();
    const t = await signup(app);
    const rows = [
      ['2026-09-10', 'morning', 100], ['2026-09-20', 'morning', 140],
      ['2026-10-01', 'morning', 120], ['2026-10-10', 'morning', 130],
      ['2026-10-15', 'after_lunch', 150], ['2026-10-15', 'morning', 111],
      ['2026-10-20', 'morning', 499], // after the selected date: excluded from MTD
    ];
    for (const [date, slot, value] of rows) await add(app, t, { value, date, slot });

    const daily = (await get(app, t, '/api/reports/daily?date=2026-10-15')).body;
    expect(daily).toMatchObject({ count: 2, highest: 150, lowest: 111, average: 130.5 });
    expect(daily.readings.map((r) => r.slot)).toEqual(['morning', 'after_lunch']); // slot order

    const mtd = (await get(app, t, '/api/reports/month-to-date?date=2026-10-15')).body;
    expect(mtd).toMatchObject({ from: '2026-10-01', to: '2026-10-15', count: 4, highest: 150, lowest: 111, average: 127.8 });

    const monthly = (await get(app, t, '/api/reports/monthly?date=2026-10-15')).body;
    expect(monthly).toMatchObject({ from: '2026-09-01', to: '2026-09-30', count: 2, average: 120 });

    const empty = (await get(app, t, '/api/reports/daily?date=2026-10-16')).body;
    expect(empty).toMatchObject({ count: 0, average: null, readings: [] });
  });
  test('rejects future and invalid report dates; reports are per user', async () => {
    const { app } = await setup();
    const a = await signup(app, 'a@test.com');
    const b = await signup(app, 'b@test.com');
    await add(app, a, { value: 100, date: '2026-10-15', slot: 'morning' });
    expect((await get(app, a, '/api/reports/daily?date=2999-01-01')).status).toBe(400);
    expect((await get(app, a, '/api/reports/daily?date=nope')).status).toBe(400);
    expect((await get(app, b, '/api/reports/daily?date=2026-10-15')).body.count).toBe(0);
  });
});
