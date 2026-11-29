require('dotenv').config();
const { createApp } = require('./app');
const { getPool, initSchema } = require('./db');

(async () => {
  const pool = getPool();
  await initSchema(pool);
  const port = process.env.PORT || 4000;
  createApp(pool).listen(port, () => console.log(`Sweety API on http://localhost:${port}`));
})();
