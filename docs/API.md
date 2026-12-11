# EitaaBiz API (initial backend)

All JSON errors use this shape:

```json
{ "error": { "code": "machine_readable_code", "message": "پیام قابل نمایش" } }
```

## Authentication

- `POST /api/auth/eitaa` — body: `{ "initData": "<raw Eitaa.WebApp.initData>" }`. The server validates the Eitaa HMAC signature and `auth_date`, then sets an HttpOnly session cookie.
- `POST /api/auth/logout` — deletes the current session.
- `GET /api/me` — returns the verified account for the current session.

Do not send `initDataUnsafe` to the server and do not trust any user ID supplied by the browser. The Eitaa bot/application token stays only in the server environment.

## Shops and products

- `POST /api/shops` (authenticated) — create the current user's shop. Body: `{ "name": "...", "slug": "unique-latin-slug", "description": "..." }`.
- `GET /api/shops/:slug` — public shop details.
- `GET /api/shops/:slug/products` — public active products.
- `POST /api/shops/:shopId/products` (authenticated owner) — add a product. Body fields: `name`, `description`, `price` (integer in IRR), `stockQuantity`, `imageUrl`.

## Orders

- `POST /api/shops/:shopId/orders` — create an order. The server reads product prices and stock from PostgreSQL, locks product rows in a transaction, checks stock and computes the total. The response includes a high-entropy `trackingToken`; show the tracking link only to the customer who placed the order.
- `GET /api/orders/track/:trackingToken` — public status and line-item tracking. It intentionally does not return the customer's phone or delivery address.
- `GET /api/seller/analytics?period=7|30` (authenticated) — shop-owner-only aggregates: order counts by status, gross sales excluding cancelled orders, orders in the last 24 hours, daily sales, and top products. It returns no customer personal information.
- `GET /api/seller/orders` (authenticated) — list orders belonging to the current seller.
- `PATCH /api/seller/orders/:orderId/status` (authenticated owner) — body: `{ "status": "accepted|preparing|sent|completed|cancelled" }`.

## Local setup

1. Install Node.js 20+ and Docker.
2. Start PostgreSQL: `docker compose up -d db`.
3. Copy `server/.env.example` to `server/.env`; set a real Eitaa application token and a random `SESSION_SECRET` of at least 32 characters.
4. Create the database schema: `psql "$DATABASE_URL" -f server/db/schema.sql`.
5. Install and start the API: `cd server && npm install && npm run dev`.
6. Open `http://localhost:3000/api/health`.

The frontend includes API-backed public storefront pages at `/?shop=<slug>`, seller shop setup, product publishing with stock, checkout, seller order-status updates, and tracking lookup. The public checkout resolves the shop slug to its database ID before creating an order. This backend is an implementation scaffold and still needs deployment, end-to-end testing in the Eitaa Android/Desktop WebView, rate-limit review, privacy review, and production security testing before real customer use.
