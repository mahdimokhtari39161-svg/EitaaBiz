import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { validateEitaaInitData } from "../src/eitaa-auth.js";

const token = "test-eitaa-application-token";

function sign(fields) {
  const check = Object.entries(fields)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const hash = crypto.createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

test("accepts valid signed initData and returns verified user", () => {
  const now = 1_800_000_000;
  const initData = sign({
    auth_date: String(now),
    user: JSON.stringify({ id: 12345, first_name: "Test", language_code: "fa" })
  });
  const result = validateEitaaInitData(initData, token, { nowSeconds: now });
  assert.equal(result.ok, true);
  assert.equal(result.user.id, "12345");
  assert.equal(result.user.firstName, "Test");
});

test("rejects a modified payload", () => {
  const now = 1_800_000_000;
  const initData = sign({
    auth_date: String(now),
    user: JSON.stringify({ id: 12345, first_name: "Test" })
  }).replace("Test", "Evil");
  const result = validateEitaaInitData(initData, token, { nowSeconds: now });
  assert.equal(result.ok, false);
  assert.equal(result.error, "invalid_init_data_signature");
});

test("rejects expired initData", () => {
  const now = 1_800_000_000;
  const initData = sign({
    auth_date: String(now - 90_000),
    user: JSON.stringify({ id: 12345, first_name: "Test" })
  });
  const result = validateEitaaInitData(initData, token, { nowSeconds: now, maxAgeSeconds: 3600 });
  assert.equal(result.error, "init_data_expired");
});

test("rejects duplicate parameters", () => {
  const now = 1_800_000_000;
  const initData = sign({
    auth_date: String(now),
    user: JSON.stringify({ id: 12345, first_name: "Test" })
  }) + "&auth_date=" + now;
  const result = validateEitaaInitData(initData, token, { nowSeconds: now });
  assert.equal(result.error, "duplicate_init_data_fields");
});
