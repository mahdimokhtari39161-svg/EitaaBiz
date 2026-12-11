import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import crypto from "node:crypto";
import { validateEitaaInitData, sha256Hex, createOpaqueToken } from "./eitaa-auth.js";

const slugPattern = /^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])?$/;
const shopSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().trim().toLowerCase().regex(slugPattern),
  description: z.string().trim().max(500).optional().default("")
});
const productSchema = z.object({
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(1000).optional().default(""),
  price: z.number().int().nonnegative().max(9_000_000_000_000),
  stockQuantity: z.number().int().nonnegative().max(1_000_000).default(0),
  imageUrl: z.string().url().max(2000).refine(value => ["http:", "https:"].includes(new URL(value).protocol)).optional().nullable()
});
const orderSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(7).max(30),
  deliveryAddress: z.string().trim().max(1000).optional().default(""),
  note: z.string().trim().max(1000).optional().default(""),
  items: z.array(z.object({
    productId: z.string().uuid(),
    quantity: z.number().int().min(1).max(99)
  })).min(1).max(50)
});
const statusSchema = z.object({
  status: z.enum(["accepted", "preparing", "sent", "completed", "cancelled"])
});

function sendError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

export function createApp({ pool, env = process.env }) {
  const app = express();
  const isProduction = env.NODE_ENV === "production";
  const cookieName = isProduction ? "__Host-eb_session" : "eb_session";
  const sessionTtlHours = Math.max(1, Math.min(720, Number(env.SESSION_TTL_HOURS || 168)));
  const maxInitAge = Math.max(60, Math.min(86400, Number(env.INIT_DATA_MAX_AGE_SECONDS || 86400)));
  const hashSession = value => crypto.createHmac("sha256", env.SESSION_SECRET).update(value).digest("hex");

  app.disable("x-powered-by");
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(express.json({ limit: "32kb" }));
  app.use(cookieParser());

  app.use((req, res, next) => {
    const origin = req.get("origin");
    const allowed = (env.WEB_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean);
    if (origin && allowed.length && !allowed.includes(origin)) {
      return sendError(res, 403, "origin_not_allowed", "مبدأ درخواست مجاز نیست.");
    }
    next();
  });

  const authLimiter = rateLimit({
    windowMs: 60_000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message: "لطفاً کمی بعد دوباره تلاش کنید." } }
  });

  const orderLimiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: { code: "rate_limited", message: "ثبت سفارش‌های پیاپی بیش از حد مجاز است." } }
  });

  async function requireAuth(req, res, next) {
    try {
      const token = req.cookies[cookieName];
      if (!token || token.length > 200) return sendError(res, 401, "authentication_required", "ابتدا وارد شوید.");
      const result = await pool.query(
        `SELECT u.id, u.eitaa_user_id, u.first_name, u.last_name, u.username
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
        [hashSession(token)]
      );
      if (!result.rowCount) return sendError(res, 401, "session_expired", "نشست شما منقضی شده است.");
      req.user = result.rows[0];
      await pool.query("UPDATE sessions SET last_seen_at = NOW() WHERE token_hash = $1", [hashSession(token)]);
      next();
    } catch (error) {
      next(error);
    }
  }

  app.get("/api/health", (_req, res) => res.json({ ok: true, service: "eitaabiz-api" }));

  app.post("/api/auth/eitaa", authLimiter, async (req, res, next) => {
    try {
      const initData = req.body?.initData;
      const verified = validateEitaaInitData(initData, env.EITAA_BOT_TOKEN, {
        maxAgeSeconds: maxInitAge
      });
      if (!verified.ok) return sendError(res, 401, verified.error, "اطلاعات ورود ایتا معتبر نیست یا منقضی شده است.");

      const { user } = verified;
      const saved = await pool.query(
        `INSERT INTO users (eitaa_user_id, first_name, last_name, username, language_code)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (eitaa_user_id) DO UPDATE SET
           first_name = EXCLUDED.first_name,
           last_name = EXCLUDED.last_name,
           username = EXCLUDED.username,
           language_code = EXCLUDED.language_code,
           updated_at = NOW()
         RETURNING id, eitaa_user_id, first_name, last_name, username`,
        [user.id, user.firstName, user.lastName, user.username, user.languageCode]
      );

      const rawSession = createOpaqueToken(32);
      const expiresAt = new Date(Date.now() + sessionTtlHours * 3600_000);
      await pool.query(
        "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)",
        [saved.rows[0].id, hashSession(rawSession), expiresAt]
      );
      res.cookie(cookieName, rawSession, {
        httpOnly: true,
        secure: isProduction,
        sameSite: "lax",
        path: "/",
        maxAge: sessionTtlHours * 3600_000
      });
      return res.json({ ok: true, user: saved.rows[0], expiresAt });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/auth/logout", requireAuth, async (req, res, next) => {
    try {
      const token = req.cookies[cookieName];
      await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hashSession(token)]);
      res.clearCookie(cookieName, { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/" });
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  app.get("/api/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  app.post("/api/shops", requireAuth, async (req, res, next) => {
    try {
      const parsed = shopSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 400, "invalid_shop", "اطلاعات فروشگاه کامل یا معتبر نیست.");
      const existing = await pool.query("SELECT id FROM shops WHERE owner_user_id = $1 LIMIT 1", [req.user.id]);
      if (existing.rowCount) return sendError(res, 409, "shop_already_exists", "برای هر حساب در نسخه فعلی یک فروشگاه در نظر گرفته شده است.");
      const { name, slug, description } = parsed.data;
      const result = await pool.query(
        "INSERT INTO shops (owner_user_id, name, slug, description) VALUES ($1, $2, $3, $4) RETURNING id, name, slug, description, created_at",
        [req.user.id, name, slug, description]
      );
      res.status(201).json({ shop: result.rows[0] });
    } catch (error) {
      if (error.code === "23505") return sendError(res, 409, "slug_taken", "این نشانی فروشگاه قبلاً انتخاب شده است.");
      next(error);
    }
  });

  app.get("/api/seller/shop", requireAuth, async (req, res, next) => {
    try {
      const result = await pool.query(
        "SELECT id, name, slug, description, created_at FROM shops WHERE owner_user_id = $1 AND is_active = TRUE LIMIT 1",
        [req.user.id]
      );
      res.json({ shop: result.rows[0] || null });
    } catch (error) { next(error); }
  });

  app.get("/api/seller/products", requireAuth, async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT p.id, p.name, p.description, p.price, p.currency, p.image_url, p.stock_quantity, p.is_active
         FROM products p JOIN shops s ON s.id = p.shop_id
         WHERE s.owner_user_id = $1 ORDER BY p.created_at DESC LIMIT 200`,
        [req.user.id]
      );
      res.json({ products: result.rows });
    } catch (error) { next(error); }
  });

  app.get("/api/shops/:slug", async (req, res, next) => {
    try {
      const result = await pool.query(
        "SELECT id, name, slug, description FROM shops WHERE slug = $1 AND is_active = TRUE",
        [req.params.slug]
      );
      if (!result.rowCount) return sendError(res, 404, "shop_not_found", "فروشگاه پیدا نشد.");
      res.json({ shop: result.rows[0] });
    } catch (error) { next(error); }
  });

  app.get("/api/shops/:slug/products", async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT p.id, p.name, p.description, p.price, p.currency, p.image_url, p.stock_quantity
         FROM products p JOIN shops s ON s.id = p.shop_id
         WHERE s.slug = $1 AND s.is_active = TRUE AND p.is_active = TRUE
         ORDER BY p.created_at DESC LIMIT 200`,
        [req.params.slug]
      );
      res.json({ products: result.rows });
    } catch (error) { next(error); }
  });

  app.post("/api/shops/:shopId/products", requireAuth, async (req, res, next) => {
    try {
      const parsed = productSchema.safeParse(req.body);
      if (!parsed.success) return sendError(res, 400, "invalid_product", "اطلاعات محصول معتبر نیست.");
      const shop = await pool.query("SELECT id FROM shops WHERE id = $1 AND owner_user_id = $2 AND is_active = TRUE", [req.params.shopId, req.user.id]);
      if (!shop.rowCount) return sendError(res, 404, "shop_not_found", "فروشگاه متعلق به این حساب پیدا نشد.");
      const p = parsed.data;
      const result = await pool.query(
        `INSERT INTO products (shop_id, name, description, price, stock_quantity, image_url)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, name, description, price, stock_quantity, image_url`,
        [req.params.shopId, p.name, p.description, p.price, p.stockQuantity, p.imageUrl || null]
      );
      res.status(201).json({ product: result.rows[0] });
    } catch (error) { next(error); }
  });

  app.post("/api/shops/:shopId/orders", orderLimiter, async (req, res, next) => {
    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, "invalid_order", "اطلاعات سفارش معتبر نیست.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const shop = await client.query("SELECT id FROM shops WHERE id = $1 AND is_active = TRUE", [req.params.shopId]);
      if (!shop.rowCount) {
        await client.query("ROLLBACK");
        return sendError(res, 404, "shop_not_found", "فروشگاه پیدا نشد.");
      }

      let subtotal = 0;
      const selected = [];
      const quantities = new Map();
      for (const item of parsed.data.items) {
        quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
      }
      if ([...quantities.values()].some(quantity => quantity > 99)) {
        await client.query("ROLLBACK");
        return sendError(res, 400, "quantity_too_large", "تعداد یک محصول بیش از حد مجاز است.");
      }

      for (const [productId, quantity] of quantities.entries()) {
        const product = await client.query(
          "SELECT id, name, price, stock_quantity FROM products WHERE id = $1 AND shop_id = $2 AND is_active = TRUE FOR UPDATE",
          [productId, req.params.shopId]
        );
        if (!product.rowCount) {
          await client.query("ROLLBACK");
          return sendError(res, 400, "product_unavailable", "یکی از محصولات در دسترس نیست.");
        }
        const p = product.rows[0];
        if (Number(p.stock_quantity) < quantity) {
          await client.query("ROLLBACK");
          return sendError(res, 409, "insufficient_stock", "موجودی یکی از محصولات کافی نیست.");
        }
        const lineTotal = Number(p.price) * quantity;
        if (!Number.isSafeInteger(lineTotal) || !Number.isSafeInteger(subtotal + lineTotal)) {
          await client.query("ROLLBACK");
          return sendError(res, 400, "order_total_too_large", "مبلغ سفارش بیش از حد مجاز است.");
        }
        subtotal += lineTotal;
        selected.push({ ...p, quantity, lineTotal });
      }
      const trackingToken = createOpaqueToken(32);
      const orderCode = crypto.randomBytes(5).toString("hex").toUpperCase();
      const order = await client.query(
        `INSERT INTO orders (shop_id, order_code, tracking_token_hash, customer_name, customer_phone, delivery_address, note, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, order_code, status, subtotal, created_at`,
        [req.params.shopId, orderCode, sha256Hex(trackingToken), parsed.data.customerName,
          parsed.data.customerPhone, parsed.data.deliveryAddress, parsed.data.note, subtotal]
      );
      for (const item of selected) {
        await client.query(
          "INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity, line_total) VALUES ($1, $2, $3, $4, $5, $6)",
          [order.rows[0].id, item.id, item.name, item.price, item.quantity, item.lineTotal]
        );
        await client.query("UPDATE products SET stock_quantity = stock_quantity - $1, updated_at = NOW() WHERE id = $2", [item.quantity, item.id]);
      }
      await client.query("COMMIT");
      res.status(201).json({
        order: { code: order.rows[0].order_code, status: order.rows[0].status, subtotal: order.rows[0].subtotal, createdAt: order.rows[0].created_at },
        trackingToken
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      next(error);
    } finally {
      client.release();
    }
  });

  app.get("/api/orders/track/:trackingToken", async (req, res, next) => {
    try {
      if (!/^[A-Za-z0-9_-]{30,60}$/.test(req.params.trackingToken)) return sendError(res, 404, "order_not_found", "سفارش پیدا نشد.");
      const result = await pool.query(
        `SELECT o.order_code, o.status, o.subtotal, o.created_at, s.name AS shop_name,
                COALESCE(json_agg(json_build_object('name', oi.product_name, 'quantity', oi.quantity, 'lineTotal', oi.line_total))
                  FILTER (WHERE oi.id IS NOT NULL), '[]'::json) AS items
         FROM orders o JOIN shops s ON s.id = o.shop_id
         LEFT JOIN order_items oi ON oi.order_id = o.id
         WHERE o.tracking_token_hash = $1
         GROUP BY o.id, s.name`,
        [sha256Hex(req.params.trackingToken)]
      );
      if (!result.rowCount) return sendError(res, 404, "order_not_found", "سفارش پیدا نشد.");
      res.json({ order: result.rows[0] });
    } catch (error) { next(error); }
  });

  app.get("/api/seller/analytics", requireAuth, async (req, res, next) => {
    try {
      const period = Number(req.query.period || 7);
      if (![7, 30].includes(period)) return sendError(res, 400, "invalid_period", "بازه آماری باید ۷ یا ۳۰ روز باشد.");
      const shopResult = await pool.query(
        "SELECT id FROM shops WHERE owner_user_id = $1 AND is_active = TRUE LIMIT 1",
        [req.user.id]
      );
      if (!shopResult.rowCount) return sendError(res, 404, "shop_not_found", "فروشگاه فعالی برای این حساب پیدا نشد.");
      const shopId = shopResult.rows[0].id;
      const [summary, daily, topProducts] = await Promise.all([
        pool.query(
          `SELECT COUNT(*)::int AS total_orders,
                  COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_orders,
                  COUNT(*) FILTER (WHERE status = 'accepted')::int AS accepted_orders,
                  COUNT(*) FILTER (WHERE status = 'preparing')::int AS preparing_orders,
                  COUNT(*) FILTER (WHERE status = 'sent')::int AS sent_orders,
                  COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_orders,
                  COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_orders,
                  COALESCE(SUM(subtotal) FILTER (WHERE status <> 'cancelled'), 0)::bigint AS gross_sales,
                  COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '1 day')::int AS orders_last_24h
           FROM orders WHERE shop_id = $1`,
          [shopId]
        ),
        pool.query(
          `SELECT TO_CHAR(day::date, 'YYYY-MM-DD') AS day,
                  COALESCE(SUM(o.subtotal) FILTER (WHERE o.status <> 'cancelled'), 0)::bigint AS sales,
                  COUNT(o.id)::int AS orders
           FROM generate_series(CURRENT_DATE - ($2::int - 1), CURRENT_DATE, INTERVAL '1 day') AS day
           LEFT JOIN orders o ON o.shop_id = $1 AND o.created_at >= day AND o.created_at < day + INTERVAL '1 day'
           GROUP BY day ORDER BY day`,
          [shopId, period]
        ),
        pool.query(
          `SELECT oi.product_name AS name, SUM(oi.quantity)::int AS quantity,
                  SUM(oi.line_total)::bigint AS sales
           FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE o.shop_id = $1 AND o.status <> 'cancelled'
           GROUP BY oi.product_id, oi.product_name
           ORDER BY quantity DESC, sales DESC LIMIT 5`,
          [shopId]
        )
      ]);
      res.json({
        period,
        definition: "gross_sales excludes cancelled orders; includes pending, accepted, preparing, sent and completed orders.",
        summary: summary.rows[0],
        daily: daily.rows,
        topProducts: topProducts.rows
      });
    } catch (error) { next(error); }
  });

  app.get("/api/seller/orders", requireAuth, async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT o.id, o.order_code, o.customer_name, o.customer_phone, o.status, o.subtotal, o.created_at,
                COALESCE(json_agg(json_build_object('name', oi.product_name, 'quantity', oi.quantity, 'lineTotal', oi.line_total))
                  FILTER (WHERE oi.id IS NOT NULL), '[]'::json) AS items
         FROM orders o JOIN shops s ON s.id = o.shop_id
         LEFT JOIN order_items oi ON oi.order_id = o.id
         WHERE s.owner_user_id = $1
         GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100`,
        [req.user.id]
      );
      res.json({ orders: result.rows });
    } catch (error) { next(error); }
  });

  app.patch("/api/seller/orders/:orderId/status", requireAuth, async (req, res, next) => {
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) return sendError(res, 400, "invalid_status", "وضعیت سفارش معتبر نیست.");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(
        `SELECT o.id, o.order_code, o.status
         FROM orders o JOIN shops s ON s.id = o.shop_id
         WHERE s.owner_user_id = $1 AND o.id = $2
         FOR UPDATE OF o`,
        [req.user.id, req.params.orderId]
      );
      if (!current.rowCount) {
        await client.query("ROLLBACK");
        return sendError(res, 404, "order_not_found", "سفارش پیدا نشد.");
      }
      const previousStatus = current.rows[0].status;
      const nextStatus = parsed.data.status;
      if (previousStatus === "cancelled" && nextStatus !== "cancelled") {
        await client.query("ROLLBACK");
        return sendError(res, 409, "cancelled_order_locked", "سفارش لغوشده قابل بازگشایی نیست؛ برای جلوگیری از خطای موجودی، سفارش جدید ثبت کنید.");
      }
      if (previousStatus !== "cancelled" && nextStatus === "cancelled") {
        await client.query(
          `UPDATE products p SET stock_quantity = p.stock_quantity + oi.quantity, updated_at = NOW()
           FROM order_items oi
           WHERE oi.order_id = $1 AND oi.product_id = p.id`,
          [req.params.orderId]
        );
      }
      const updated = await client.query(
        "UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, order_code, status, updated_at",
        [nextStatus, req.params.orderId]
      );
      await client.query("COMMIT");
      res.json({ order: updated.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      next(error);
    } finally {
      client.release();
    }
  });

  return app;
}
