import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import pg from "pg";
import { createApp } from "./app.js";

const { Pool } = pg;
const required = ["DATABASE_URL", "EITAA_BOT_TOKEN", "SESSION_SECRET"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}
if (process.env.SESSION_SECRET.length < 32) {
  console.error("SESSION_SECRET must contain at least 32 characters.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSLMODE === "require" ? { rejectUnauthorized: true } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000
});
pool.on("error", error => console.error("Unexpected PostgreSQL pool error:", error));

const app = createApp({ pool, env: process.env });
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(currentDir, "../..");
app.use("/static", express.static(path.join(repositoryRoot, "public"), { dotfiles: "deny", maxAge: "1h" }));
app.get("/", (_req, res) => res.sendFile(path.join(repositoryRoot, "index.html")));
app.use((req, res) => res.status(404).json({ error: { code: "not_found", message: "مسیر مورد نظر پیدا نشد." } }));
app.use((error, _req, res, _next) => {
  console.error("API error:", error);
  res.status(500).json({ error: { code: "internal_error", message: "خطای داخلی سرور رخ داد." } });
});

const port = Number(process.env.PORT || 3000);
const server = app.listen(port, () => console.log(`EitaaBiz API listening on :${port}`));

async function shutdown(signal) {
  console.log(`${signal} received; shutting down...`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
