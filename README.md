# EitaaBiz

EitaaBiz is a Persian RTL mini-storefront and order-management prototype intended for the Eitaa Mini App competition.

## Current implementation
- Responsive Persian RTL storefront prototype with product search and sorting
- Demo cart, checkout, seller product form, and localStorage persistence
- Official Eitaa SDK script loaded from the official URL; `ready()` and `expand()` are called when available
- Initial backend scaffold: Express API, PostgreSQL schema, Eitaa `initData` signature verification, HttpOnly sessions, shops, products, order creation, inventory checks, and order tracking
- Node test cases for valid, tampered, expired, and duplicate-field Eitaa initData
- Docker Compose PostgreSQL service and API documentation

## Run the frontend demo
Open `index.html` in a modern browser. This runs the localStorage demo only.

## Run the backend locally
See [server/README.md](server/README.md) and [docs/API.md](docs/API.md). Start PostgreSQL with `docker compose up -d db`, configure `server/.env`, apply `server/db/schema.sql`, then run `npm install && npm run dev` from `server/`.

## Current limitations — read before real use
The storefront and seller screens are **not yet wired** to the new API. The frontend only attempts the Eitaa authentication handshake when raw `initData` is available. The API has not yet been deployed or end-to-end tested against a live Eitaa WebView and PostgreSQL instance. No online payment integration exists. Do not collect real customer data or take payments until deployment, testing, privacy review, and security review are complete.

## Next milestones
1. Wire storefront, seller dashboard, and checkout to the backend API.
2. Test authentication, shop ownership, order creation, inventory concurrency, and tracking end to end.
3. Deploy the API and PostgreSQL with HTTPS and production secrets.
4. Test on Eitaa Android/Desktop WebView and fix UX issues.
5. Prepare a real-user pilot, privacy policy, demo video, and competition presentation.


## Competition strategy
See [docs/COMPETITION_STRATEGY.md](docs/COMPETITION_STRATEGY.md) for the product promise, differentiators, MVP acceptance criteria, user-testing plan, and judging narrative.

## Eitaa SDK
The official SDK is loaded from `https://developer.eitaa.com/eitaa-web-app.js` in the document head. The frontend calls `ready()` and `expand()`, then sends raw `WebApp.initData` to `POST /api/auth/eitaa` when available. The backend implements Eitaa's documented two-stage HMAC-SHA256 validation and checks `auth_date`. It never authenticates from `initDataUnsafe`.
