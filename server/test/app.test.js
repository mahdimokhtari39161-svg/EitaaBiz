import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createApp } from "../src/app.js";

test("GET /api/health returns service status without database access", async () => {
  const app = createApp({
    pool: { query: async () => { throw new Error("health must not query the database"); } },
    env: { SESSION_SECRET: "test-session-secret-at-least-32-characters", EITAA_BOT_TOKEN: "test-token" }
  });
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    const response = await fetch("http://127.0.0.1:" + address.port + "/api/health");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, service: "eitaabiz-api" });
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
