# 🍬 Sweety – Blood Glucose Tracker

React + Node/Express + PostgreSQL. A patient logs up to 4 glucose readings a day (mg/dl) and views daily, month-to-date and previous-month reports.

## Setup
Requires Node 18+ and PostgreSQL 14+ (or Docker).

```bash
# 1. Database (either option)
docker compose up -d                       # starts Postgres on :5432 (user/pass/db = sweety)
# or: createdb sweety   and edit DATABASE_URL below

# 2. Server
cd server
cp .env.example .env                       # then edit if needed
npm install
npm run seed                               # creates tables + demo user with ~45 days of readings
npm run dev                                # API on http://localhost:4000

# 3. Client (new terminal)
cd client
npm install
npm run dev                                # http://localhost:5173 (proxies /api to :4000)
```
Tables are created automatically on server start / seed from `server/src/schema.sql`.
**Demo login:** `demo@sweety.app` / `Demo@1234`

## Tests
```bash
cd server && npm test
```
22 tests (Jest + Supertest) cover auth, every validation rule, CRUD, user isolation, pagination and all three reports. They use `pg-mem` (an in-memory Postgres), so no database is needed to run them.

## API
`POST /api/auth/register|login` · `GET/POST /api/readings` (`?page=&limit=`) · `PUT/DELETE /api/readings/:id` · `GET /api/reports/{daily|month-to-date|monthly}?date=YYYY-MM-DD`

## Notes
**Assumptions**
- "Today" for the future-date rule uses `APP_TIMEZONE` (default `Asia/Kolkata`) on the server, so a user in India isn't blocked early in the morning.
- Dates are stored as DATE and handled as `YYYY-MM-DD` strings to avoid timezone shifts.
- "Monthly" is the whole calendar month before the selected date's month. Report dates in the future are rejected.
- When a day already has 4 readings, the "maximum 4" message is shown first (otherwise it would always read as a duplicate-slot error).
- Password minimum is 8 characters; emails are case-insensitive. JWT lasts 7 days and is kept in localStorage.

**Bonus done:** pagination on `GET /readings`, `docker-compose.yml` for Postgres.

**With more time:** React Testing Library tests, a chart view, httpOnly-cookie auth + rate limiting, running the test suite against a real Postgres in CI, Redis caching for reports, a doctor role.
