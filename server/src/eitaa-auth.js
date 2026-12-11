import crypto from "node:crypto";

function safeHexEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Validates Eitaa WebApp initData according to the official hash procedure.
 * Never use initDataUnsafe as an authentication source.
 */
export function validateEitaaInitData(initData, botToken, options = {}) {
  const maxAgeSeconds = options.maxAgeSeconds ?? 86400;
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxFutureSkewSeconds = options.maxFutureSkewSeconds ?? 60;

  if (typeof initData !== "string" || initData.length === 0 || initData.length > 10_000) {
    return { ok: false, error: "missing_or_invalid_init_data" };
  }
  if (typeof botToken !== "string" || botToken.length < 10) {
    return { ok: false, error: "server_auth_not_configured" };
  }

  let params;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return { ok: false, error: "malformed_init_data" };
  }

  const entries = [...params.entries()];
  const keys = entries.map(([key]) => key);
  if (new Set(keys).size !== keys.length) {
    return { ok: false, error: "duplicate_init_data_fields" };
  }

  const receivedHash = params.get("hash");
  if (!receivedHash) return { ok: false, error: "missing_hash" };

  const dataCheckString = entries
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  // Eitaa's documented two-stage HMAC-SHA256 derivation.
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculatedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");

  if (!safeHexEqual(receivedHash, calculatedHash)) {
    return { ok: false, error: "invalid_init_data_signature" };
  }

  const authDateRaw = params.get("auth_date");
  const authDate = Number(authDateRaw);
  if (!Number.isInteger(authDate) || authDate <= 0) {
    return { ok: false, error: "invalid_auth_date" };
  }
  if (authDate > nowSeconds + maxFutureSkewSeconds) {
    return { ok: false, error: "auth_date_in_future" };
  }
  if (nowSeconds - authDate > maxAgeSeconds) {
    return { ok: false, error: "init_data_expired" };
  }

  let user;
  try {
    user = JSON.parse(params.get("user") || "null");
  } catch {
    return { ok: false, error: "invalid_user_payload" };
  }
  if (!user || (typeof user.id !== "number" && typeof user.id !== "string")) {
    return { ok: false, error: "missing_user_identity" };
  }

  return {
    ok: true,
    user: {
      id: String(user.id),
      firstName: String(user.first_name || "کاربر ایتا").slice(0, 120),
      lastName: user.last_name ? String(user.last_name).slice(0, 120) : null,
      username: user.username ? String(user.username).slice(0, 80) : null,
      languageCode: user.language_code ? String(user.language_code).slice(0, 16) : null
    },
    authDate
  };
}

export function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function createOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}
