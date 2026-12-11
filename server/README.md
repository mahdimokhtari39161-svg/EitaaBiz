# EitaaBiz API server

Node.js 20+, Express, PostgreSQL.

## Local development

From the repository root:

```bash
docker compose up -d db
cp server/.env.example server/.env
# Set EITAA_BOT_TOKEN and a random SESSION_SECRET (32+ characters).
cd server
npm install
npm test
npm run dev
```

Apply the schema manually for an existing database:

```bash
psql "$DATABASE_URL" -f db/schema.sql
```

## Docker deployment (single host)

1. Install Docker Engine and the Docker Compose plugin.
2. Copy `deploy/stack.env.example` to the repository root as `.env`. Set `POSTGRES_PASSWORD` to a long URL-safe random password (at least 32 characters).
3. Copy `server/.env.example` to `server/.env`. Set:
   - `EITAA_BOT_TOKEN`: the token issued for your Mini App in EitaaYar.
   - `SESSION_SECRET`: a separate random secret of at least 32 characters.
   - `WEB_ORIGIN`: the exact public HTTPS origin, for example `https://shop.example.com` (no path or trailing slash).
4. Start the stack from the repository root:

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f api
```

The PostgreSQL schema is automatically applied only when the database volume is first initialized. If you already have a populated `eitaabiz_pgdata` volume, back it up and apply `server/db/schema.sql` manually before starting a new API version.

The API binds to `127.0.0.1:3000`; put a TLS reverse proxy (Caddy or Nginx) in front of it and proxy HTTPS traffic to that local port. Do not expose port 3000 or PostgreSQL directly to the public internet. Configure the reverse proxy to preserve the original `Host` and `X-Forwarded-Proto` headers. The Mini App must be served from the same HTTPS origin as the API.

Back up the PostgreSQL volume regularly, restrict server access, rotate secrets if exposed, and never commit either `.env` file. No online payment processing is included.

Read [API documentation](../docs/API.md) for routes and payloads.
