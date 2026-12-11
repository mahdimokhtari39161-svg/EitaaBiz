# EitaaBiz API server

Node.js 20+, Express, PostgreSQL.

## Setup

From the repository root:

```bash
docker compose up -d db
cp server/.env.example server/.env
# Edit server/.env and set EITAA_BOT_TOKEN and SESSION_SECRET.
cd server
npm install
npm test
npm run dev
```

Apply the schema before starting the API:

```bash
psql "$DATABASE_URL" -f db/schema.sql
```

The API serves the root `index.html` at `/` and exposes JSON endpoints under `/api`.

Read [API documentation](../docs/API.md) for routes and payloads. Never commit `.env` or expose the Eitaa application token in frontend code.
