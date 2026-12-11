import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";

async function withServer(app, run) {
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await run("http://127.0.0.1:" + address.port);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

function testEnv(extra = {}) {
  return {
    SESSION_SECRET: "test-session-secret-at-least-32-characters",
    EITAA_BOT_TOKEN: "test-token",
    ...extra
  };
}

test("GET /api/health returns service status without database access", async () => {
  const app = createApp({
    pool: { query: async () => { throw new Error("health must not query the database"); } },
    env: testEnv()
  });
  await withServer(app, async baseUrl => {
    const response = await fetch(baseUrl + "/api/health");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, service: "eitaabiz-api" });
  });
});

test("POST /api/shops/:shopId/orders rejects malformed orders before opening a database connection", async () => {
  const app = createApp({
    pool: {
      query: async () => { throw new Error("invalid order must not query the database"); },
      connect: async () => { throw new Error("invalid order must not open a transaction"); }
    },
    env: testEnv()
  });
  await withServer(app, async baseUrl => {
    const response = await fetch(baseUrl + "/api/shops/not-a-shop-id/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerName: "", customerPhone: "1", items: [] })
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "invalid_order");
  });
});

test("GET /api/orders/track rejects malformed tracking tokens without database access", async () => {
  const app = createApp({
    pool: { query: async () => { throw new Error("malformed token must not query the database"); } },
    env: testEnv()
  });
  await withServer(app, async baseUrl => {
    const response = await fetch(baseUrl + "/api/orders/track/short");
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, "order_not_found");
  });
});

test("requests from an unapproved browser origin are rejected", async () => {
  const app = createApp({
    pool: { query: async () => { throw new Error("blocked origin must not query the database"); } },
    env: testEnv({ WEB_ORIGIN: "https://shop.example" })
  });
  await withServer(app, async baseUrl => {
    const response = await fetch(baseUrl + "/api/health", {
      headers: { origin: "https://attacker.example" }
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "origin_not_allowed");
  });
});
