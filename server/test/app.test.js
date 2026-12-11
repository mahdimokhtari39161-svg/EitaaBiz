import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import crypto from "node:crypto";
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

test("cancelling a seller order restores stock inside the same transaction", async () => {
  const secret = "test-session-secret-at-least-32-characters";
  const rawSession = "test-session-token";
  const tokenHash = crypto.createHmac("sha256", secret).update(rawSession).digest("hex");
  const calls = [];
  const pool = {
    query: async (sql, params) => {
      if (sql.includes("FROM sessions s JOIN users u")) {
        assert.equal(params[0], tokenHash);
        return { rowCount: 1, rows: [{ id: 7, eitaa_user_id: "123", first_name: "Test" }] };
      }
      if (sql.includes("UPDATE sessions SET last_seen_at")) return { rowCount: 1, rows: [] };
      throw new Error("Unexpected pool query: " + sql);
    },
    connect: async () => ({
      query: async (sql, params) => {
        calls.push({ sql, params });
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rowCount: 0, rows: [] };
        if (sql.includes("SELECT o.id, o.order_code, o.status")) {
          return { rowCount: 1, rows: [{ id: "order-1", order_code: "ABC123", status: "pending" }] };
        }
        if (sql.includes("UPDATE products p SET stock_quantity")) {
          assert.equal(params[0], "order-1");
          return { rowCount: 1, rows: [] };
        }
        if (sql.includes("UPDATE orders SET status")) {
          assert.deepEqual(params, ["cancelled", "order-1"]);
          return { rowCount: 1, rows: [{ id: "order-1", order_code: "ABC123", status: "cancelled" }] };
        }
        throw new Error("Unexpected transaction query: " + sql);
      },
      release: () => calls.push({ sql: "RELEASE" })
    })
  };
  const app = createApp({ pool, env: testEnv({ SESSION_SECRET: secret }) });
  await withServer(app, async baseUrl => {
    const response = await fetch(baseUrl + "/api/seller/orders/order-1/status", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: "eb_session=" + rawSession
      },
      body: JSON.stringify({ status: "cancelled" })
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).order.status, "cancelled");
  });
  const restoreIndex = calls.findIndex(call => call.sql.includes("UPDATE products p SET stock_quantity"));
  const updateIndex = calls.findIndex(call => call.sql.includes("UPDATE orders SET status"));
  assert.ok(restoreIndex > 0, "inventory restoration query should run");
  assert.ok(updateIndex > restoreIndex, "order status should update after inventory restoration");
  assert.equal(calls.at(-2).sql, "COMMIT");
  assert.equal(calls.at(-1).sql, "RELEASE");
});


test("seller analytics is authenticated, shop-scoped, and returns database aggregates", async () => {
  const secret = "test-session-secret-at-least-32-characters";
  const rawSession = "analytics-session-token";
  const tokenHash = crypto.createHmac("sha256", secret).update(rawSession).digest("hex");
  const calls = [];
  const pool = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes("FROM sessions s JOIN users u")) return { rowCount: 1, rows: [{ id: 9, first_name: "Seller" }] };
      if (sql.includes("UPDATE sessions SET last_seen_at")) return { rowCount: 1, rows: [] };
      if (sql.includes("SELECT id FROM shops WHERE owner_user_id")) return { rowCount: 1, rows: [{ id: "shop-owned-by-user" }] };
      if (sql.includes("COUNT(*)::int AS total_orders")) return { rowCount: 1, rows: [{ total_orders: 4, pending_orders: 1, gross_sales: "250000" }] };
      if (sql.includes("generate_series")) return { rowCount: 1, rows: [{ day: "2026-12-11", sales: "100000", orders: 2 }] };
      if (sql.includes("FROM order_items oi JOIN orders o")) return { rowCount: 1, rows: [{ name: "Product", quantity: 3, sales: "150000" }] };
      throw new Error("Unexpected query: " + sql);
    }
  };
  const app = createApp({ pool, env: testEnv({ SESSION_SECRET: secret }) });
  await withServer(app, async baseUrl => {
    const response = await fetch(baseUrl + "/api/seller/analytics?period=7", { headers: { cookie: "eb_session=" + rawSession } });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.summary.total_orders, 4);
    assert.equal(data.summary.gross_sales, "250000");
    assert.equal(data.daily[0].orders, 2);
    assert.equal(data.topProducts[0].name, "Product");
    assert.equal(data.period, 7);
  });
  assert.ok(calls.some(call => call.sql.includes("SELECT id FROM shops WHERE owner_user_id") && call.params[0] === 9));
  assert.ok(calls.some(call => call.sql.includes("COUNT(*)::int AS total_orders") && call.params[0] === "shop-owned-by-user"));
});

test("seller analytics rejects unsupported periods", async () => {
  const secret = "test-session-secret-at-least-32-characters";
  const rawSession = "analytics-period-session";
  const tokenHash = crypto.createHmac("sha256", secret).update(rawSession).digest("hex");
  const pool = {
    query: async (sql, params) => {
      if (sql.includes("FROM sessions s JOIN users u")) return { rowCount: 1, rows: [{ id: 9 }] };
      if (sql.includes("UPDATE sessions SET last_seen_at")) return { rowCount: 1, rows: [] };
      throw new Error("Invalid period must stop before analytics queries");
    }
  };
  const app = createApp({ pool, env: testEnv({ SESSION_SECRET: secret }) });
  await withServer(app, async baseUrl => {
    const response = await fetch(baseUrl + "/api/seller/analytics?period=365", { headers: { cookie: "eb_session=" + rawSession } });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "invalid_period");
  });
});
