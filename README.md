# EitaaBiz

EitaaBiz is a Persian RTL mini-storefront and order-management prototype intended for the Eitaa Mini App competition.

## Current MVP
- Responsive storefront and product search
- Product sorting
- Cart and demo checkout
- Seller panel to add products
- Demo order tracking
- Browser localStorage persistence (demo only)
- Official Eitaa WebApp SDK script bootstrap (`ready()` / `expand()` when available)

## Run locally
Open `index.html` in a modern browser, or serve this folder with any static HTTP server.

## Important status
This is a front-end prototype only. It does **not** yet include a production backend, database, server-side authentication, online payment, stock consistency, or verified Eitaa SDK integration. Do not use it to collect real customer data or payments.

## Next milestones
1. Complete and test Eitaa Mini App SDK integration; verify `initData` on the server using the official authentication specification before trusting any user identity.
2. Add a secure backend and PostgreSQL schema for shops, products, customers, orders, and order items.
3. Add seller authentication/authorization and server-side validation.
4. Integrate supported Eitaa sharing and navigation APIs.
5. Add automated tests, deployment, privacy policy, and security review.


## Competition strategy
See [docs/COMPETITION_STRATEGY.md](docs/COMPETITION_STRATEGY.md) for the product promise, differentiators, MVP acceptance criteria, user-testing plan, and judging narrative.

## Eitaa SDK
The official SDK is loaded from `https://developer.eitaa.com/eitaa-web-app.js`. The current frontend calls `ready()` and `expand()` when the Eitaa WebApp object is available. This is only a client-side bootstrap; it does not authenticate users. The raw `initData` must be validated on the backend before any identity or permissions are trusted.
