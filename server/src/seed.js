require('dotenv').config();
const bcrypt = require('bcrypt');
const { getPool, initSchema } = require('./db');
const { SLOTS, todayIn } = require('./validation');

(async () => {
  const pool = getPool();
  await initSchema(pool);
  const hash = await bcrypt.hash('Demo@1234', 10);
  const { rows } = await pool.query(
    `INSERT INTO users (name,email,password_hash) VALUES ('Demo Patient','demo@sweety.app',$1)
     ON CONFLICT (email) DO UPDATE SET password_hash=EXCLUDED.password_hash RETURNING id`, [hash]);
  const base = new Date(`${todayIn(process.env.APP_TIMEZONE || 'Asia/Kolkata')}T00:00:00Z`);
  let n = 0;
  for (let back = 1; back <= 45; back++) {
    const d = new Date(base); d.setUTCDate(d.getUTCDate() - back);
    const date = d.toISOString().slice(0, 10);
    const count = 2 + (back % 3); // 2-4 readings per day
    for (let i = 0; i < count; i++) {
      const value = 85 + ((back * 7 + i * 31) % 100) + (i ? 25 : 0); // deterministic 85-235
      const r = await pool.query(
        'INSERT INTO readings (user_id,reading_date,slot,value) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [rows[0].id, date, SLOTS[i], value]);
      n += r.rowCount;
    }
  }
  console.log(`Seeded demo@sweety.app / Demo@1234 with ${n} new readings.`);
  await pool.end();
})();
