# EitaaBiz

EitaaBiz is a Persian RTL mini-storefront and order-management prototype intended for the Eitaa Mini App competition.

## Current implementation
- Responsive Persian RTL storefront prototype with product search and sorting
- Demo mode for browser preview, plus API-connected public storefront, seller shop setup, inventory-aware product publishing, server-side checkout, and order-status management when deployed and authenticated
- Public shop pages use `?shop=<slug>` and support guest checkout; seller actions require a verified Eitaa session
- Order tracking lookup using the opaque tracking token returned at checkout
- Printable Persian order invoice with browser print / save-to-PDF support
- Seller-facing public storefront link with copy/share controls and product sharing actions
- Authenticated seller analytics dashboard with 7/30-day daily sales, order-status counts, gross sales excluding cancellations, recent order volume, and top products
- Official Eitaa SDK script loaded from the official URL; `ready()` and `expand()` are called when available
- Initial backend scaffold: Express API, PostgreSQL schema, Eitaa `initData` signature verification, HttpOnly sessions, shops, products, order creation, inventory checks, and order tracking
- Node test cases for valid, tampered, expired, and duplicate-field Eitaa initData
- Docker Compose deployment stack for PostgreSQL and the API, first-run schema initialization, and a non-root production Docker image

## Run the frontend demo
Open `index.html` in a modern browser. This runs the localStorage demo only.

## Run the backend locally
See [server/README.md](server/README.md) and [docs/API.md](docs/API.md). Start PostgreSQL with `docker compose up -d db`, configure `server/.env`, apply `server/db/schema.sql`, then run `npm install && npm run dev` from `server/`.

## Current limitations — read before real use
The frontend now contains live API integration for the public shop (`?shop=<slug>`), seller shop setup, product publishing, stock quantities, order checkout, printable order invoices, storefront/product sharing, seller order status updates, and tracking lookup. CI also syntax-checks all inline JavaScript blocks in the frontend. These features require the backend and PostgreSQL to be deployed on the same HTTPS origin. The integration has not yet been end-to-end tested against a live Eitaa WebView and production database. No online payment integration exists. Do not collect real customer data or take payments until deployment, testing, privacy review, and security review are complete.

## Next milestones
1. Run browser/API integration tests against PostgreSQL, including guest checkout and seller authorization.
2. Deploy the API and PostgreSQL with HTTPS and production secrets using the Docker Compose instructions in `server/README.md`.
3. Register the Mini App in EitaaYar and test on Eitaa Android/Desktop WebView.
4. Run a real-user pilot, refine UX, and prepare privacy policy, demo video, and competition presentation.


## Competition strategy
See [docs/COMPETITION_STRATEGY.md](docs/COMPETITION_STRATEGY.md) for the product promise, differentiators, MVP acceptance criteria, user-testing plan, and judging narrative.

## Eitaa SDK
The official SDK is loaded from `https://developer.eitaa.com/eitaa-web-app.js` in the document head. The frontend calls `ready()` and `expand()`, then sends raw `WebApp.initData` to `POST /api/auth/eitaa` when available. The backend implements Eitaa's documented two-stage HMAC-SHA256 validation and checks `auth_date`. It never authenticates from `initDataUnsafe`.
