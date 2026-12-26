import { httpObservability } from "./lib/http-observability";
import { shopRevisions } from "./db/schema";
import { defaultShop, shopSchema, type Shop } from "@omino/shared";
import { enforceLimits } from "./lib/request-limits";
import { catalogCache } from "./lib/catalog-cache";
import { checkoutPricingEvents, pricingConfigHistory } from "./db/schema";
import { z } from "zod";
import { deliveryPointSchema } from "@omino/shared";
import { matchZone, zonesSchema } from "./delivery-zones";
import { randomInt, createHash, timingSafeEqual } from "node:crypto";
import { serve } from "@hono/node-server";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import {
  addressInputSchema,
  adminAssignRiderSchema,
  adminBannerInputSchema,
  adminBannerPatchSchema,
  adminBroadcastSchema,
  adminBulkProductsSchema,
  adminBulkRidersSchema,
  adminCategoryInputSchema,
  adminCategoryImageSchema,
  adminCouponInputSchema,
  adminLoginSchema,
  adminOrderStatusSchema,
  adminProductInputSchema,
  adminMerchantInputSchema,
  adminMerchantCredentialsSchema,
  adminProductPatchSchema,
  adminRiderInputSchema,
  adminRiderCreateSchema,
  partnerApplicationSchema,
  riderLoginSchema,
  merchantLoginSchema,
  adminServiceAreaInputSchema,
  calculateBill,
  cartItemInputSchema,
  customRequestInputSchema,
  registerSchema,
  legacyPhoneOtpRequestSchema,
  legacyPhoneOtpVerifySchema,
  emailOtpRequestSchema,
  emailOtpVerifySchema,
  legacyEmailMigrationRequestSchema,
  legacyEmailMigrationVerifySchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  pincodeSchema,
  placeOrderSchema,
  productReviewInputSchema,
  riderLocationSchema,
  supportClaimInputSchema,
  updateProfileSchema,
  type Address,
  type AdminOrder,
  type Order,
  type User,
} from "@omino/shared";
import { db } from "./db/client";
import {
  addresses,
  adminAccounts,
  partnerApplications,
  adminSessions,
  banners,
  cartItems,
  categories,
  coupons,
  customRequests,
  customRequestMessages,
  merchants,
  merchantSessions,
  merchantOrderFulfillments,
  notifications,
  notificationReads,
  orderItems,
  orders,
  checkoutRequests,
  otpChallenges,
  emailChallenges,
  passwordResetTokens,
  productReviews,
  products,
  riders,
  riderAuthChallenges,
  riderSessions,
  serviceAreas,
  sessions,
  supportClaims,
  users,
  paymentIntents,
  paymentWebhookEvents,
  paymentRefundAudits,
  fcmDevices,
} from "./db/schema";
import {
  bestsellers,
  categoryTree,
  categoryFields,
  bannerFields,
  comboCrates,
  deals,
  getProduct,
  listProducts,
  productsForCategory,
  searchProducts,
} from "./lib/catalog";
import { checkoutPricing, clearCart, ensureCart, mergeCarts, readCart, setCartItem } from "./lib/cart";
import { hasAdminPermission, type AdminPermission } from "./lib/admin-access";
import { hashValue, hashPassword, randomOtp, randomToken, verifyPassword } from "./lib/crypto";
import { sendEmail, sendVerificationOtp, sendPasswordReset } from "./lib/email";
import { isFirebaseMessagingConfigured, sendFirebasePush } from "./lib/firebase-messaging";
import { dispatchOtp } from "./lib/messaging";
import {
  createRazorpayRefund,
  fetchRazorpayPayment,
  fetchRazorpayRefund,
  verifyRazorpaySignature,
  verifyRazorpayWebhook,
} from "./lib/payments";
import { remainingEta, statusFromAge, trackingFromOrder } from "./lib/status";
import { downloadDriveImage } from "./lib/google-drive";
import { persistProductPhoto } from "./lib/product-photo";
import { getChatMedia, isChatMediaConfigured, uploadChatMedia } from "./lib/chat-media";
import { getVapidPublicKey, isAllowedPushEndpoint, savePushSubscription, removePushSubscription, sendPushToActor } from "./lib/web-push";

type Variables = {
  user: User | null;
  cartId: string;
};

const app = new Hono<{ Variables: Variables }>();

app.use("*", httpObservability);

// Native Capacitor apps use localhost as their WebView origin.
const allowedOrigins = new Set([
  ...(process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)
    : []),
  "https://shop.omino.services",
  "https://rider.omino.services",
  "https://merchant.omino.services",
  "https://omino-five.vercel.app",
  "https://omino-rider.vercel.app",
  "https://omino-marchant.vercel.app",
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
]);

app.use(
  "*",
  cors({
    origin: (origin) => {
      if (!origin || origin === "null") return "";
      if (allowedOrigins.has(origin)) return origin;
      if (!process.env.ALLOWED_ORIGINS && process.env.NODE_ENV !== "production" &&
          /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin)) return origin;
      return "";
    },
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-Cart-Id",
      ...(process.env.NODE_ENV === "production" ? [] : ["X-Admin-Key"]),
    ],
    exposeHeaders: ["X-Cart-Id", "X-Request-Id"],
  }),
);

app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
});

function normalizeIndianPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function safeKeyMatch(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

const resourceId = z.string().uuid();
const authBodyLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: c => c.json({ error: "Request body too large" }, 413),
});
const generalBodyLimit = bodyLimit({
  maxSize: 16 * 1024 * 1024,
  onError: c => c.json({ error: "Request body too large" }, 413),
});
app.use("*", (c, next) =>
  /^\/(?:auth|(?:admin|merchant|rider)\/auth)\//.test(c.req.path)
    ? authBodyLimit(c, next)
    : generalBodyLimit(c, next),
);

app.use("*", async (c,next) => {
  const origin=c.req.header("origin");
  const companyCheck = c.req.method === "POST" && c.req.path === "/serviceability" &&
    (origin === "https://omino.services" || origin === "https://www.omino.services");
  if (!companyCheck && process.env.NODE_ENV==="production" && origin && !allowedOrigins.has(origin)
      && !["GET","HEAD","OPTIONS"].includes(c.req.method)) {
    return c.json({error:"Untrusted request origin"},403);
  }
  await enforceLimits(c.req);
  return next();
});

const cartEndpoints = new Set([
  "/cart", "/cart/quote", "/orders", "/auth/login", "/auth/email/otp/verify", "/auth/otp/verify",
]);

app.use("*", async (c, next) => {
  const header = c.req.header("authorization");
  const token = header?.startsWith("Bearer ")
    ? header.slice(7).trim()
    : null;
  let user: User | null = null;
  if (token && token.length <= 128) {
    const [session] = await db
      .select({
        userId: users.id,
        phone: users.phone,
        email: users.email,
        name: users.name,
        walletBalancePaise: users.walletBalancePaise,
        hasOminoPass: users.hasOminoPass,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, hashValue(token)), gte(sessions.expiresAt, new Date()), gte(sessions.createdAt, new Date(Date.now()-7*86400000))))
      .limit(1);
    if (session) {
      user = {
        id: session.userId,
        phone: session.phone ?? "",
        email: session.email,
        name: session.name,
        walletBalancePaise: session.walletBalancePaise,
        hasOminoPass: session.hasOminoPass,
      };
    }
  }

  c.set("user", user);
  // Polling, health probes and image requests must not create guest carts.
  if (!cartEndpoints.has(c.req.path)) return next();
  const headerId = resourceId.safeParse(c.req.header("x-cart-id"));
  const incomingCartId = headerId.success ? headerId.data : undefined;
  const cartId = await ensureCart(incomingCartId, user?.id);
  c.set("cartId", cartId);
  c.header("X-Cart-Id", cartId);
  await next();
});

function requireUser(user: User | null) {
  if (!user) {
    throw Object.assign(new Error("Login required"), { status: 401 });
  }
  return user;
}

async function pushNotification(input: {
  userId: string | null;
  title: string;
  body: string;
  type?: string;
  orderId?: string | null;
}) {
  await db.insert(notifications).values({
    userId: input.userId,
    title: input.title,
    body: input.body,
    type: input.type ?? "order",
    orderId: input.orderId ?? null,
  });
}

// A committed order or request must survive failed device lookups and slow providers.
function notifyAfterCommit(send: () => Promise<void>) {
  const task = send().catch(() => console.warn("[notifications] Post-commit delivery failed"));
  // Keep test cleanup deterministic. The long-running API can respond immediately.
  if (process.env.NODE_ENV === "test") return task;
}

async function pushNotificationSafely(input: {
  userId: string | null;
  title: string;
  body: string;
  type?: string;
  orderId?: string | null;
}) {
  try {
    await pushNotification(input);
    if (input.userId) {
      await sendFcmToActor("client", input.userId, input.title, input.body, {
        type: input.type ?? "order",
        ...(input.orderId ? { orderId: input.orderId } : {}),
      });
    }
  } catch {
    // The primary order/request/message write is already committed. A failed
    // notification must not turn that successful action into a misleading 500.
    console.warn("[notifications] Best-effort delivery failed");
  }
}

function toAddress(row: typeof addresses.$inferSelect): Address {
  return {
    id: row.id,
    label: row.label,
    line1: row.line1,
    line2: row.line2,
    landmark: row.landmark,
    pincode: row.pincode,
    city: row.city,
  };
}

async function serializeOrder(
  orderId: string,
  existingOrder?: typeof orders.$inferSelect,
  executor: Pick<typeof db, "select"> = db,
): Promise<Order | null> {
  const order =
    existingOrder ??
    (await executor.select().from(orders).where(eq(orders.id, orderId)).limit(1))[0];
  if (!order) return null;
  const [result] = await serializeOrderBatch([order], executor);
  return result ?? null;
}

const ORDER_BATCH_SIZE = 500;

function chunks<T>(rows: T[]): T[][] {
  const batches: T[][] = [];
  for (let offset = 0; offset < rows.length; offset += ORDER_BATCH_SIZE) {
    batches.push(rows.slice(offset, offset + ORDER_BATCH_SIZE));
  }
  return batches;
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
}

async function serializeOrderBatch(orderRows: (typeof orders.$inferSelect)[], executor: Pick<typeof db, "select"> = db): Promise<Order[]> {
  const result: Order[] = [];
  for (const batch of chunks(orderRows)) {
    const riderIds = [...new Set(batch.flatMap((row) => row.assignedRiderId ? [row.assignedRiderId] : []))];
    const [addressRows, itemRows, riderRows] = await Promise.all([
      executor.select().from(addresses).where(inArray(addresses.id, [...new Set(batch.map((row) => row.addressId))])),
      executor.select().from(orderItems).where(inArray(orderItems.orderId, batch.map((row) => row.id))),
      riderIds.length
        ? executor.select().from(riders).where(inArray(riders.id, riderIds))
        : Promise.resolve([]),
    ]);
    const addressesById = new Map(addressRows.map((row) => [row.id, row]));
    const itemsByOrder = groupBy(itemRows, (row) => row.orderId);
    const ridersById = new Map(riderRows.map((row) => [row.id, row]));
    for (const order of batch) {
      result.push(formatOrder(
        order,
        addressesById.get(order.addressId),
        itemsByOrder.get(order.id) ?? [],
        order.assignedRiderId ? ridersById.get(order.assignedRiderId) : undefined,
      ));
    }
  }
  return result;
}

function formatOrder(
  order: typeof orders.$inferSelect,
  existingAddress: typeof addresses.$inferSelect | undefined,
  items: (typeof orderItems.$inferSelect)[],
  rider: typeof riders.$inferSelect | undefined,
): Order {
  // Older/imported orders can outlive or lack their address row. Keep the
  // admin overview resilient instead of crashing the entire dashboard.
  const address = order.destination ?? existingAddress ?? {
    id: order.addressId,
    deliveryPoint: null,
    label: "Address unavailable",
    line1: "Address unavailable",
    line2: "",
    landmark: "",
    pincode: "",
    city: "",
    userId: order.userId,
    createdAt: order.createdAt,
  };
  const assignedRider = rider
    ? {
        name: rider.name,
        phone: rider.phone,
        vehicle: rider.vehicle,
        rating: rider.rating,
      }
    : null;
  const status = statusFromAge(
    order.createdAt,
    new Date(),
    order.cancelledAt,
    order.statusOverride,
  );
  const paymentMethod = order.paymentMethod as Order["paymentMethod"];
  const paymentStatus: Order["paymentStatus"] =
    status === "cancelled"
      ? paymentMethod === "cod"
        ? "pending"
        : "refunded"
      : paymentMethod === "cod"
        ? order.codCollectedAt ? "paid" : "pending"
        : "paid";
  return {
    id: order.id,
    riderStars:order.riderStars, riderReview:order.riderReview,
    status,
    paymentMethod,
    paymentStatus,
    codCollectedAt: order.codCollectedAt?.toISOString() ?? null,
    codCollectedAmountPaise: order.codCollectedAmountPaise ?? null,
    codCollectedByRiderId: order.codCollectedByRiderId ?? null,
    etaMinutes: remainingEta(order.createdAt, order.etaMinutes),
    createdAt: order.createdAt.toISOString(),
    address: toAddress(address),
    items: items.map((item) => ({
      productId: item.productId,
      name: item.name,
      unit: item.unit,
      emoji: item.emoji,
      quantity: item.quantity,
      pricePaise: item.pricePaise,
    })),
    bill: {
      itemTotalPaise: order.itemTotalPaise,
      deliveryFeePaise: order.deliveryFeePaise,
      handlingFeePaise: order.handlingFeePaise,
      smallCartFeePaise: order.smallCartFeePaise,
      discountPaise: Math.max(
        0,
        order.itemTotalPaise +
          order.deliveryFeePaise +
          order.handlingFeePaise +
          order.smallCartFeePaise -
          order.grandTotalPaise,
      ),
      tipPaise: 0,
      cashbackPaise: 0,
      couponCode: null,
      grandTotalPaise: order.grandTotalPaise,
    },
    tracking: trackingFromOrder(
      order.id,
      address.city,
      address.pincode,
      order.createdAt,
      new Date(),
      order.cancelledAt,
      order.statusOverride,
      order.gpsAt && Date.now()-order.gpsAt.getTime()<90000 ? { lat: order.riderLat, lng: order.riderLng } : undefined,
      assignedRider, address.deliveryPoint,
    ),
  };
}

app.onError((error, c) => {
  if (error instanceof SyntaxError && c.req.raw.bodyUsed && /JSON/i.test(error.message)) {
    return c.json({ error: "Invalid JSON request body" }, 400);
  }
  if (error.name === "ZodError" && "issues" in error && Array.isArray(error.issues)) {
    const details = error.issues
      .map((issue) => {
        const path = Array.isArray(issue.path) ? issue.path.join(".") : "";
        return path ? `${path}: ${issue.message}` : issue.message;
      })
      .slice(0, 5);
    return c.json({
      error: details.length ? `Invalid request: ${details.join("; ")}` : "Invalid request",
    }, 400);
  }
  if ("status" in error && error.status === 429) c.header("Retry-After","60");
  const status = "status" in error && typeof error.status === "number" ? error.status : 500;
  const message =
    status >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : error.message || "Server error";
  return c.json({ error: message }, status as 400);
});

app.get("/health", (c) => c.json({ ok: true }));

app.post("/auth/migrate/email/request", async (c) => {
  const current = requireUser(c.get("user"));
  const body = legacyEmailMigrationRequestSchema.parse(await c.req.json());
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).limit(1);
  if (existing && existing.id !== current.id) return c.json({ error: "This email is already linked to another account" }, 409);
  const code = randomOtp();
  await db.insert(emailChallenges).values({
    email: body.email,
    codeHash: hashValue(code),
    expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  if (process.env.NODE_ENV !== "test") {
    try { await sendVerificationOtp(body.email, code); } catch {
      return c.json({ error: "Email delivery is temporarily unavailable" }, 503);
    }
  }
  return c.json({ ok: true, ...(process.env.NODE_ENV !== "production" ? { devOtp: code } : {}) });
});

app.post("/auth/migrate/email/verify", async (c) => {
  const current = requireUser(c.get("user"));
  const body = legacyEmailMigrationVerifySchema.parse(await c.req.json());
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).limit(1);
  if (existing && existing.id !== current.id) return c.json({ error: "This email is already linked to another account" }, 409);
  const [challenge] = await db.select().from(emailChallenges)
    .where(and(eq(emailChallenges.email, body.email), eq(emailChallenges.codeHash, hashValue(body.code))))
    .orderBy(desc(emailChallenges.createdAt)).limit(1);
  if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
    return c.json({ error: "Invalid or expired verification code" }, 401);
  }
  const [consumed] = await db.update(emailChallenges).set({ consumedAt: new Date() })
    .where(and(eq(emailChallenges.id, challenge.id), isNull(emailChallenges.consumedAt)))
    .returning({ id: emailChallenges.id });
  if (!consumed) return c.json({ error: "Invalid or expired verification code" }, 401);
  const [updated] = await db.update(users).set({
    email: body.email,
    passwordHash: await hashPassword(body.password),
    emailVerifiedAt: new Date(),
  }).where(and(eq(users.id, current.id), isNull(users.email))).returning();
  if (!updated) return c.json({ error: "This account has already been migrated" }, 409);
  return c.json({ ok: true, user: {
    id: updated.id,
    phone: updated.phone ?? "",
    email: updated.email,
    name: updated.name,
    walletBalancePaise: updated.walletBalancePaise,
    hasOminoPass: updated.hasOminoPass,
  } });
});

app.post("/auth/register", async (c) => {
  const body = registerSchema.parse(await c.req.json());
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).limit(1);
  if (existing) return c.json({ error: "An account with this email already exists" }, 409);

  const passwordHashValue = await hashPassword(body.password);
  await db.insert(users).values({
    email: body.email,
    passwordHash: passwordHashValue,
    name: body.name ?? null,
    phone: null,
  });
  const code = randomOtp();
  await db.insert(emailChallenges).values({
    email: body.email,
    codeHash: hashValue(code),
    expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  if (process.env.NODE_ENV !== "test") {
    try {
      await sendVerificationOtp(body.email, code);
    } catch (error) {
      // Log only a bounded, non-sensitive failure category; never log tokens, OTPs, or provider response bodies.
      const reason = error instanceof Error ? error.message : "";
      const failureCategory = reason === "Gmail API is not configured" || reason === "Gmail sender address is not configured"
        ? "configuration"
        : reason === "Unable to authenticate with Gmail API"
          ? "oauth_token_exchange"
          : /^Gmail API send failed with status (\d{3})/.test(reason)
            ? `gmail_send_http_${reason.match(/^Gmail API send failed with status (\d{3})/)?.[1]}`
            : "unknown_email_delivery_error";
      console.error("[email] Registration verification delivery failed", { category: failureCategory });
      await db.delete(emailChallenges).where(eq(emailChallenges.email, body.email));
      await db.delete(users).where(eq(users.email, body.email));
      return c.json({ error: "Email delivery is temporarily unavailable. Please try again later." }, 503);
    }
  }
  const payload: { ok: boolean; devOtp?: string } = { ok: true };
  if (process.env.NODE_ENV !== "production") payload.devOtp = code;
  return c.json(payload, 201);
});

app.post("/auth/email/otp/request", async (c) => {
  const body = emailOtpRequestSchema.parse(await c.req.json());
  const [user] = await db.select().from(users).where(eq(users.email, body.email)).limit(1);
  if (!user || user.emailVerifiedAt) return c.json({ ok: true });
  const code = randomOtp();
  await db.insert(emailChallenges).values({
    email: body.email,
    codeHash: hashValue(code),
    expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  if (process.env.NODE_ENV !== "test") {
    try { await sendVerificationOtp(body.email, code); } catch {
      return c.json({ error: "Email delivery is temporarily unavailable" }, 503);
    }
  }
  return c.json({ ok: true, ...(process.env.NODE_ENV !== "production" ? { devOtp: code } : {}) });
});

app.post("/auth/email/otp/verify", async (c) => {
  const body = emailOtpVerifySchema.parse(await c.req.json());
  const [challenge] = await db.select().from(emailChallenges)
    .where(and(eq(emailChallenges.email, body.email), eq(emailChallenges.codeHash, hashValue(body.code))))
    .orderBy(desc(emailChallenges.createdAt)).limit(1);
  if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
    return c.json({ error: "Invalid or expired verification code" }, 401);
  }
  const [consumed] = await db.update(emailChallenges).set({ consumedAt: new Date() })
    .where(and(eq(emailChallenges.id, challenge.id), isNull(emailChallenges.consumedAt)))
    .returning({ id: emailChallenges.id });
  if (!consumed) return c.json({ error: "Invalid or expired verification code" }, 401);

  const [user] = await db.update(users).set({ emailVerifiedAt: new Date() })
    .where(eq(users.email, body.email)).returning();
  if (!user) return c.json({ error: "Account not found" }, 404);
  const token = randomToken();
  await db.insert(sessions).values({
    userId: user.id,
    tokenHash: hashValue(token),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
  });
  const guestCartId = body.cartId ?? c.get("cartId");
  const userCartId = await ensureCart(null, user.id);
  const cart = await mergeCarts(guestCartId, userCartId);
  return c.json({
    token,
    user: { id: user.id, phone: user.phone ?? "", email: user.email, name: user.name,
      walletBalancePaise: user.walletBalancePaise, hasOminoPass: user.hasOminoPass },
    cart,
  });
});

app.post("/auth/login", async (c) => {
  const body = loginSchema.parse(await c.req.json());
  const [user] = await db.select().from(users).where(eq(users.email, body.email)).limit(1);
  if (!user || !user.passwordHash || !user.emailVerifiedAt || !(await verifyPassword(body.password, user.passwordHash))) {
    return c.json({ error: "Invalid email or password" }, 401);
  }
  const token = randomToken();
  await db.insert(sessions).values({
    userId: user.id,
    tokenHash: hashValue(token),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
  });
  const guestCartId = body.cartId ?? c.get("cartId");
  const userCartId = await ensureCart(null, user.id);
  const cart = await mergeCarts(guestCartId, userCartId);
  return c.json({
    token,
    user: { id: user.id, phone: user.phone ?? "", email: user.email, name: user.name,
      walletBalancePaise: user.walletBalancePaise, hasOminoPass: user.hasOminoPass },
    cart,
  });
});

app.post("/auth/password/forgot", async (c) => {
  const body = forgotPasswordSchema.parse(await c.req.json());
  const baseUrl = process.env.WEB_APP_URL?.trim();
  if (!baseUrl) return c.json({ error: "Password reset is temporarily unavailable" }, 503);
  const [user] = await db.select().from(users).where(eq(users.email, body.email)).limit(1);
  if (user?.emailVerifiedAt) {
    const rawToken = randomToken();
    await db.insert(passwordResetTokens).values({
      userId: user.id,
      tokenHash: hashValue(rawToken),
      expiresAt: new Date(Date.now() + 15 * 60_000),
    });
    const resetUrl = new URL("/reset-password", baseUrl);
    resetUrl.searchParams.set("token", rawToken);
    try { await sendPasswordReset(body.email, resetUrl.toString()); } catch {
      await db.delete(passwordResetTokens).where(eq(passwordResetTokens.tokenHash, hashValue(rawToken)));
      return c.json({ error: "Password reset email could not be sent" }, 503);
    }
  }
  return c.json({ ok: true, message: "If the account exists, password reset instructions will be sent. Check your inbox and spam or junk folder." });
});

app.post("/auth/password/reset", async (c) => {
  const body = resetPasswordSchema.parse(await c.req.json());
  const [reset] = await db.select().from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, hashValue(body.token))).limit(1);
  if (!reset || reset.consumedAt || reset.expiresAt.getTime() < Date.now()) {
    return c.json({ error: "Invalid or expired password reset link" }, 400);
  }
  const [consumed] = await db.update(passwordResetTokens).set({ consumedAt: new Date() })
    .where(and(eq(passwordResetTokens.id, reset.id), isNull(passwordResetTokens.consumedAt)))
    .returning({ id: passwordResetTokens.id });
  if (!consumed) return c.json({ error: "Invalid or expired password reset link" }, 400);
  await db.update(users).set({ passwordHash: await hashPassword(body.password) }).where(eq(users.id, reset.userId));
  await db.delete(sessions).where(eq(sessions.userId, reset.userId));
  return c.json({ ok: true });
});

app.get("/payments/config", (c) => c.json({
  availableMethods: ["cod"],
  onlinePaymentsEnabled: false,
  message: "Cash on Delivery is currently the only payment option.",
}));

app.post("/payments/create-order", (c) =>
  c.json({ error: "Online payments are temporarily disabled. Choose Cash on Delivery." }, 410),
);

app.post("/payments/verify", (c) =>
  c.json({ error: "Online payments are temporarily disabled." }, 410),
);

app.post("/payments/webhook", async (c) => {
  const rawBody = await c.req.text();
  const signature = c.req.header("x-razorpay-signature");
  if (!verifyRazorpayWebhook(rawBody, signature)) {
    return c.json({ error: "Invalid webhook signature" }, 401);
  }

  let payload: {
    event?: string;
    payload?: {
      payment?: { entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        captured?: boolean;
      } };
      refund?: { entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
      } };
    };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return c.json({ error: "Invalid webhook payload" }, 400);
  }

  const eventId = c.req.header("x-razorpay-event-id");
  const payment = payload.payload?.payment?.entity;
  const refund = payload.payload?.refund?.entity;
  if (!eventId || !payload.event) {
    return c.json({ error: "Missing Razorpay event ID or type" }, 400);
  }

  const [existingEvent] = await db
    .select({ id: paymentWebhookEvents.id })
    .from(paymentWebhookEvents)
    .where(eq(paymentWebhookEvents.gatewayEventId, eventId))
    .limit(1);
  if (existingEvent) return c.json({ ok: true, duplicate: true });

  if ((payload.event === "payment.captured" || payload.event === "payment.failed") && payment?.id && payment.order_id) {
    const [intent] = await db
      .select()
      .from(paymentIntents)
      .where(eq(paymentIntents.gatewayOrderId, payment.order_id))
      .limit(1);

    if (intent && intent.status === "created" &&
        payment.amount === intent.amountPaise && payment.currency === intent.currency) {
      if (payload.event === "payment.captured" && payment.status === "captured" && payment.captured === true) {
        await db.transaction(async (tx) => {
          const claimed = await tx.update(paymentIntents).set({
            status: "paid",
            gatewayPaymentId: payment.id!,
            paidAt: new Date(),
          }).where(and(eq(paymentIntents.id, intent.id), eq(paymentIntents.status, "created")))
            .returning({ id: paymentIntents.id });
          if (claimed.length && intent.purpose === "wallet") {
            await tx.update(users).set({
              walletBalancePaise: sql`${users.walletBalancePaise} + ${intent.amountPaise}`,
            }).where(eq(users.id, intent.userId));
          }
        });
      } else if (payload.event === "payment.failed") {
        await db.update(paymentIntents)
          .set({ status: "failed" })
          .where(and(eq(paymentIntents.id, intent.id), eq(paymentIntents.status, "created")));
      }
    }
  }

  if (["refund.created", "refund.processed", "refund.failed"].includes(payload.event) &&
      refund?.id && refund.payment_id && Number.isSafeInteger(refund.amount)) {
    const [intent] = await db.select().from(paymentIntents)
      .where(eq(paymentIntents.gatewayPaymentId, refund.payment_id)).limit(1);
    if (intent && intent.purpose === "order" &&
        (refund.currency ?? intent.currency) === intent.currency &&
        refund.amount! > 0 && refund.amount! <= intent.amountPaise) {
      const providerStatus = payload.event === "refund.processed"
        ? "processed"
        : payload.event === "refund.failed"
          ? "failed"
          : "pending";
      const now = new Date();
      await db.update(paymentRefundAudits).set({
        gatewayRefundId: refund.id,
        gatewayRefundStatus: providerStatus,
        updatedAt: now,
      }).where(eq(paymentRefundAudits.paymentIntentId, intent.id));
      await db.update(paymentIntents).set({
        gatewayRefundId: refund.id,
        gatewayRefundStatus: providerStatus,
        gatewayRefundAmountPaise: refund.amount!,
        gatewayRefundUpdatedAt: now,
        ...(providerStatus === "processed"
          ? { status: "refunded", refundedAt: now }
          : providerStatus === "failed"
            ? { status: "refund_failed" }
            : {}),
      }).where(eq(paymentIntents.id, intent.id));
    }
  }

  await db.insert(paymentWebhookEvents).values({
    gatewayEventId: eventId,
    eventType: payload.event,
  }).onConflictDoNothing({ target: paymentWebhookEvents.gatewayEventId });
  return c.json({ ok: true });
});

app.get("/admin/payments/refunds", async (c) => {
  await requireAdmin(c, "refunds:read");
  const rows = await db.select({
    id: paymentIntents.id,
    userId: paymentIntents.userId,
    orderId: paymentIntents.orderId,
    gatewayOrderId: paymentIntents.gatewayOrderId,
    gatewayPaymentId: paymentIntents.gatewayPaymentId,
    amountPaise: paymentIntents.amountPaise,
    currency: paymentIntents.currency,
    purpose: paymentIntents.purpose,
    paymentStatus: paymentIntents.status,
    paidAt: paymentIntents.paidAt,
    refundedAt: paymentIntents.refundedAt,
    walletCreditedAt: paymentIntents.walletCreditedAt,
    gatewayRefundId: paymentIntents.gatewayRefundId,
    gatewayRefundStatus: paymentIntents.gatewayRefundStatus,
    gatewayRefundAmountPaise: paymentIntents.gatewayRefundAmountPaise,
    gatewayRefundUpdatedAt: paymentIntents.gatewayRefundUpdatedAt,
    customerPhone: users.phone,
    customerName: users.name,
  }).from(paymentIntents)
    .innerJoin(users, eq(paymentIntents.userId, users.id))
    .where(or(
      eq(paymentIntents.status, "wallet_credited"),
      eq(paymentIntents.status, "paid"),
      eq(paymentIntents.status, "refund_requested"),
      isNotNull(paymentIntents.gatewayRefundId),
    ))
    .orderBy(desc(paymentIntents.createdAt))
    .limit(200);

  const auditRows = await db.select({
    paymentIntentId: paymentRefundAudits.paymentIntentId,
    adminId: paymentRefundAudits.adminId,
    adminName: adminAccounts.name,
    reason: paymentRefundAudits.reason,
    auditStatus: paymentRefundAudits.gatewayRefundStatus,
    auditCreatedAt: paymentRefundAudits.createdAt,
    auditUpdatedAt: paymentRefundAudits.updatedAt,
  }).from(paymentRefundAudits)
    .leftJoin(adminAccounts, eq(paymentRefundAudits.adminId, adminAccounts.id));
  const auditByIntent = new Map(auditRows.map((audit) => [audit.paymentIntentId, audit]));

  return c.json({
    refunds: rows.map((row) => ({
      ...row,
      ...(auditByIntent.get(row.id) ? {
        refundReason: auditByIntent.get(row.id)!.reason,
        refundAdminName: auditByIntent.get(row.id)!.adminName,
        refundAdminId: auditByIntent.get(row.id)!.adminId,
        refundAuditStatus: auditByIntent.get(row.id)!.auditStatus,
        refundAuditCreatedAt: auditByIntent.get(row.id)!.auditCreatedAt.toISOString(),
        refundAuditUpdatedAt: auditByIntent.get(row.id)!.auditUpdatedAt.toISOString(),
      } : {}),
      paidAt: row.paidAt?.toISOString() ?? null,
      refundedAt: row.refundedAt?.toISOString() ?? null,
      walletCreditedAt: row.walletCreditedAt?.toISOString() ?? null,
      gatewayRefundUpdatedAt: row.gatewayRefundUpdatedAt?.toISOString() ?? null,
    })),
  });
});

app.post("/admin/payments/intents/:intentId/refund", async (c) => {
  const admin = await requireAdmin(c, "refunds:write");
  const requestBody = await c.req.json().catch(() => ({})) as { reason?: unknown };
  const reason = typeof requestBody.reason === "string" ? requestBody.reason.trim() : "";
  if (reason.length < 5 || reason.length > 500) {
    return c.json({ error: "Refund reason must be between 5 and 500 characters" }, 400);
  }
  const intentId = c.req.param("intentId");
  const [intent] = await db.select().from(paymentIntents)
    .where(eq(paymentIntents.id, intentId)).limit(1);
  if (!intent) return c.json({ error: "Payment intent not found" }, 404);
  if (intent.purpose !== "order") {
    return c.json({ error: "Only captured order payments can be refunded here" }, 409);
  }
  if (!intent.gatewayPaymentId || !["paid", "refund_requested"].includes(intent.status)) {
    return c.json({ error: "Payment is not eligible for a new refund. Wallet credits and completed refunds cannot be refunded here." }, 409);
  }
  if (intent.gatewayRefundId) {
    return c.json({ error: "A Razorpay refund already exists for this payment", refundId: intent.gatewayRefundId }, 409);
  }

  // Verify capture before the first request. A retry of an already-claimed
  // refund must reuse the same provider idempotency key and payload even if
  // Razorpay has already moved the payment into a refunded state.
  if (intent.status === "paid") {
    const payment = await fetchRazorpayPayment(intent.gatewayPaymentId);
    if (
      payment.id !== intent.gatewayPaymentId ||
      payment.order_id !== intent.gatewayOrderId ||
      payment.amount !== intent.amountPaise ||
      payment.currency !== intent.currency ||
      payment.status !== "captured" ||
      payment.captured !== true
    ) {
      return c.json({ error: "Razorpay does not confirm this captured payment; refund was not issued" }, 409);
    }
  }

  const amountPaise = intent.amountPaise;
  if (intent.status === "paid") {
    const claimed = await db.update(paymentIntents).set({
      status: "refund_requested",
      gatewayRefundAmountPaise: amountPaise,
      gatewayRefundUpdatedAt: new Date(),
    }).where(and(
      eq(paymentIntents.id, intent.id),
      eq(paymentIntents.status, "paid"),
      isNull(paymentIntents.gatewayRefundId),
    )).returning({ id: paymentIntents.id });
    if (!claimed.length) {
      return c.json({ error: "Payment refund is already being processed; refresh the ledger" }, 409);
    }
  }

  // The stable key and audit row are reused for retries of this intent.
  const idempotencyKey = `omino-${intent.id}`;
  await db.insert(paymentRefundAudits).values({
    paymentIntentId: intent.id,
    adminId: admin?.id ?? null,
    idempotencyKey,
    reason,
    amountPaise,
    gatewayRefundStatus: "requested",
  }).onConflictDoNothing({ target: paymentRefundAudits.paymentIntentId });
  const refund = await createRazorpayRefund(
    intent.gatewayPaymentId,
    amountPaise,
    idempotencyKey,
  );
  if (
    refund.payment_id !== intent.gatewayPaymentId ||
    refund.amount !== amountPaise ||
    refund.currency !== intent.currency
  ) {
    return c.json({ error: "Razorpay returned a refund that does not match the requested payment and amount" }, 502);
  }
  if (!["pending", "processed", "failed"].includes(refund.status)) {
    return c.json({ error: "Razorpay returned an unsupported refund status" }, 502);
  }

  const now = new Date();
  await db.update(paymentRefundAudits).set({ gatewayRefundId: refund.id, gatewayRefundStatus: refund.status, updatedAt: now }).where(eq(paymentRefundAudits.paymentIntentId, intent.id));
  await db.update(paymentIntents).set({
    gatewayRefundId: refund.id,
    gatewayRefundStatus: refund.status,
    gatewayRefundAmountPaise: refund.amount,
    gatewayRefundUpdatedAt: now,
    ...(refund.status === "processed"
      ? { status: "refunded", refundedAt: now }
      : refund.status === "failed"
        ? { status: "refund_failed" }
        : {}),
  }).where(eq(paymentIntents.id, intent.id));

  return c.json({
    ok: true,
    refund: {
      id: refund.id,
      paymentId: refund.payment_id,
      amountPaise: refund.amount,
      currency: refund.currency,
      status: refund.status,
    },
  });
});

app.post("/admin/payments/refunds/:refundId/reconcile", async (c) => {
  await requireAdmin(c, "refunds:write");
  const refundId = c.req.param("refundId");
  const [intent] = await db.select().from(paymentIntents)
    .where(eq(paymentIntents.gatewayRefundId, refundId)).limit(1);
  if (!intent?.gatewayPaymentId) return c.json({ error: "Refund record not found" }, 404);

  const refund = await fetchRazorpayRefund(refundId);
  if (refund.id !== refundId || refund.payment_id !== intent.gatewayPaymentId ||
      refund.currency !== intent.currency || refund.amount !== intent.gatewayRefundAmountPaise) {
    return c.json({ error: "Razorpay refund does not match the stored refund record" }, 409);
  }
  if (!["pending", "processed", "failed"].includes(refund.status)) {
    return c.json({ error: "Razorpay returned an unsupported refund status" }, 502);
  }

  const now = new Date();
  await db.update(paymentRefundAudits).set({ gatewayRefundStatus: refund.status, updatedAt: now }).where(eq(paymentRefundAudits.paymentIntentId, intent.id));
  await db.update(paymentIntents).set({
    gatewayRefundStatus: refund.status,
    gatewayRefundUpdatedAt: now,
    ...(refund.status === "processed" ? { status: "refunded", refundedAt: now } : {}),
  }).where(eq(paymentIntents.id, intent.id));

  return c.json({
    ok: true,
    refund: {
      id: refund.id,
      paymentId: refund.payment_id,
      amountPaise: refund.amount,
      currency: refund.currency,
      status: refund.status,
    },
  });
});

app.post("/auth/otp/request", async (c) => {
  const body = legacyPhoneOtpRequestSchema.parse(await c.req.json());
  const phone = normalizeIndianPhone(body.phone);
  const code = randomOtp();
  await db.insert(otpChallenges).values({
    phone,
    codeHash: hashValue(code),
    expiresAt: new Date(Date.now() + 5 * 60_000),
  });
  const delivery = await dispatchOtp(phone, code);
  if (!delivery.delivered) {
    await db.delete(otpChallenges).where(and(eq(otpChallenges.phone, phone), eq(otpChallenges.codeHash, hashValue(code))));
    if (process.env.NODE_ENV === "production") return c.json({ error: "OTP delivery is temporarily unavailable" }, 503);
  }
  return c.json({
    ok: true,
    channel: delivery.channel,
    ...(process.env.NODE_ENV !== "production" ? { devOtp: code } : {}),
  });
});

app.post("/auth/otp/verify", async (c) => {
  const body = legacyPhoneOtpVerifySchema.parse(await c.req.json());
  const [challenge] = await db
    .select()
    .from(otpChallenges)
    .where(and(eq(otpChallenges.phone, normalizeIndianPhone(body.phone)), eq(otpChallenges.codeHash, hashValue(body.code))))
    .orderBy(desc(otpChallenges.createdAt))
    .limit(1);

  if (!challenge || challenge.consumedAt || challenge.expiresAt.getTime() < Date.now()) {
    return c.json({ error: "Invalid or expired OTP" }, 401);
  }

  const [consumedChallenge] = await db
    .update(otpChallenges)
    .set({ consumedAt: new Date() })
    .where(and(eq(otpChallenges.id, challenge.id), isNull(otpChallenges.consumedAt)))
    .returning({ id: otpChallenges.id });
  if (!consumedChallenge) {
    return c.json({ error: "Invalid or expired OTP" }, 401);
  }

  const normalizedPhone = normalizeIndianPhone(body.phone);
  let [user] = await db.select().from(users).where(eq(users.phone, normalizedPhone)).limit(1);
  if (!user) {
    [user] = await db.insert(users).values({ phone: normalizedPhone }).returning();
  }

  const token = randomToken();
  await db.insert(sessions).values({
    userId: user.id,
    tokenHash: hashValue(token),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
  });

  const guestCartId = body.cartId ?? c.get("cartId");
  const userCartId = await ensureCart(null, user.id);
  const cart = await mergeCarts(guestCartId, userCartId);

  return c.json({
    token,
    user: {
      id: user.id,
      phone: user.phone ?? "",
      email: user.email,
      name: user.name,
      walletBalancePaise: user.walletBalancePaise,
      hasOminoPass: user.hasOminoPass,
    },
    cart,
  });
});

app.post("/auth/logout-all", async (c) => {
  const user = requireUser(c.get("user"));
  await db.transaction(async tx => {
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await tx.delete(fcmDevices).where(and(
      eq(fcmDevices.actorType, "client"),
      eq(fcmDevices.actorId, user.id),
    ));
  });
  return c.json({ ok: true });
});

app.post("/auth/logout", async (c) => {
  const auth = c.req.header("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashValue(token)));
  }
  return c.json({ ok: true });
});

app.get("/me", async (c) => {
  const user = requireUser(c.get("user"));
  return c.json({ user });
});

app.patch("/me", async (c) => {
  const user = requireUser(c.get("user"));
  const body = updateProfileSchema.parse(await c.req.json());
  const [updated] = await db
    .update(users)
    .set({ name: body.name })
    .where(eq(users.id, user.id))
    .returning();
  return c.json({
    user: {
      id: updated.id,
      phone: updated.phone ?? "",
      email: updated.email,
      name: updated.name,
      walletBalancePaise: updated.walletBalancePaise,
      hasOminoPass: updated.hasOminoPass,
    },
  });
});

app.post("/wallet/topup", async (c) => {
  requireUser(c.get("user"));
  return c.json({ error: "Wallet funding is paused. Cash on Delivery only." }, 410);
});

app.post("/pass/subscribe", (c) => {
  requireUser(c.get("user"));
  return c.json({error:"Wallet payments and new Pass subscriptions are paused."},410);
});

app.get("/art/:file", async (c) => {
  const slug = c.req.param("file").replace(/\.svg$/, "");
  const [prod] = await db
    .select()
    .from(products)
    .where(eq(products.slug, slug))
    .limit(1);
  const tint = prod && /^#[0-9a-f]{6}$/i.test(prod.tint) ? prod.tint : "#ECFDF3";
  const brand = (prod?.brand ?? "OMINO").replace(/[<>&"]/g, "");
  const unit = (prod?.unit ?? "").replace(/[<>&"]/g, "");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
  <defs>
    <radialGradient id="g" cx="50%" cy="38%" r="65%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${tint}" stop-opacity="1"/>
    </radialGradient>
  </defs>
  <rect width="240" height="240" rx="28" fill="url(#g)"/>
  <circle cx="120" cy="110" r="68" fill="#ffffff" fill-opacity="0.55"/>
  <path d="M81 93h78l7 59H74z M102 95V82a18 18 0 0 1 36 0v13" fill="none" stroke="#5141c5" stroke-width="6" stroke-linejoin="round"/>
  <rect x="16" y="190" width="96" height="28" rx="10" fill="#ffffff" fill-opacity="0.92"/>
  <text x="64" y="209" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="700" fill="#14181f">${brand}</text>
  ${unit ? `<rect x="148" y="190" width="76" height="28" rx="10" fill="#0c831f" fill-opacity="0.12"/><text x="186" y="209" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="700" fill="#0c831f">${unit}</text>` : ""}
</svg>`;
  return c.body(svg, 200, {
    "Content-Type": "image/svg+xml",
    "Cache-Control": "public, max-age=86400",
  });
});

// One launch hub can serve several overlapping circles, including across postal boundaries.
async function coverage(pin?: string, point?: {lat:number;lng:number} | null, executor: Pick<typeof db,"select"> = db) {
  const rows = await executor.select().from(serviceAreas)
    .where(inArray(serviceAreas.pincode, pin && pin !== "533001" ? ["533001",pin] : ["533001"]));
  const hub = rows.find(row => row.pincode === "533001");
  if (hub?.zones?.length) {
    const zone = point && matchZone(hub.zones,point);
    return {area: zone ? hub : undefined, radius:true, name:zone?.name, meters:zone ? Math.round(zone.meters) : undefined};
  }
  return {area:rows.find(row => row.pincode === pin), radius:false, name:undefined, meters:undefined};
}

function coverageError(radius:boolean, hasPoint:boolean) {
  if (!radius) return "This pincode is not serviceable";
  return hasPoint ? "Outside the current delivery radius." : "Use current location on your delivery address to check coverage.";
}

app.post("/serviceability", async c => {
  c.header("Cache-Control","no-store");
  const point = deliveryPointSchema.parse(await c.req.json());
  const {area,radius,name} = await coverage(undefined,point);
  if (!radius) return c.json({needsPincode:true});
  return c.json({pincode:"533001", serviceable:!!area, zoneName:name,
    city:area?.city ?? null, etaMinutes:area?.etaMinutes ?? null,
    message:area ? "We deliver to " + name + "." : coverageError(true,true)});
});

app.get("/serviceability", async (c) => {
  c.header("Cache-Control","no-store");
  const pincode = pincodeSchema.parse(c.req.query("pincode"));
  const {area,radius} = await coverage(pincode);
  if (radius) return c.json({pincode, serviceable:false, needsLocation:true, city:null, etaMinutes:null,
    message:"Check your current location to confirm delivery."});
  if (!area) {
    return c.json({
      pincode,
      serviceable: false,
      city: null,
      etaMinutes: null,
      message: "OMINO is not delivering to this pincode yet.",
    });
  }
  return c.json({
    pincode,
    serviceable: true,
    city: area.city,
    etaMinutes: area.etaMinutes,
    message: `Delivery in ${area.etaMinutes} minutes`,
  });
});

async function shopSettings(categories: Awaited<ReturnType<typeof categoryTree>>) {
  const [last] = await db.select().from(shopRevisions).orderBy(desc(shopRevisions.id)).limit(1);
  return { revision: last?.id ?? 0, shop: last ? shopSchema.parse(JSON.parse(last.configuration)) : defaultShop(categories) };
}

function shopSources(categories: Awaited<ReturnType<typeof categoryTree>>) {
  return [{id:"best",name:"Best sellers"}, {id:"offers",name:"Products marked as deals"},
    ...categories.flatMap(c => [c,...(c.children ?? [])]).map(c =>
      ({id:"category:" + c.id, name:c.name}))];
}

app.get("/admin/shop", async c => {
  await requireAdmin(c, "shop:read");
  const categories = await categoryTree();
  return c.json({...await shopSettings(categories), sources:shopSources(categories)});
});

app.put("/admin/shop", async c => {
  const admin = await requireAdmin(c, "shop:write");
  if (!admin) return c.json({error:"Sign in as an admin to publish."},403);
  const {revision,shop} = z.object({revision:z.number().int().nonnegative(),shop:shopSchema}).parse(await c.req.json());
  const sources = shopSources(await categoryTree());
  if (shop.sections.some(row => !sources.some(s => s.id === row.source)))
    return c.json({error:"A product group is unavailable. Choose another group."},400);
  const saved = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('omino.shop'))`);
    const [last] = await tx.select({id:shopRevisions.id}).from(shopRevisions).orderBy(desc(shopRevisions.id)).limit(1);
    if ((last?.id ?? 0) !== revision) return null;
    const [row] = await tx.insert(shopRevisions).values({
      changedBy:admin.email, configuration:JSON.stringify(shop),
    }).returning();
    return row.id;
  });
  if (!saved) return c.json({error:"Another admin changed the shop. Reload before publishing."},409);
  return c.json({revision:saved,shop,sources});
});

async function shopRows(shop:Shop, categories:Awaited<ReturnType<typeof categoryTree>>) {
  const groups = categories.flatMap(c => [c,...(c.children ?? [])]);
  const load = async (source:string) => {
    const category = groups.find(c => "category:" + c.id === source);
    if (category) return {categoryId:category.id, products:(await productsForCategory(category.id))?.products ?? []};
    return {products:source === "best" ? await bestsellers() : source === "offers" ? await deals() : []};
  };
  const cache = new Map<string,ReturnType<typeof load>>();
  const rows = await Promise.all(shop.sections.map(async (row,i) => {
    if (!row.enabled || (row.endsAt && Date.parse(row.endsAt) <= Date.now())) return null;
    if (!cache.has(row.source)) cache.set(row.source,load(row.source));
    const group = await cache.get(row.source)!;
    return group.products.length ? {id:"shop-"+i,title:row.title,endsAt:row.endsAt,...group} : null;
  }));
  return rows.filter(row => row !== null);
}

app.get("/home", async (c) => {
  const pincodeQuery = c.req.query("pincode");
  const tree = categoryTree();
  const [bannerRows, categories, settings, combos, areaRows] =
    await Promise.all([
      db.select(bannerFields).from(banners).orderBy(banners.sortOrder),
      tree,
      tree.then(shopSettings),
      comboCrates(),
      pincodeQuery
        ? db
            .select()
            .from(serviceAreas)
            .where(eq(serviceAreas.pincode, pincodeQuery))
            .limit(1)
        : Promise.resolve([]),
    ]);

  const area = areaRows[0];
  const { shop } = settings;
  return c.json({
    etaMinutes: area?.etaMinutes ?? 10,
    storeName: area?.storeName ?? "OMINO Koramangala Hub",
    banners: bannerRows.map((banner) => ({
      id: banner.id,
      title: banner.title,
      subtitle: banner.subtitle,
      tint: banner.tint,
      emoji: banner.emoji,
      imageUrl: banner.imageUrl,
    })),
    categories,
    combos: shop.showCombos ? combos : [],
    showBuyAgain: shop.showBuyAgain,
    filters: shop.filters,
    shelves: await shopRows(shop, categories),
  });
});

app.get("/categories", async (c) => {
  return c.json({ categories: await catalogCache.categories(categoryTree) });
});

app.get("/categories/:id/products", async (c) => {
  const payload = await productsForCategory(resourceId.parse(c.req.param("id")));
  if (!payload) return c.json({ error: "Category not found" }, 404);
  return c.json(payload);
});

app.get("/products/:id", async (c) => {
  const product = await getProduct(resourceId.parse(c.req.param("id")));
  if (!product) return c.json({ error: "Product not found" }, 404);
  return c.json({ product });
});

app.get("/catalog-images/:kind/:id", async (c) => {
  const kind = c.req.param("kind");
  if (kind !== "categories" && kind !== "banners") return c.notFound();
  const table = kind === "categories" ? categories : banners;
  const id = resourceId.parse(c.req.param("id"));
  const [row] = await db.select({ image: table.imageDataUrl }).from(table).where(eq(table.id, id));
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(row?.image ?? "");
  if (!match) return c.notFound();
  return new Response(new Uint8Array(Buffer.from(match[2], "base64")), { headers: {
    "Content-Type": match[1], "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=3600",
  } });
});

app.get("/products/:id/image", async (c) => {
  const [row] = await db
    .select({
      imageDataUrl: products.imageDataUrl,
      imageDriveFileId: products.imageDriveFileId,
    })
    .from(products)
    .where(eq(products.id, resourceId.parse(c.req.param("id"))))
    .limit(1);
  if (!row?.imageDriveFileId && !row?.imageDataUrl) return c.json({ error: "Image not found" }, 404);

  if (row.imageDriveFileId) {
    const image = await downloadDriveImage(row.imageDriveFileId);
    return new Response(image.bytes, {
      headers: {
        "Content-Type": image.contentType,
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(row.imageDataUrl ?? "");
  if (!match) return c.json({ error: "Invalid image" }, 404);
  return new Response(Buffer.from(match[2], "base64"), {
    headers: {
      "Content-Type": match[1],
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

app.get("/search", async (c) => {
  const query = (c.req.query("q") ?? "").trim();
  if (!query) return c.json({ query, products: [] });
  if (query.length > 160 || query.split(/\s+/).length > 16) {
    return c.json({ error: "Use up to 16 words and 160 characters." }, 400);
  }
  return c.json({ query, products: await searchProducts(query) });
});

app.get("/cart", async (c) => {
  return c.json({ cart: await readCart(c.get("cartId")) });
});

app.post("/cart", async (c) => {
  const body = cartItemInputSchema.parse(await c.req.json());
  const cart = await setCartItem(c.get("cartId"), body.productId, body.quantity);
  return c.json({ cart });
});

app.delete("/cart", async (c) => {
  return c.json({ cart: await clearCart(c.get("cartId")) });
});

app.get("/addresses", async (c) => {
  const user = requireUser(c.get("user"));
  const rows = await db.select().from(addresses).where(eq(addresses.userId, user.id));
  return c.json({ addresses: rows.map(toAddress) });
});

app.post("/addresses", async (c) => {
  const user = requireUser(c.get("user"));
  const body = addressInputSchema.parse(await c.req.json());
  const {area,radius} = await coverage(body.pincode,body.deliveryPoint);
  if (!area) return c.json({error:coverageError(radius,!!body.deliveryPoint)},400);
  const [address] = await db
    .insert(addresses)
    .values({ ...body, userId: user.id, city: area.city })
    .returning();
  return c.json({ address: toAddress(address) });
});

app.patch("/addresses/:id", async (c) => {
  const user = requireUser(c.get("user"));
  const body = addressInputSchema.parse(await c.req.json());
  const [existing] = await db
    .select()
    .from(addresses)
    .where(and(eq(addresses.id, resourceId.parse(c.req.param("id"))), eq(addresses.userId, user.id)))
    .limit(1);
  if (!existing) return c.json({ error: "Address not found" }, 404);
  const {area,radius} = await coverage(body.pincode,body.deliveryPoint);
  if (!area) return c.json({error:coverageError(radius,!!body.deliveryPoint)},400);
  const [address] = await db
    .update(addresses)
    .set({ ...body, deliveryPoint:body.deliveryPoint ?? null, city: area.city })
    .where(eq(addresses.id, existing.id))
    .returning();
  return c.json({ address: toAddress(address) });
});

app.delete("/addresses/:id", async (c) => {
  const user = requireUser(c.get("user"));
  const [existing] = await db
    .select()
    .from(addresses)
    .where(and(eq(addresses.id, resourceId.parse(c.req.param("id"))), eq(addresses.userId, user.id)))
    .limit(1);
  if (!existing) return c.json({ error: "Address not found" }, 404);

  const [usedByOrder] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.addressId, existing.id))
    .limit(1);
  if (usedByOrder) {
    return c.json(
      { error: "Cannot delete an address used by an existing order" },
      409,
    );
  }

  await db.delete(addresses).where(eq(addresses.id, existing.id));
  return c.json({ ok: true });
});

async function quoteOrderBill(itemTotalPaise: number, couponCode: string | null | undefined, tipPaise: number, hasOminoPass: boolean, pricing?: Parameters<typeof calculateBill>[4], executor: Pick<typeof db,"select"> = db, usage:{items:number;meters?:number} = {items:0}) {
  let bill = calculateBill(
    itemTotalPaise,
    couponCode,
    tipPaise,
    hasOminoPass,
    pricing, usage,
  );

  if (itemTotalPaise > 0 && couponCode && !bill.couponCode && !["FIRST20","OMINO50","FREEDEL"].includes(couponCode.trim().toUpperCase())) {
    const normalizedCode = couponCode.trim().toUpperCase();
    const [dynCoupon] = await executor
      .select()
      .from(coupons)
      .where(and(eq(coupons.code, normalizedCode), eq(coupons.isActive, true)))
      .limit(1);
    if (dynCoupon && itemTotalPaise >= dynCoupon.minOrderPaise) {
      const base = calculateBill(
        itemTotalPaise,
        undefined,
        tipPaise,
        hasOminoPass,
        pricing, usage,
      );
      let extraDiscount = 0;
      let deliveryFee = base.deliveryFeePaise;
      if (dynCoupon.discountType === "flat") {
        extraDiscount = Math.min(dynCoupon.discountValue, dynCoupon.maxDiscountPaise);
      } else if (dynCoupon.discountType === "percent") {
        extraDiscount = Math.min(
          Math.round((itemTotalPaise * dynCoupon.discountValue) / 100),
          dynCoupon.maxDiscountPaise,
        );
      } else if (dynCoupon.discountType === "free_delivery") {
        deliveryFee = 0;
      }
      extraDiscount = Math.min(itemTotalPaise,Math.max(0,extraDiscount));
      const grandTotalPaise = Math.max(
        0,
        base.itemTotalPaise +
          deliveryFee +
          base.handlingFeePaise +
          base.smallCartFeePaise +
          base.tipPaise -
          extraDiscount,
      );
      bill = {
        ...base,
        ...(dynCoupon.discountType === "free_delivery" ? {distanceChargePaise:0,needsDeliveryPoint:false} : {}),
        deliveryFeePaise: deliveryFee,
        discountPaise: extraDiscount,
        couponCode: dynCoupon.code,
        grandTotalPaise,
      };
    }
  }
  return bill;
}

app.post("/cart/quote", async (c) => {
  const input = z.object({
    addressId: resourceId.optional(),
    couponCode: z.string().max(64).nullable().optional(),
    tipPaise: z.number().int().min(0).max(100000).default(0),
  }).parse(await c.req.json());
  const cart = await readCart(c.get("cartId"));
  let code = input.couponCode;
  const customer = c.get("user");
  if (customer && code?.trim().toUpperCase() === "FIRST20") {
    const [prior] = await db.select({id:orders.id}).from(orders).where(eq(orders.userId,customer.id)).limit(1);
    if (prior) code = null;
  }
  let meters: number | undefined;
  if (customer && input.addressId && cart.bill.pricing?.perKmPaise) {
    const [destination] = await db.select({pin:addresses.pincode,point:addresses.deliveryPoint})
      .from(addresses).where(and(eq(addresses.id,input.addressId),eq(addresses.userId,customer.id))).limit(1);
    if (destination?.point) meters = (await coverage(destination.pin,destination.point)).meters;
  }
  const bill = await quoteOrderBill(cart.bill.itemTotalPaise, code, input.tipPaise, Boolean(customer?.hasOminoPass),
    cart.bill.pricing,db,{items:cart.itemCount,meters});
  return c.json({ bill: { ...bill, pricing: cart.bill.pricing } });
});

app.post("/orders", async (c) => {
  const user = requireUser(c.get("user"));
  const body = placeOrderSchema.parse(await c.req.json());
  if (body.paymentMethod !== "cod" || body.gatewayOrderId || body.gatewayPaymentId || body.gatewaySignature) {
    return c.json({ error: "Only Cash on Delivery is available right now." }, 400);
  }
  const cartId = c.get("cartId");
  const key = body.idempotencyKey;
  // Only accepted COD intent fields participate. Cart state changes after a
  // successful checkout, so it must not be part of the request fingerprint.
  const requestHash = hashValue(JSON.stringify([
    body.addressId.toLowerCase(),
    body.paymentMethod,
    body.couponCode?.toUpperCase() || null,
    body.tipPaise ?? 0,
    body.expectedTotalPaise ?? null,
    ...(body.recipient ? [body.recipient.name,body.recipient.phone] : []),
  ]));
  const checkout = await db.transaction(async (tx) => {
    if (key) {
      // Same owner and key must serialize even if their cart changed. Use a
      // two-integer advisory-lock namespace, distinct from the cart lock.
      const scope = "checkout-request:" + user.id + ":" + key;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(1420806, hashtext(${scope}))`);
      const [previous] = await tx.select().from(checkoutRequests)
        .where(and(eq(checkoutRequests.userId, user.id), eq(checkoutRequests.key, key))).limit(1);
      if (previous) {
        if (previous.requestHash !== requestHash) {
          throw Object.assign(new Error("This checkout key was already used for a different request."), { status: 409 });
        }
        return { kind: "replay" as const, order: previous.response };
      }
    }

    const [address] = await tx
      .select()
      .from(addresses)
      .where(and(eq(addresses.id, body.addressId), eq(addresses.userId, user.id)))
      .limit(1);
    if (!address) throw Object.assign(new Error("Address not found"), { status: 404 });

    const {area,radius,meters} = await coverage(address.pincode,address.deliveryPoint,tx);
    if (!area) throw Object.assign(new Error(coverageError(radius,!!address.deliveryPoint)), { status: 400 });

    const cart = await readCart(cartId, tx);
    if (!cart.items.length) throw Object.assign(new Error("Cart is empty"), { status: 400 });

    const bill = await quoteOrderBill(cart.bill.itemTotalPaise, body.couponCode, body.tipPaise ?? 0, user.hasOminoPass, cart.bill.pricing, tx, {items:cart.itemCount,meters});
    if (bill.needsDeliveryPoint) throw Object.assign(new Error("Confirm your delivery location for a distance quote."),{status:409});
    if ((bill.distanceChargePaise || bill.itemChargePaise) && body.expectedTotalPaise === undefined)
      throw Object.assign(new Error("Review the current total before ordering."),{status:409});
    if (body.couponCode && !bill.couponCode) {
      throw Object.assign(new Error("Coupon unavailable or minimum not met. Remove it and try again."), { status: 409 });
    }
    if (body.expectedTotalPaise !== undefined && body.expectedTotalPaise !== bill.grandTotalPaise) {
      throw Object.assign(new Error("Your total changed. Review the updated bill before placing your order."), { status: 409 });
    }

    // Serialize checkout submissions for one cart across API instances.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${cartId}))`);
    const lockedCart = await readCart(cartId, tx);
    if (!lockedCart.items.length) {
      throw Object.assign(new Error("This cart has already been checked out"), { status: 409 });
    }
    const cartChanged =
      JSON.stringify(lockedCart.bill.pricing) !== JSON.stringify(cart.bill.pricing) ||
      lockedCart.items.length !== cart.items.length ||
      lockedCart.items.some((item) => {
        const previous = cart.items.find((entry) => entry.product.id === item.product.id);
        return !previous || previous.quantity !== item.quantity ||
          previous.product.pricePaise !== item.product.pricePaise;
      });
    if (cartChanged) {
      throw Object.assign(new Error("Cart changed during checkout; please retry"), { status: 409 });
    }


    // All checkouts for this customer serialize eligibility, even with different carts.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"first-order:" + user.id}))`);
    if (bill.couponCode === "FIRST20") {
      const [previous] = await tx.select({id:orders.id}).from(orders).where(eq(orders.userId,user.id)).limit(1);
      if (previous) throw Object.assign(new Error("FIRST20 is for your first order only."),{status:409});
    }
    if (bill.couponCode && !["FIRST20","OMINO50","FREEDEL"].includes(bill.couponCode)) {
      const [active] = await tx.select().from(coupons)
        .where(and(eq(coupons.code,bill.couponCode),eq(coupons.isActive,true))).for("share");
      if (!active || lockedCart.bill.itemTotalPaise < active.minOrderPaise)
        throw Object.assign(new Error("Coupon changed. Refresh checkout."),{status:409});
      const verified = await quoteOrderBill(lockedCart.bill.itemTotalPaise,body.couponCode,body.tipPaise??0,user.hasOminoPass,lockedCart.bill.pricing,tx,{items:lockedCart.itemCount,meters});
      if (verified.grandTotalPaise !== bill.grandTotalPaise || verified.couponCode !== bill.couponCode)
        throw Object.assign(new Error("Coupon changed. Refresh checkout."),{status:409});
    }

    const [order] = await tx
      .insert(orders)
      .values({
        recipientName:body.recipient?.name, recipientPhone:body.recipient?.phone, destination:address,
        userId: user.id,
        addressId: address.id,
        paymentMethod: body.paymentMethod,
        paymentGatewayOrderId: body.gatewayOrderId ?? null,
        paymentGatewayPaymentId: body.gatewayPaymentId ?? null,
        itemTotalPaise: bill.itemTotalPaise,
        deliveryFeePaise: bill.deliveryFeePaise,
        handlingFeePaise: bill.handlingFeePaise,
        smallCartFeePaise: bill.smallCartFeePaise,
        grandTotalPaise: bill.grandTotalPaise,
        etaMinutes: area.etaMinutes,
      })
      .returning();

    const merchantRows = await tx.select({
      productId: products.id,
      merchantId: products.merchantId,
    })
      .from(products)
      .where(inArray(products.id, lockedCart.items.map((item) => item.product.id)));
    const merchantIdByProduct = new Map(merchantRows.map((row) => [row.productId, row.merchantId]));
    for (const item of lockedCart.items) {
      await tx.insert(orderItems).values({
        orderId: order.id,
        productId: item.product.id,
        merchantId: merchantIdByProduct.get(item.product.id) ?? null,
        name: item.product.name,
        unit: item.product.unit,
        emoji: item.product.emoji,
        quantity: item.quantity,
        pricePaise: item.product.pricePaise,
      });
    }

    const merchantIds = [...new Set(merchantRows.map((row) => row.merchantId))];
    if (merchantIds.length) {
      const available=await tx.select({id:merchants.id}).from(merchants).where(and(inArray(merchants.id,merchantIds),eq(merchants.isActive,true),eq(merchants.paused,false))).for("share");
      if(available.length!==merchantIds.length) throw Object.assign(new Error("A store in this cart is unavailable."),{status:409});
      await tx.insert(merchantOrderFulfillments).values(
        merchantIds.map((merchantId) => ({ orderId: order.id, merchantId })),
      );
    }

    await tx.delete(cartItems).where(eq(cartItems.cartId, cartId));
    const response = await serializeOrder(order.id, order, tx);
    if (!response) throw new Error("Checkout confirmation unavailable");
    if (key) {
      await tx.insert(checkoutRequests).values({
        userId: user.id, orderId: order.id, key, requestHash, response,
      });
    }
    return { kind: "created" as const, order: response, etaMinutes: area.etaMinutes };
  });

  if (checkout.kind === "replay") return c.json({ order: checkout.order });
  const orderId = checkout.order.id;
  await notifyAfterCommit(async () => {
    await pushNotificationSafely({
      userId: user.id,
      title: "Order confirmed",
      body: `Order #${orderId.slice(0, 8)} is confirmed and arriving in ${checkout.etaMinutes} mins.`,
      type: "order",
      orderId,
    });
    const merchantRecipients = await db.select({ merchantId: merchantOrderFulfillments.merchantId })
      .from(merchantOrderFulfillments)
      .where(eq(merchantOrderFulfillments.orderId, orderId));
    await Promise.allSettled(merchantRecipients.map(({ merchantId }) =>
      sendPushToActor("merchant", merchantId, { title: "New OMINO order", body: "A new customer order is waiting in your store.", url: "/", tag: "omino-new-order" })
    ));
    await Promise.allSettled(merchantRecipients.map(({ merchantId }) =>
      sendFcmToActor("merchant", merchantId, "New OMINO order", "A new customer order is waiting in your store.", { type: "order", orderId, url: "/" })
    ));
    await sendFcmToAllAdmins("New customer order", `A new OMINO order #${orderId.slice(0, 8)} has been placed.`, { type: "order", orderId })
      .catch(() => console.warn("[fcm] admin order alert failed"));
  });

  return c.json({ order: checkout.order });
});

function optionalOrderPage(limitValue: string | undefined, offsetValue: string | undefined) {
  // Clients without pagination parameters keep their existing list and shape.
  if (limitValue === undefined && offsetValue === undefined) return undefined;
  const limit = Number(limitValue ?? 25);
  const offset = Number(offsetValue ?? 0);
  return {
    limit: Number.isFinite(limit) ? Math.min(100, Math.max(1, Math.floor(limit))) : 25,
    offset: Number.isFinite(offset) ? Math.min(2_147_483_647, Math.max(0, Math.floor(offset))) : 0,
  };
}

async function listScopedOrders(scope: ReturnType<typeof eq>, page?: ReturnType<typeof optionalOrderPage>) {
  const query = db.select().from(orders).where(scope).orderBy(desc(orders.createdAt), desc(orders.id));
  const rows = page ? await query.limit(page.limit + 1).offset(page.offset) : await query;
  return {
    rows: page ? rows.slice(0, page.limit) : rows,
    metadata: page ? { ...page, hasMore: rows.length > page.limit } : {},
  };
}

app.get("/orders", async (c) => {
  const user = requireUser(c.get("user"));
  const { rows, metadata } = await listScopedOrders(
    eq(orders.userId, user.id),
    optionalOrderPage(c.req.query("limit"), c.req.query("offset")),
  );
  c.header("Cache-Control","private, no-store");
  const codes = new Map(rows.map(row=>[row.id,row.deliveryOtp]));
  return c.json({ orders: (await serializeOrderBatch(rows)).map(o=>({...o,deliveryOtp:o.status==="out_for_delivery"?codes.get(o.id):undefined})), ...metadata });
});

app.get("/orders/:id", async (c) => {
  const user = requireUser(c.get("user"));
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, resourceId.parse(c.req.param("id"))), eq(orders.userId, user.id)))
    .limit(1);
  if (!row) return c.json({ error: "Order not found" }, 404);
  c.header("Cache-Control","private, no-store");
  return c.json({ order: {...await serializeOrder(row.id,row),deliveryOtp:row.statusOverride==="out_for_delivery"?row.deliveryOtp:undefined} });
});

// A nearby meeting point is temporary. Never change the paid destination or distance quote.
app.post("/orders/:id/meeting-point",async c=>{
  const user=requireUser(c.get("user"));
  const id=resourceId.parse(c.req.param("id"));
  const {point}=z.object({point:deliveryPointSchema.nullable()}).parse(await c.req.json());
  const scope=and(eq(orders.id,id),eq(orders.userId,user.id),eq(orders.statusOverride,"out_for_delivery"),isNull(orders.cancelledAt));
  const [row]=await db.select({destination:orders.destination}).from(orders).where(scope);
  const pin=row?.destination?.deliveryPoint;
  if(!pin)return c.json({error:"A GPS delivery address is required."},409);
  if(point && Math.hypot(point.lat-pin.lat,(point.lng-pin.lng)*Math.cos(pin.lat*Math.PI/180))*111320>250)
    return c.json({error:"Share only within 250 m of your delivery pin."},400);
  await db.update(orders).set({meetingPoint:point?{...point,at:Date.now()}:null}).where(scope);
  return c.json({ok:true});
});

app.post("/orders/:id/rider-review", async c=>{
  const user=requireUser(c.get("user"));
  const id=resourceId.parse(c.req.param("id"));
  const body=z.object({stars:z.number().int().min(1).max(5),review:z.string().trim().max(400)}).parse(await c.req.json());
  const saved=await db.transaction(async tx=>{
    const [result]=await tx.update(orders).set({riderStars:body.stars,riderReview:body.review})
      .where(and(eq(orders.id,id),eq(orders.userId,user.id),eq(orders.statusOverride,"delivered"),isNotNull(orders.assignedRiderId),isNull(orders.riderStars)))
      .returning({id:orders.assignedRiderId});
    if(!result?.id)return false;
    await tx.select({id:riders.id}).from(riders).where(eq(riders.id,result.id)).for("update");
    const [avg]=await tx.select({value:sql<string>`round(avg(${orders.riderStars}),1)::text`}).from(orders).where(eq(orders.assignedRiderId,result.id));
    await tx.update(riders).set({rating:avg!.value+"★"}).where(eq(riders.id,result.id));
    return true;
  });
  return saved?c.json({ok:true}):c.json({error:"Only one review per completed delivery is allowed."},409);
});

app.post("/orders/:id/cancel", async (c) => {
  const user = requireUser(c.get("user"));
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, resourceId.parse(c.req.param("id"))), eq(orders.userId, user.id)))
    .limit(1);
  if (!row) return c.json({ error: "Order not found" }, 404);

  const currentStatus = statusFromAge(
    row.createdAt,
    new Date(),
    row.cancelledAt,
    row.statusOverride,
  );
  if (currentStatus === "cancelled") {
    return c.json({ error: "Order is already cancelled" }, 409);
  }
  if (currentStatus !== "placed") {
    return c.json(
      { error: "Orders can only be cancelled before packing starts" },
      409,
    );
  }

  // Razorpay orders must have a provider-confirmed captured payment before
  // cancellation can issue the OMINO Wallet credit. This is not a Razorpay refund.
  let verifiedPaymentIntentId: string | null = null;
  if (row.paymentMethod === "razorpay") {
    const [intent] = await db
      .select()
      .from(paymentIntents)
      .where(and(eq(paymentIntents.orderId, row.id), eq(paymentIntents.status, "paid")))
      .limit(1);
    if (!intent?.gatewayPaymentId) {
      return c.json({ error: "Captured payment record not found; refund was not issued" }, 409);
    }
    const payment = await fetchRazorpayPayment(intent.gatewayPaymentId);
    if (
      payment.id !== intent.gatewayPaymentId ||
      payment.order_id !== intent.gatewayOrderId ||
      payment.amount !== intent.amountPaise ||
      payment.currency !== intent.currency ||
      payment.status !== "captured" ||
      payment.captured !== true ||
      intent.amountPaise !== row.grandTotalPaise
    ) {
      return c.json({ error: "Razorpay does not confirm a captured payment; refund was not issued" }, 409);
    }
    verifiedPaymentIntentId = intent.id;
  }

  const updatedUser = await db.transaction(async (tx) => {
    const statusCondition = row.statusOverride === null
      ? isNull(orders.statusOverride)
      : eq(orders.statusOverride, row.statusOverride);
    const cancelled = await tx
      .update(orders)
      .set({ cancelledAt: new Date() })
      .where(and(
        eq(orders.id, row.id),
        isNull(orders.cancelledAt),
        statusCondition,
      ))
      .returning({ id: orders.id });

    if (!cancelled.length) {
      throw Object.assign(new Error("Order is already cancelled"), {
        status: 409,
      });
    }

    if (verifiedPaymentIntentId) {
      const walletCredit = await tx
        .update(paymentIntents)
        .set({ status: "wallet_credited", walletCreditedAt: new Date() })
        .where(and(
          eq(paymentIntents.id, verifiedPaymentIntentId),
          eq(paymentIntents.status, "paid"),
        ))
        .returning({ id: paymentIntents.id });
      if (!walletCredit.length) {
        throw Object.assign(new Error("Payment return was already processed or is no longer eligible"), {
          status: 409,
        });
      }
    }

    if (row.paymentMethod !== "cod") {
      const [u] = await tx
        .update(users)
        .set({
          walletBalancePaise: sql`${users.walletBalancePaise} + ${row.grandTotalPaise}`,
        })
        .where(eq(users.id, user.id))
        .returning();
      return {
        id: u.id,
        phone: u.phone,
        name: u.name,
        walletBalancePaise: u.walletBalancePaise,
        hasOminoPass: u.hasOminoPass,
      };
    }
    return user;
  });

  return c.json({ order: await serializeOrder(row.id), user: updatedUser });
});

app.get("/notifications", async (c) => {
  const user = c.get("user");
  const rows = user
    ? await db.select().from(notifications)
        .where(or(eq(notifications.userId, user.id), isNull(notifications.userId)))
        .orderBy(desc(notifications.createdAt)).limit(30)
    : await db.select().from(notifications)
        .where(isNull(notifications.userId))
        .orderBy(desc(notifications.createdAt)).limit(15);

  const globalIds = rows.filter((row) => row.userId === null).map((row) => row.id);
  const readGlobalIds = user && globalIds.length
    ? new Set((await db.select({ notificationId: notificationReads.notificationId })
        .from(notificationReads)
        .where(and(eq(notificationReads.userId, user.id), inArray(notificationReads.notificationId, globalIds))))
        .map((row) => row.notificationId))
    : new Set<string>();

  const items = rows.map((row) => ({
    id: row.id, title: row.title, body: row.body, type: row.type,
    orderId: row.orderId,
    isRead: row.userId === null ? readGlobalIds.has(row.id) : row.isRead,
    createdAt: row.createdAt.toISOString(),
  }));
  return c.json({ notifications: items, unreadCount: items.filter((item) => !item.isRead).length });
});

app.post("/notifications/:id/read", async (c) => {
  const user = requireUser(c.get("user"));
  const notificationId = resourceId.parse(c.req.param("id"));
  const [row] = await db.select({ id: notifications.id, userId: notifications.userId })
    .from(notifications)
    .where(and(eq(notifications.id, notificationId), or(eq(notifications.userId, user.id), isNull(notifications.userId))))
    .limit(1);
  if (!row) return c.json({ error: "Notification not found" }, 404);
  if (row.userId === null) {
    await db.insert(notificationReads).values({ userId: user.id, notificationId: row.id }).onConflictDoNothing();
  } else {
    await db.update(notifications).set({ isRead: true })
      .where(and(eq(notifications.id, row.id), eq(notifications.userId, user.id)));
  }
  return c.json({ ok: true });
});

app.post("/notifications/read-all", async (c) => {
  const user = requireUser(c.get("user"));
  await db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, user.id));
  const globalRows = await db.select({ id: notifications.id }).from(notifications).where(isNull(notifications.userId));
  if (globalRows.length) {
    await db.insert(notificationReads).values(globalRows.map((row) => ({ userId: user.id, notificationId: row.id }))).onConflictDoNothing();
  }
  return c.json({ ok: true });
});

app.get("/orders/:id/stream", async (c) => {
  const user = requireUser(c.get("user"));
  const orderId = resourceId.parse(c.req.param("id"));
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);
  if (!row) return c.json({ error: "Order not found" }, 404);

  return streamSSE(c, async (stream) => {
    for (let i = 0; i < 60; i++) {
      const [current]=await db.select().from(orders).where(and(eq(orders.id,orderId),eq(orders.userId,user.id)));
      if(!current)break;
      const serialized = await serializeOrder(orderId,current);
      if (!serialized) break;
      if(serialized.status==="out_for_delivery")serialized.deliveryOtp=current.deliveryOtp??undefined;
      await stream.writeSSE({
        event: "order",
        data: JSON.stringify(serialized),
      });
      if (
        serialized.status === "delivered" ||
        serialized.status === "cancelled"
      ) {
        break;
      }
      await stream.sleep(2000);
    }
  });
});

// ---------------------------------------------------------------------------
// Admin Panel API
// ---------------------------------------------------------------------------

async function requireAdmin(
  c: { req: { header: (name: string) => string | undefined } },
  permission: AdminPermission,
) {
  const auth = c.req.header("authorization");
  if (auth?.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (token) {
      const [sess] = await db
        .select({
          adminId: adminAccounts.id,
          email: adminAccounts.email,
          name: adminAccounts.name,
          role: adminAccounts.role,
          isActive: adminAccounts.isActive,
          expiresAt: adminSessions.expiresAt,
        })
        .from(adminSessions)
        .innerJoin(adminAccounts, eq(adminSessions.adminId, adminAccounts.id))
        .where(and(eq(adminSessions.tokenHash, hashValue(token)), gte(adminSessions.createdAt, new Date(Date.now() - 8 * 3600000))))
        .limit(1);

      if (sess && sess.isActive && sess.expiresAt.getTime() > Date.now()) {
        if (!hasAdminPermission(sess.role, permission)) {
          throw Object.assign(new Error("Admin permission required"), { status: 403 });
        }
        return {
          id: sess.adminId,
          email: sess.email,
          name: sess.name,
          role: sess.role,
        };
      }
    }
  }

  if (process.env.NODE_ENV !== "test") {
    throw Object.assign(new Error("Admin session required"), { status: 401 });
  }
  const expected = process.env.ADMIN_KEY ?? "omino-admin-2026";
  const provided = c.req.header("x-admin-key");
  if (!safeKeyMatch(provided, expected)) {
    throw Object.assign(new Error("Unauthorized admin access"), { status: 401 });
  }
  return null;
}

app.post("/admin/auth/login", async (c) => {
  const body = adminLoginSchema.parse(await c.req.json());
  const email = body.email.trim().toLowerCase();
  const [account] = await db
    .select()
    .from(adminAccounts)
    .where(eq(adminAccounts.email, email))
    .limit(1);

  if (!account || !account.isActive || !hasAdminPermission(account.role, "session") || !(await verifyPassword(body.password, account.passwordHash))) {
    return c.json({ error: "Invalid email or password" }, 401);
  }

  const token = randomToken();
  await db.insert(adminSessions).values({
    adminId: account.id,
    tokenHash: hashValue(token),
    expiresAt: new Date(Date.now() + 8 * 60 * 60_000),
  });

  return c.json({
    token,
    admin: {
      id: account.id,
      email: account.email,
      name: account.name,
      role: account.role,
    },
  });
});

app.post("/admin/auth/logout-all", async c => {
  const account=await requireAdmin(c, "session");
  if (!account) return c.json({error:"Admin session required"},401);
  await db.transaction(async tx=>{
    await tx.delete(adminSessions).where(eq(adminSessions.adminId,account.id));
    await tx.delete(fcmDevices).where(and(eq(fcmDevices.actorType,"admin"),eq(fcmDevices.actorId,account.id)));
  });
  return c.json({ok:true});
});

app.post("/admin/auth/logout", async (c) => {
  const auth = c.req.header("authorization");
  if (auth?.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (token) {
      await db.delete(adminSessions).where(eq(adminSessions.tokenHash, hashValue(token)));
    }
  }
  return c.json({ ok: true });
});

app.get("/admin/auth/me", async (c) => {
  const admin = await requireAdmin(c, "session");
  return c.json({ admin });
});

app.get("/admin/orders", async (c) => {
  await requireAdmin(c, "orders:read");
  const requestedLimit = Number(c.req.query("limit") ?? 25);
  const requestedOffset = Number(c.req.query("offset") ?? 0);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(100, Math.max(1, Math.floor(requestedLimit)))
    : 25;
  const offset = Number.isFinite(requestedOffset)
    ? Math.min(2_147_483_647, Math.max(0, Math.floor(requestedOffset)))
    : 0;
  const [orderRows, countRows] = await Promise.all([
    db.select().from(orders)
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(limit)
      .offset(offset),
    db.select({ total: sql<number>`count(*)::int` }).from(orders),
  ]);
  const serializedOrders = (await serializeOrderBatch(orderRows))
    .map((order): AdminOrder => ({
      ...order,
      customerPhone: "Private",
      customerName: null,
    }));
  return c.json({
    orders: serializedOrders,
    total: countRows[0]?.total ?? 0,
    limit,
    offset,
  });
});

app.post("/partner-applications", async (c) => {
  const input = partnerApplicationSchema.parse(await c.req.json());
  const table = input.role === "merchant" ? merchants : riders;
  const [account] = await db.select({ id: table.id }).from(table)
    .where(eq(table.email, input.email)).limit(1);
  const conflict = { error: "An account or application already exists. Sign in after approval or contact OMINO." };
  if (account) return c.json(conflict, 409);
  const { password, ...profile } = input;
  const [created] = await db.insert(partnerApplications)
    .values({ ...profile, passwordHash: await hashPassword(password) })
    .onConflictDoNothing().returning({ id: partnerApplications.id });
  if (!created) return c.json(conflict, 409);
  return c.json({ status: "pending" }, 202);
});

app.post("/admin/partner-applications/:id/review", async (c) => {
  await requireAdmin(c, "partners:write");
  const id = resourceId.parse(c.req.param("id"));
  const { decision } = z.object({ decision: z.enum(["approve", "reject"]) }).strict().parse(await c.req.json());
  await db.transaction(async tx => {
    // Claim exactly once. A failed account insert rolls back the deletion.
    const [row] = await tx.delete(partnerApplications).where(eq(partnerApplications.id, id)).returning();
    if (!row) throw Object.assign(new Error("Application already reviewed or missing"), { status: 409 });
    if (decision === "reject") return;
    const { name, phone, email, passwordHash } = row;
    const profile = { name, phone, email, passwordHash, isActive: true };
    const [created] = row.role === "merchant"
      ? await tx.insert(merchants).values({ ...profile, address: row.address! })
          .onConflictDoNothing().returning({ id: merchants.id })
      : await tx.insert(riders).values({ ...profile, vehicle: row.vehicle!, pincode: row.pincode!, isOnline: false })
          .onConflictDoNothing().returning({ id: riders.id });
    if (!created) throw Object.assign(new Error("Account already exists. Review the duplicate application."), { status: 409 });
  });
  return c.json({ status: decision === "approve" ? "approved" : "rejected" });
});

app.get("/admin/overview", async (c) => {
  const admin = await requireAdmin(c, "overview");
  const can = (permission: AdminPermission) => !admin || hasAdminPermission(admin.role, permission);
  const [allProducts, orderRows, orderStatsRows, cats, bannerRows, areaRows, couponRows, claimRows, riderRows] =
    await Promise.all([
      can("catalog:read") ? listProducts() : [],
      can("orders:read") ? db.select().from(orders)
        .orderBy(desc(orders.createdAt), desc(orders.id))
        .limit(25) : [],
      can("orders:read") || can("revenue:read") ? db.select({
        totalOrders: sql<number>`count(*)::int`,
        activeOrders: sql<number>`count(*) filter (where ${orders.cancelledAt} is null and coalesce(${orders.statusOverride}, 'placed') not in ('delivered', 'cancelled'))::int`,
        revenuePaise: sql<number>`coalesce(sum(${orders.grandTotalPaise}) filter (where ${orders.cancelledAt} is null and coalesce(${orders.statusOverride}, 'placed') <> 'cancelled'), 0)::double precision`,
      }).from(orders) : [],
      can("catalog:read") ? categoryTree() : [],
      can("catalog:read") ? db.select(bannerFields).from(banners).orderBy(banners.sortOrder) : [],
      can("areas:write") ? db.select().from(serviceAreas).orderBy(serviceAreas.pincode) : [],
      can("coupons:read") ? db.select().from(coupons).orderBy(desc(coupons.createdAt)) : [],
      can("claims:read") ? db.select().from(supportClaims).orderBy(desc(supportClaims.createdAt)) : [],
      can("riders:read") ? db.select({
        id: riders.id,
        name: riders.name,
        phone: riders.phone,
        vehicle: riders.vehicle,
        pincode: riders.pincode,
        rating: riders.rating,
        paused:riders.paused, isActive: riders.isActive,
        isOnline: riders.isOnline,
        createdAt: riders.createdAt,
      }).from(riders).where(eq(riders.archived,false)).orderBy(desc(riders.createdAt)) : [],
    ]);

  // Serialize independent orders concurrently and reuse the rows already
  // fetched above. This avoids both a sequential N+1 waterfall and a
  // redundant order lookup for every row.
  const serializedOrders = (
    await Promise.all(orderRows.map((row) => serializeOrder(row.id, row)))
  )
    .filter((order): order is Order => order !== null)
    .map((order): AdminOrder => ({
      ...order,
      customerPhone: "Private",
      customerName: null,
    }));

  const orderStats = orderStatsRows[0];
  const revenuePaise = Number(orderStats?.revenuePaise ?? 0);
  const activeOrders = orderStats?.activeOrders ?? 0;

  return c.json({
    applications: can("partners:read") ? await db.select({
      id: partnerApplications.id, role: partnerApplications.role, name: partnerApplications.name,
      phone: partnerApplications.phone, email: partnerApplications.email, createdAt: partnerApplications.createdAt,
      details: sql<string>`coalesce(${partnerApplications.address}, concat_ws(' · ', ${partnerApplications.vehicle}, ${partnerApplications.pincode}))`,
    }).from(partnerApplications).orderBy(asc(partnerApplications.createdAt)).limit(100) : [],
    stats: {
      revenuePaise: can("revenue:read") ? revenuePaise : 0,
      totalOrders: can("orders:read") ? orderStats?.totalOrders ?? 0 : 0,
      activeOrders: can("orders:read") ? activeOrders : 0,
      totalProducts: allProducts.length,
      serviceAreasCount: areaRows.length,
    },
    products: allProducts,
    merchants: can("partners:read") ? (await db.select({
      id: merchants.id, name: merchants.name, phone: merchants.phone,
      email: merchants.email, address: merchants.address, paused:merchants.paused, isActive: merchants.isActive,
      createdAt: merchants.createdAt,
    }).from(merchants).where(eq(merchants.archived,false)).orderBy(merchants.name)).map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })) : [],
    orders: serializedOrders,
    categories: cats,
    banners: bannerRows,
    serviceAreas: areaRows,
    coupons: couponRows,
    riders: riderRows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      vehicle: r.vehicle,
      pincode: r.pincode,
      rating: r.rating,
      paused:r.paused, isActive: r.isActive,
      isOnline: r.isOnline,
      createdAt: r.createdAt.toISOString(),
    })),
    claims: claimRows.map((cl) => ({
      id: cl.id,
      orderId: cl.orderId,
      userId: cl.userId,
      reason: cl.reason,
      amountPaise: cl.amountPaise,
      status: cl.status as "open" | "approved" | "rejected",
      createdAt: cl.createdAt.toISOString(),
    })),
  });
});

app.post("/admin/notifications", async (c) => {
  await requireAdmin(c, "notifications:write");
  const body = adminBroadcastSchema.parse(await c.req.json());
  await pushNotificationSafely({
    userId: body.userId ?? null,
    title: body.title,
    body: body.body,
    type: "promo",
  });
  return c.json({ ok: true });
});

app.post("/admin/categories", async (c) => {
  await requireAdmin(c, "catalog:write");
  const body = adminCategoryInputSchema.parse(await c.req.json());
  const slug = `${body.name}-${Date.now().toString(36)}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  const [created] = await db
    .insert(categories)
    .values({
      slug,
      name: body.name,
      imageDataUrl: body.imageDataUrl,
      emoji: "",
      tint: body.tint,
      parentId: body.parentId ?? null,
      sortOrder: 0,
    })
    .returning(categoryFields);
  await catalogCache.invalidateCategories();
  return c.json({ category: created });
});

app.patch("/admin/categories/:id", async (c) => {
  await requireAdmin(c, "catalog:write");
  const body = adminCategoryImageSchema.parse(await c.req.json());
  const [category] = await db.update(categories).set(body)
    .where(eq(categories.id, resourceId.parse(c.req.param("id")))).returning(categoryFields);
  if (!category) return c.json({ error: "Category not found" }, 404);
  await catalogCache.invalidateCategories();
  return c.json({ category });
});

app.get("/admin/merchants", async (c) => {
  await requireAdmin(c, "partners:read");
  const rows = await db.select({
    id: merchants.id, name: merchants.name, phone: merchants.phone,
    email: merchants.email, address: merchants.address, paused:merchants.paused, isActive: merchants.isActive,
    createdAt: merchants.createdAt,
  }).from(merchants).where(eq(merchants.archived,false)).orderBy(desc(merchants.createdAt));
  return c.json({ merchants: rows.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })) });
});

app.post("/admin/merchants", async (c) => {
  await requireAdmin(c, "partners:write");
  const body = adminMerchantInputSchema.parse(await c.req.json());
  const [existingEmail] = await db.select({ id: merchants.id }).from(merchants)
    .where(eq(merchants.email, body.email)).limit(1);
  if (existingEmail) return c.json({ error: "A merchant already uses this email" }, 409);
  const { password, ...merchantData } = body;
  const [created] = await db.insert(merchants).values({
    ...merchantData,
    passwordHash: await hashPassword(password),
  }).returning({
    id: merchants.id, name: merchants.name, phone: merchants.phone,
    email: merchants.email, address: merchants.address, paused:merchants.paused, isActive: merchants.isActive,
    createdAt: merchants.createdAt,
  });
  return c.json({ merchant: { ...created, createdAt: created.createdAt.toISOString() } }, 201);
});

app.patch("/admin/merchants/:id/credentials", async (c) => {
  await requireAdmin(c, "partners:write");
  const merchantId = resourceId.parse(c.req.param("id"));
  const body = adminMerchantCredentialsSchema.parse(await c.req.json());
  const [merchant] = await db.select({ id: merchants.id })
    .from(merchants).where(eq(merchants.id, merchantId)).limit(1);
  if (!merchant) return c.json({ error: "Merchant not found" }, 404);
  const [existingEmail] = await db.select({ id: merchants.id }).from(merchants)
    .where(and(eq(merchants.email, body.email), sql`${merchants.id} <> ${merchantId}`)).limit(1);
  if (existingEmail) return c.json({ error: "A merchant already uses this email" }, 409);
  const [updated] = await db.update(merchants)
    .set({ email: body.email, passwordHash: await hashPassword(body.password) })
    .where(eq(merchants.id, merchantId))
    .returning({
      id: merchants.id, name: merchants.name, phone: merchants.phone,
      email: merchants.email, address: merchants.address, paused:merchants.paused, isActive: merchants.isActive,
      createdAt: merchants.createdAt,
    });
  await db.delete(merchantSessions).where(eq(merchantSessions.merchantId, merchantId));
  return c.json({ merchant: { ...updated, createdAt: updated.createdAt.toISOString() } });
});

app.post("/admin/products", async (c) => {
  await requireAdmin(c, "catalog:write");
  const body = adminProductInputSchema.parse(await c.req.json());
  if (body.pricePaise > body.mrpPaise) {
    return c.json({ error: "Price cannot exceed MRP" }, 400);
  }
  const merchantConditions = body.merchantId
    ? and(eq(merchants.id, body.merchantId), eq(merchants.isActive, true))
    : eq(merchants.isActive, true);
  const [merchant] = await db.select({ id: merchants.id }).from(merchants)
    .where(merchantConditions).orderBy(merchants.createdAt).limit(1);
  if (!merchant) return c.json({ error: "Active merchant not found" }, 404);
  const slug = `${body.brand}-${body.name}-${body.unit}-${Date.now().toString(36)}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

  const photo = await persistProductPhoto(body.imageDataUrl, slug);
  if (!photo.ok) return c.json({ error: photo.message }, photo.status);
  const created = await db.transaction(async (tx) => {
    const [product] = await tx
      .insert(products)
      .values({
        slug,
        name: body.name,
        brand: body.brand,
        unit: body.unit,
        description:
          body.description ||
          `${body.brand} ${body.name}, packed for a ${body.unit} kitchen run.`,
        emoji: body.emoji,
        tint: body.tint,
        ...photo.fields,
        pricePaise: body.pricePaise,
        mrpPaise: body.mrpPaise,
        categoryId: body.categoryId,
        merchantId: merchant.id,
        isBestseller: body.isBestseller,
        isDeal: body.isDeal,
      })
      .returning();
    return product;
  });

  return c.json({ product: await getProduct(created.id) });
});

app.post("/admin/products/bulk", async (c) => {
  await requireAdmin(c, "catalog:write");
  const body = adminBulkProductsSchema.parse(await c.req.json());
  if (body.items.some(item => item.pricePaise > item.mrpPaise)) {
    return c.json({ error: "Price cannot exceed MRP" }, 400);
  }
  const tree = await categoryTree();
  const subcats = tree.flatMap((parent) =>
    parent.children && parent.children.length > 0 ? parent.children : [parent],
  );
  const fallbackCategoryId = subcats[0]?.id;
  if (!fallbackCategoryId) {
    return c.json({ error: "No categories found to attach products" }, 400);
  }
  const [defaultMerchant] = await db.select({ id: merchants.id }).from(merchants)
    .where(eq(merchants.isActive, true)).orderBy(merchants.createdAt).limit(1);
  if (!defaultMerchant) return c.json({ error: "Add an active merchant before importing products" }, 400);

  let createdCount = 0;
  await db.transaction(async (tx) => {
    for (const [idx, item] of body.items.entries()) {
      const hint = item.categoryHint?.toLowerCase() ?? "";
      const matchedCat = hint
        ? subcats.find(
            (cat) =>
              cat.slug.toLowerCase() === hint ||
              cat.name.toLowerCase().includes(hint),
          )
        : undefined;
      const categoryId = item.categoryId ?? matchedCat?.id ?? fallbackCategoryId;
      const slug = `${item.brand}-${item.name}-${item.unit}-${Date.now().toString(36)}-${idx}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");

      const [created] = await tx
        .insert(products)
        .values({
          slug,
          name: item.name,
          brand: item.brand,
          unit: item.unit,
          description: `${item.brand} ${item.name}, packed for a ${item.unit} run.`,
          emoji: item.emoji,
          tint: item.tint,
          pricePaise: item.pricePaise,
          mrpPaise: Math.max(item.mrpPaise, item.pricePaise),
          categoryId,
          merchantId: defaultMerchant.id,
          isBestseller: false,
          isDeal: item.mrpPaise > item.pricePaise,
        })
        .returning({ id: products.id });

      createdCount += 1;
    }
  });

  return c.json({ createdCount });
});

app.patch("/admin/products/:id", async (c) => {
  await requireAdmin(c, "catalog:write");
  const productId = resourceId.parse(c.req.param("id"));
  const body = adminProductPatchSchema.parse(await c.req.json());
  const existing = await getProduct(productId);
  if (!existing) return c.json({ error: "Product not found" }, 404);

  const productUpdates: Partial<typeof products.$inferInsert> = {};
  if ((body.pricePaise ?? existing.pricePaise) > (body.mrpPaise ?? existing.mrpPaise)) {
    return c.json({ error: "Price cannot exceed MRP" }, 400);
  }
  if (body.categoryId !== undefined) {
    const [category] = await db.select({ id: categories.id }).from(categories)
      .where(eq(categories.id, body.categoryId)).limit(1);
    if (!category) return c.json({ error: "Category not found" }, 400);
    productUpdates.categoryId = body.categoryId;
  }
  if (body.name !== undefined) productUpdates.name = body.name;
  if (body.brand !== undefined) productUpdates.brand = body.brand;
  if (body.unit !== undefined) productUpdates.unit = body.unit;
  if (body.description !== undefined) productUpdates.description = body.description;
  if (body.pricePaise !== undefined) productUpdates.pricePaise = body.pricePaise;
  if (body.mrpPaise !== undefined) productUpdates.mrpPaise = body.mrpPaise;
  if (body.isBestseller !== undefined) {
    productUpdates.isBestseller = body.isBestseller;
  }
  if (body.isDeal !== undefined) productUpdates.isDeal = body.isDeal;
  if (body.imageDataUrl !== undefined) {
    const photo = await persistProductPhoto(body.imageDataUrl, `product-${productId}`);
    if (!photo.ok) return c.json({ error: photo.message }, photo.status);
    Object.assign(productUpdates, photo.fields);
  }

  if (Object.keys(productUpdates).length > 0) {
    await db
      .update(products)
      .set(productUpdates)
      .where(eq(products.id, productId));
  }



  return c.json({ product: await getProduct(productId) });
});

app.delete("/admin/products/:id", async (c) => {
  await requireAdmin(c, "catalog:write");
  const productId = resourceId.parse(c.req.param("id"));
  const [used] = await db
    .select({ id: orderItems.id })
    .from(orderItems)
    .where(eq(orderItems.productId, productId))
    .limit(1);
  if (used) {
    return c.json(
      { error: "Cannot delete a product that already appears in an order." },
      409,
    );
  }
  await db.delete(cartItems).where(eq(cartItems.productId, productId));
  await db.delete(products).where(eq(products.id, productId));
  return c.json({ ok: true });
});

app.patch("/admin/orders/:id/status", async (c) => {
  await requireAdmin(c, "orders:write");
  const orderId = resourceId.parse(c.req.param("id"));
  const body = adminOrderStatusSchema.parse(await c.req.json());
  const [row] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!row) return c.json({ error: "Order not found" }, 404);

  if (body.status === "cancelled") {
    const currentStatus = statusFromAge(
      row.createdAt,
      new Date(),
      row.cancelledAt,
      row.statusOverride,
    );
    if (currentStatus === "cancelled") {
      return c.json({ error: "Order is already cancelled" }, 409);
    }
    if (currentStatus !== "placed") {
      return c.json({ error: "Orders can only be cancelled before packing starts" }, 409);
    }

    let paymentIntentId: string | null = null;
    if (row.paymentMethod === "razorpay") {
      const [intent] = await db.select().from(paymentIntents).where(and(
        eq(paymentIntents.orderId, row.id),
        eq(paymentIntents.status, "paid"),
      )).limit(1);
      if (!intent?.gatewayPaymentId) {
        return c.json({ error: "Captured payment record not found; wallet credit was not issued" }, 409);
      }
      const payment = await fetchRazorpayPayment(intent.gatewayPaymentId);
      if (
        payment.id !== intent.gatewayPaymentId ||
        payment.order_id !== intent.gatewayOrderId ||
        payment.amount !== intent.amountPaise ||
        payment.currency !== intent.currency ||
        payment.status !== "captured" ||
        payment.captured !== true ||
        intent.amountPaise !== row.grandTotalPaise
      ) {
        return c.json({ error: "Razorpay does not confirm a captured payment; wallet credit was not issued" }, 409);
      }
      paymentIntentId = intent.id;
    }

    await db.transaction(async (tx) => {
      const statusCondition = row.statusOverride === null
        ? isNull(orders.statusOverride)
        : eq(orders.statusOverride, row.statusOverride);
      const cancelled = await tx.update(orders)
        .set({ statusOverride: "cancelled", cancelledAt: new Date() })
        .where(and(eq(orders.id, row.id), isNull(orders.cancelledAt), statusCondition))
        .returning({ id: orders.id });
      if (!cancelled.length) {
        throw Object.assign(new Error("Order status changed; refresh before cancelling"), { status: 409 });
      }

      if (paymentIntentId) {
        const credited = await tx.update(paymentIntents)
          .set({ status: "wallet_credited", walletCreditedAt: new Date() })
          .where(and(eq(paymentIntents.id, paymentIntentId), eq(paymentIntents.status, "paid")))
          .returning({ id: paymentIntents.id });
        if (!credited.length) {
          throw Object.assign(new Error("Payment return was already processed or is no longer eligible"), { status: 409 });
        }
      }

      if (row.paymentMethod !== "cod") {
        await tx.update(users)
          .set({ walletBalancePaise: sql`${users.walletBalancePaise} + ${row.grandTotalPaise}` })
          .where(eq(users.id, row.userId));
      }
    });
  } else {
    if(body.status==="delivered" || body.status==="out_for_delivery")return c.json({error:"Only the assigned rider can start or complete delivery."},409);
    const statusRank: Record<string, number> = {
      placed: 0,
      packing: 1,
      out_for_delivery: 2,
      delivered: 3,
    };
    const currentStatus = statusFromAge(
      row.createdAt,
      new Date(),
      row.cancelledAt,
      row.statusOverride,
    );
    if (currentStatus === "cancelled" || currentStatus === "delivered") {
      return c.json({ error: "Completed or cancelled orders cannot be changed" }, 409);
    }
    if (
      statusRank[body.status] === undefined ||
      statusRank[body.status]! < (statusRank[currentStatus] ?? -1)
    ) {
      return c.json({ error: "Order status cannot move backwards" }, 409);
    }
    if (body.status !== currentStatus) {
      const statusCondition = row.statusOverride === null
        ? isNull(orders.statusOverride)
        : eq(orders.statusOverride, row.statusOverride);
      const [updated] = await db.update(orders)
        .set({ statusOverride: body.status })
        .where(and(
          eq(orders.id, row.id),
          isNull(orders.cancelledAt),
          statusCondition,
        ))
        .returning({ id: orders.id });
      if (!updated) {
        return c.json({ error: "Order status changed. Refresh and try again." }, 409);
      }
    }
  }

  return c.json({ order: await serializeOrder(row.id) });
});

app.post("/admin/banners", async (c) => {
  await requireAdmin(c, "catalog:write");
  const body = adminBannerInputSchema.parse(await c.req.json());
  const [latest] = await db.select({ sortOrder: banners.sortOrder }).from(banners).orderBy(desc(banners.sortOrder)).limit(1);
  const [created] = await db
    .insert(banners)
    .values({ ...body, sortOrder: (latest?.sortOrder ?? 0) + 10 })
    .returning(bannerFields);
  return c.json({ banner: created });
});

app.patch("/admin/banners/:id", async (c) => {
  await requireAdmin(c, "catalog:write");
  const body = adminBannerPatchSchema.parse(await c.req.json());
  const [updated] = await db.update(banners).set(body).where(eq(banners.id, resourceId.parse(c.req.param("id")))).returning(bannerFields);
  if (!updated) return c.json({ error: "Banner not found" }, 404);
  return c.json({ banner: updated });
});

app.delete("/admin/banners/:id", async (c) => {
  await requireAdmin(c, "catalog:write");
  await db.delete(banners).where(eq(banners.id, resourceId.parse(c.req.param("id"))));
  return c.json({ ok: true });
});

app.put("/admin/delivery-zones", async c => {
  await requireAdmin(c, "areas:write");
  const zones = zonesSchema.parse(await c.req.json());
  const hub = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('omino.checkout.pricing'))`);
    if (!zones.length && (await checkoutPricing(tx)).pricing.perKmPaise)
      throw Object.assign(new Error("Disable distance pricing before removing the last area."),{status:409});
    const [saved] = await tx.update(serviceAreas).set({zones}).where(eq(serviceAreas.pincode,"533001")).returning();
    return saved;
  });
  if (!hub) return c.json({error:"Kakinada delivery hub unavailable"},409);
  return c.json({zones:hub.zones});
});

app.post("/admin/service-areas", async (c) => {
  await requireAdmin(c, "areas:write");
  const body = adminServiceAreaInputSchema.parse(await c.req.json());
  const [created] = await db
    .insert(serviceAreas)
    .values(body)
    .onConflictDoUpdate({
      target: serviceAreas.pincode,
      set: {
        city: body.city,
        storeName: body.storeName,
        etaMinutes: body.etaMinutes,
      },
    })
    .returning();
  return c.json({ serviceArea: created });
});

app.delete("/admin/service-areas/:id", async (c) => {
  await requireAdmin(c, "areas:write");
  const areaId = resourceId.parse(c.req.param("id"));
  const [hub] = await db.select().from(serviceAreas).where(eq(serviceAreas.id,areaId));
  if (hub?.pincode === "533001") return c.json({error:"Manage this hub under Delivery areas."},409);
  await db.delete(serviceAreas).where(eq(serviceAreas.id,areaId));
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Delivery Boy / Rider Panel API
// ---------------------------------------------------------------------------

async function requireMerchant(c: { req: { header: (name: string) => string | undefined } }) {
  const auth = c.req.header("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) throw Object.assign(new Error("Merchant login required"), { status: 401 });
  const [session] = await db
    .select({
      id: merchants.id, name: merchants.name, email: merchants.email,
      phone: merchants.phone, address: merchants.address,
      paused:merchants.paused, isActive: merchants.isActive, expiresAt: merchantSessions.expiresAt,
    })
    .from(merchantSessions)
    .innerJoin(merchants, eq(merchantSessions.merchantId, merchants.id))
    .where(and(eq(merchantSessions.tokenHash, hashValue(token)), gte(merchantSessions.createdAt, new Date(Date.now() - 24 * 3600000))))
    .limit(1);
  if (!session || !session.isActive || session.expiresAt.getTime() <= Date.now()) {
    throw Object.assign(new Error("Merchant session expired. Please log in again."), { status: 401 });
  }
  return session;
}


const partnerResetEmailSchema = z.object({ email: z.string().trim().toLowerCase().email() });
const partnerResetCodeSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  code: z.string().regex(/^\d{6}$/),
  password: z.string().min(8).max(128),
});
for (const role of ["merchant", "rider"] as const) {
  const table = role === "merchant" ? merchants : riders;
  app.post(`/${role}/auth/password/forgot`, async (c) => {
    const { email } = partnerResetEmailSchema.parse(await c.req.json());
    const [account] = await db.select({ id: table.id }).from(table)
      .where(and(eq(table.email, email), eq(table.isActive, true))).limit(1);
    if (account) {
      const code = randomOtp();
      const challengeEmail = `reset:${role}:${email}`;
      await db.insert(emailChallenges).values({
        email: challengeEmail, codeHash: hashValue(code),
        expiresAt: new Date(Date.now() + 15 * 60_000),
      });
      try {
        if (process.env.NODE_ENV !== "test") await sendEmail({
          to: email, subject: "OMINO password reset code",
          text: `Your OMINO ${role} password reset code is ${code}. It expires in 15 minutes. Never share this code. If you did not request it, ignore this email.`,
        });
      } catch {
        await db.delete(emailChallenges).where(and(eq(emailChallenges.email, challengeEmail), eq(emailChallenges.codeHash, hashValue(code))));
        return c.json({ error: "Email delivery is temporarily unavailable" }, 503);
      }
    }
    return c.json({ ok: true, message: "If an active account exists, a reset code will be emailed. Check your inbox and spam or junk folder." });
  });
  app.post(`/${role}/auth/password/reset`, async (c) => {
    const { email, code, password } = partnerResetCodeSchema.parse(await c.req.json());
    const challengeEmail = `reset:${role}:${email}`;
    const [consumed] = await db.update(emailChallenges).set({ consumedAt: new Date() })
      .where(and(eq(emailChallenges.email, challengeEmail), eq(emailChallenges.codeHash, hashValue(code)),
        isNull(emailChallenges.consumedAt), gte(emailChallenges.expiresAt, new Date())))
      .returning({ id: emailChallenges.id });
    if (!consumed) return c.json({ error: "Invalid or expired reset code" }, 400);
    const [account] = await db.update(table).set({ passwordHash: await hashPassword(password) })
      .where(and(eq(table.email, email), eq(table.isActive, true))).returning({ id: table.id });
    if (!account) return c.json({ error: "Unable to reset password" }, 400);
    if (role === "merchant") await db.delete(merchantSessions).where(eq(merchantSessions.merchantId, account.id));
    else await db.delete(riderSessions).where(eq(riderSessions.riderId, account.id));
    return c.json({ ok: true });
  });
}

app.post("/merchant/auth/login", async (c) => {
  const body = merchantLoginSchema.parse(await c.req.json().catch(() => ({})));
  const [merchant] = await db.select().from(merchants).where(eq(merchants.email, body.email)).limit(1);
  if (!merchant || !merchant.isActive || !merchant.passwordHash ||
      !(await verifyPassword(body.password, merchant.passwordHash))) {
    return c.json({ error: "Invalid email or password" }, 401);
  }
  const token = randomToken();
  await db.insert(merchantSessions).values({
    merchantId: merchant.id,
    tokenHash: hashValue(token),
    expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
  });
  return c.json({
    token,
    merchant: {
      id: merchant.id, name: merchant.name, email: merchant.email,
      phone: merchant.phone, address: merchant.address,
    },
  });
});

app.post("/merchant/auth/logout", async (c) => {
  const auth = c.req.header("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token) await db.delete(merchantSessions).where(eq(merchantSessions.tokenHash, hashValue(token)));
  return c.json({ ok: true });
});

app.get("/merchant/orders", async (c) => {
  const merchant = await requireMerchant(c);
  const page = optionalOrderPage(c.req.query("limit"), c.req.query("offset"));
  const query = db.select({
    id: merchantOrderFulfillments.id,
    orderId: merchantOrderFulfillments.orderId,
    status: merchantOrderFulfillments.status,
    completedAt: merchantOrderFulfillments.completedAt,
    orderCreatedAt: orders.createdAt,
    paymentMethod: orders.paymentMethod,
    orderTotalPaise: orders.grandTotalPaise,
    userId: orders.userId,
    addressId: orders.addressId,
    cancelledAt: orders.cancelledAt,
  })
    .from(merchantOrderFulfillments)
    .innerJoin(orders, eq(merchantOrderFulfillments.orderId, orders.id))
    .where(and(eq(merchantOrderFulfillments.merchantId, merchant.id), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.createdAt), desc(orders.id));
  const limitedRows = page ? await query.limit(page.limit + 1).offset(page.offset) : await query.limit(100);
  const rows = page ? limitedRows.slice(0, page.limit) : limitedRows;

  const [itemRows, customerRows, addressRows] = rows.length ? await Promise.all([
    db.select({
      orderId: orderItems.orderId,
      productId: orderItems.productId,
      name: orderItems.name,
      unit: orderItems.unit,
      emoji: orderItems.emoji,
      quantity: orderItems.quantity,
      pricePaise: orderItems.pricePaise,
    })
      .from(orderItems)
      .where(and(inArray(orderItems.orderId, rows.map((row) => row.orderId)), eq(orderItems.merchantId, merchant.id))),
    db.select({ id: users.id, name: users.name, phone: users.phone }).from(users)
      .where(inArray(users.id, [...new Set(rows.map((row) => row.userId))])),
    db.select({
      id: addresses.id, label: addresses.label, line1: addresses.line1, line2: addresses.line2,
      landmark: addresses.landmark, pincode: addresses.pincode, city: addresses.city,
    }).from(addresses).where(inArray(addresses.id, [...new Set(rows.map((row) => row.addressId))])),
  ]) : [[], [], []] as const;
  const itemsByOrder = groupBy(itemRows.slice(), (row) => row.orderId);
  const customers = new Map(customerRows.map((row) => [row.id, row]));
  const deliveryAddresses = new Map(addressRows.map(({ id, ...address }) => [id, address]));

  const merchantOrders = [];
  for (const row of rows) {
    const items = (itemsByOrder.get(row.orderId) ?? []).map(({ orderId: _orderId, ...item }) => item);
    const customer = customers.get(row.userId);
    const address = deliveryAddresses.get(row.addressId);
    merchantOrders.push({
      id: row.orderId,
      status: row.status,
      createdAt: row.orderCreatedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
      paymentMethod: row.paymentMethod,
      orderTotalPaise: row.orderTotalPaise,
      merchantSubtotalPaise: items.reduce((total, item) => total + item.pricePaise * item.quantity, 0),
      customerName: customer?.name ?? null,
      customerPhone: customer?.phone ?? "",
      address: address ?? null,
      items,
    });
  }
  return c.json({
    merchant: { id: merchant.id, name: merchant.name, email: merchant.email, phone: merchant.phone, address: merchant.address },
    orders: merchantOrders,
    ...(page ? { ...page, hasMore: limitedRows.length > page.limit } : {}),
  });
});

app.patch("/merchant/orders/:id/complete", async (c) => {
  const merchant = await requireMerchant(c);
  const orderId = resourceId.parse(c.req.param("id"));
  const [order] = await db.select({
    userId: orders.userId,
    cancelledAt: orders.cancelledAt,
    addressId: orders.addressId,
    assignedRiderId: orders.assignedRiderId,
  }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return c.json({ error: "Order not found" }, 404);
  if (order.cancelledAt) return c.json({ error: "Cancelled orders cannot be completed" }, 409);
  const [updated] = await db.update(merchantOrderFulfillments)
    .set({ status: "completed", completedAt: new Date() })
    .where(and(
      eq(merchantOrderFulfillments.orderId, orderId),
      eq(merchantOrderFulfillments.merchantId, merchant.id),
      eq(merchantOrderFulfillments.status, "pending"),
    ))
    .returning();
  if (!updated) {
    const [existing] = await db.select({ id: merchantOrderFulfillments.id, status: merchantOrderFulfillments.status })
      .from(merchantOrderFulfillments)
      .where(and(eq(merchantOrderFulfillments.orderId, orderId), eq(merchantOrderFulfillments.merchantId, merchant.id)))
      .limit(1);
    if (!existing) return c.json({ error: "Merchant order not found" }, 404);
    return c.json({ error: "This merchant order is already completed" }, 409);
  }
  const portions = await db.select({ status: merchantOrderFulfillments.status })
    .from(merchantOrderFulfillments)
    .where(eq(merchantOrderFulfillments.orderId, orderId));
  const readyForPickup = portions.length > 0 && portions.every((portion) => portion.status === "completed");

  let assignedRiderId = order.assignedRiderId;
  let assignmentStatus: "assigned" | "already_assigned" | "waiting_for_rider" | "not_ready" = "not_ready";
  if (readyForPickup) {
    if (assignedRiderId) {
      assignmentStatus = "already_assigned";
    } else {
      const [destination] = await db.select({ pincode: addresses.pincode })
        .from(addresses).where(eq(addresses.id, order.addressId)).limit(1);
      if (destination?.pincode) {
        // Prefer riders registered for this pincode, but do not leave a
        // ready order unassigned merely because the only online rider has
        // a different profile pincode. The rider can still accept/reject
        // operationally in the app; assignment is atomic below.
        const localCandidates = await db.select({ id: riders.id, name: riders.name })
          .from(riders)
          .where(and(
            and(eq(riders.paused,false),eq(riders.isActive, true)),
            eq(riders.isOnline, true),
            eq(riders.pincode, destination.pincode),
          ))
          .orderBy(asc(riders.createdAt))
          .limit(10);
        const candidates = localCandidates.length > 0 ? localCandidates :
          await db.select({ id: riders.id, name: riders.name })
            .from(riders)
            .where(and(and(eq(riders.paused,false),eq(riders.isActive, true)), eq(riders.isOnline, true)))
            .orderBy(asc(riders.createdAt))
            .limit(10);
        for (const candidate of candidates) {
          const [claimed] = await db.update(orders)
            .set({ assignedRiderId: candidate.id, statusOverride: "packing" })
            .where(and(eq(orders.id, orderId), isNull(orders.assignedRiderId), isNull(orders.cancelledAt)))
            .returning({ assignedRiderId: orders.assignedRiderId });
          if (claimed?.assignedRiderId) {
            assignedRiderId = claimed.assignedRiderId;
            assignmentStatus = "assigned";
            await sendPushToActor("rider", candidate.id, {
              title: "New delivery assigned",
              body: "A customer order is ready for pickup. Open your OMINO Rider app.",
              url: "/",
              tag: `omino-order-${orderId}`,
            }).catch(() => console.warn("[web-push] automatic rider assignment alert failed"));
            await sendFcmToActor("rider", candidate.id, "New delivery assigned", "A customer order is ready for pickup. Open your OMINO Rider app.", { type: "order", orderId, url: "/" })
              .catch(() => console.warn("[fcm] automatic rider assignment alert failed"));
            break;
          }
        }
        if (!assignedRiderId) assignmentStatus = "waiting_for_rider";
      } else {
        assignmentStatus = "waiting_for_rider";
      }
    }
  }
  await pushNotificationSafely({
    userId: order.userId,
    title: readyForPickup ? "All store items are ready" : "A store has prepared its items",
    body: readyForPickup
      ? assignmentStatus === "assigned"
        ? "Your order is ready and a nearby online rider has been assigned."
        : assignmentStatus === "waiting_for_rider"
          ? "Your order is ready. We are waiting for an online rider in your delivery area."
          : "All merchants have completed their portions. Your rider can now pick up the order."
      : `${merchant.name} has prepared its portion of your order.`,
    type: "order",
    orderId,
  });
  return c.json({
    ok: true,
    readyForPickup,
    assignmentStatus,
    assignedRiderId,
    completedAt: updated.completedAt?.toISOString() ?? null,
  });
});

async function requireRider(c: { req: { header: (name: string) => string | undefined } }) {
  const auth = c.req.header("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) throw Object.assign(new Error("Rider login required"), { status: 401 });
  const [session] = await db
    .select({
      id: riders.id, name: riders.name, phone: riders.phone, vehicle: riders.vehicle,
      pincode: riders.pincode, paused:riders.paused, isActive: riders.isActive, isOnline: riders.isOnline, expiresAt: riderSessions.expiresAt,
    })
    .from(riderSessions)
    .innerJoin(riders, eq(riderSessions.riderId, riders.id))
    .where(and(eq(riderSessions.tokenHash, hashValue(token)), gte(riderSessions.createdAt, new Date(Date.now() - 24 * 3600000))))
    .limit(1);
  if (!session || !session.isActive || session.expiresAt.getTime() <= Date.now()) {
    throw Object.assign(new Error("Rider session expired. Please log in again."), { status: 401 });
  }
  return session;
}


async function registerFcmDevice(c: { req: { json: () => Promise<unknown> } }, actorType: "client" | "admin" | "rider" | "merchant", actorId: string) {
  const body = await c.req.json().catch(() => ({})) as { token?: unknown; platform?: unknown };
  if (typeof body.token !== "string" || body.token.length < 40 || body.token.length > 4096) {
    return { error: "Invalid FCM registration token" as const };
  }
  await db.insert(fcmDevices).values({
    actorType, actorId, token: body.token,
    platform: body.platform === "ios" ? "ios" : "android",
    updatedAt: new Date(),
  }).onConflictDoUpdate({
    target: fcmDevices.token,
    set: { actorType, actorId, platform: body.platform === "ios" ? "ios" : "android", updatedAt: new Date() },
  });
  return { ok: true as const };
}
async function removeFcmDevice(c: { req: { json: () => Promise<unknown> } }, actorType: "client" | "admin" | "rider" | "merchant", actorId: string) {
  const body = await c.req.json().catch(() => ({})) as { token?: unknown };
  if (typeof body.token !== "string") return { error: "Invalid FCM registration token" as const };
  await db.delete(fcmDevices).where(and(eq(fcmDevices.actorType, actorType), eq(fcmDevices.actorId, actorId), eq(fcmDevices.token, body.token)));
  return { ok: true as const };
}
async function sendFcmToActor(actorType: "client" | "admin" | "rider" | "merchant", actorId: string, title: string, body: string, data: Record<string, string> = {}) {
  if (!isFirebaseMessagingConfigured()) return;
  const devices = await db.select({ token: fcmDevices.token }).from(fcmDevices)
    .where(and(eq(fcmDevices.actorType, actorType), eq(fcmDevices.actorId, actorId)));
  await Promise.allSettled(devices.map(async ({ token }) => {
    try {
      const sent = await sendFirebasePush({ token, title, body, data });
      if (!sent) await db.delete(fcmDevices).where(eq(fcmDevices.token, token));
    } catch (error) { console.error("[fcm] delivery failed:"); }
  }));
}

async function sendFcmToAllAdmins(title: string, body: string, data: Record<string, string> = {}) {
  const admins = await db.select({ id: adminAccounts.id, role: adminAccounts.role }).from(adminAccounts)
    .where(eq(adminAccounts.isActive, true));
  await Promise.allSettled(admins.filter(({ role }) => hasAdminPermission(role, "orders:read"))
    .map(({ id }) => sendFcmToActor("admin", id, title, body, data)));
}
app.post("/push/fcm/client", async (c) => {
  const user = requireUser(c.get("user"));
  const result = await registerFcmDevice(c, "client", user.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result, 201);
});
app.delete("/push/fcm/client", async (c) => {
  const user = requireUser(c.get("user"));
  const result = await removeFcmDevice(c, "client", user.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
});
app.post("/push/fcm/admin", async (c) => {
  const admin = await requireAdmin(c, "orders:read");
  if (!admin) return c.json({ error: "Admin session required" }, 401);
  const result = await registerFcmDevice(c, "admin", admin.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result, 201);
});
app.delete("/push/fcm/admin", async (c) => {
  const admin = await requireAdmin(c, "session");
  if (!admin) return c.json({ error: "Admin session required" }, 401);
  const result = await removeFcmDevice(c, "admin", admin.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
});
app.post("/push/fcm/merchant", async (c) => {
  const merchant = await requireMerchant(c);
  const result = await registerFcmDevice(c, "merchant", merchant.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result, 201);
});
app.delete("/push/fcm/merchant", async (c) => {
  const merchant = await requireMerchant(c);
  const result = await removeFcmDevice(c, "merchant", merchant.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
});
app.post("/push/fcm/rider", async (c) => {
  const rider = await requireRider(c);
  const result = await registerFcmDevice(c, "rider", rider.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result, 201);
});
app.delete("/push/fcm/rider", async (c) => {
  const rider = await requireRider(c);
  const result = await removeFcmDevice(c, "rider", rider.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result);
});

app.get("/push/vapid-public-key", (c) => {
  const publicKey = getVapidPublicKey();
  if (!publicKey || !process.env.VAPID_PRIVATE_KEY) {
    return c.json({ error: "Push notifications are not configured" }, 503);
  }
  return c.json({ publicKey });
});

async function saveActorPushSubscription(
  c: { req: { json: () => Promise<unknown> } },
  actorType: "rider" | "merchant",
  actorId: string,
) {
  const body = await c.req.json().catch(() => ({})) as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  if (!isAllowedPushEndpoint(body.endpoint)) {
    return { error: "Invalid push subscription endpoint" as const };
  }
  await savePushSubscription({
    actorType,
    actorId,
    endpoint: body.endpoint,
    p256dh: typeof body.keys?.p256dh === "string" ? body.keys.p256dh : undefined,
    auth: typeof body.keys?.auth === "string" ? body.keys.auth : undefined,
  });
  return { ok: true as const };
}

app.post("/merchant/push-subscriptions", async (c) => {
  const merchant = await requireMerchant(c);
  const result = await saveActorPushSubscription(c, "merchant", merchant.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result, 201);
});
app.delete("/merchant/push-subscriptions", async (c) => {
  const merchant = await requireMerchant(c);
  const body = await c.req.json().catch(() => ({})) as { endpoint?: unknown };
  if (!isAllowedPushEndpoint(body.endpoint)) return c.json({ error: "Invalid push subscription endpoint" }, 400);
  await removePushSubscription("merchant", merchant.id, body.endpoint);
  return c.json({ ok: true });
});
app.post("/rider/push-subscriptions", async (c) => {
  const rider = await requireRider(c);
  const result = await saveActorPushSubscription(c, "rider", rider.id);
  return "error" in result ? c.json({ error: result.error }, 400) : c.json(result, 201);
});
app.delete("/rider/push-subscriptions", async (c) => {
  const rider = await requireRider(c);
  const body = await c.req.json().catch(() => ({})) as { endpoint?: unknown };
  if (!isAllowedPushEndpoint(body.endpoint)) return c.json({ error: "Invalid push subscription endpoint" }, 400);
  await removePushSubscription("rider", rider.id, body.endpoint);
  return c.json({ ok: true });
});

app.post("/rider/auth/login", async (c) => {
  const body = riderLoginSchema.parse(await c.req.json().catch(() => ({})));
  const [rider] = await db.select().from(riders).where(eq(riders.email, body.email)).limit(1);
  if (!rider || !rider.isActive || !rider.passwordHash || !(await verifyPassword(body.password, rider.passwordHash))) return c.json({ error: "Invalid email or password" }, 401);
  const token = randomToken();
  await db.insert(riderSessions).values({ riderId: rider.id, tokenHash: hashValue(token), expiresAt: new Date(Date.now() + 24 * 60 * 60_000) });
  return c.json({ token, rider: { id: rider.id, name: rider.name, email: rider.email, phone: rider.phone, vehicle: rider.vehicle, pincode: rider.pincode, isOnline: rider.isOnline } });
});
app.patch("/rider/availability", async (c) => {
  const rider = await requireRider(c);
  const body = await c.req.json().catch(() => ({}));
  if (typeof body.isOnline !== "boolean") {
    return c.json({ error: "isOnline must be a boolean" }, 400);
  }
  const [updated] = await db.update(riders)
    .set({ isOnline: body.isOnline })
    .where(and(eq(riders.id, rider.id), eq(riders.isActive, true)))
    .returning({ isOnline: riders.isOnline });
  if (!updated) return c.json({ error: "Rider account is inactive" }, 403);
  return c.json({ isOnline: updated.isOnline });
});

app.post("/rider/auth/logout", async (c) => {
  const auth = c.req.header("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token) await db.delete(riderSessions).where(eq(riderSessions.tokenHash, hashValue(token)));
  return c.json({ ok: true });
});

app.get("/rider/orders", async (c) => {
  const rider = await requireRider(c);

  // Recover ready, unassigned orders whenever an online rider polls.
  // Evaluate readiness before preferring a pincode; otherwise pending local
  // orders can hide ready orders in other pincodes.
  if (rider.isOnline && !rider.paused) {
    const waitingOrders = await db.select({
      id: orders.id,
      createdAt: orders.createdAt,
      pincode: addresses.pincode,
    })
      .from(orders)
      .innerJoin(addresses, eq(orders.addressId, addresses.id))
      .where(and(
        isNull(orders.assignedRiderId),
        isNull(orders.cancelledAt),
      ))
      .orderBy(asc(orders.createdAt))
      .limit(100);

    const prioritizedOrders = waitingOrders.sort((a, b) => {
      const aLocal = a.pincode === rider.pincode ? 0 : 1;
      const bLocal = b.pincode === rider.pincode ? 0 : 1;
      return aLocal - bLocal || a.createdAt.getTime() - b.createdAt.getTime();
    });

    const waitingPortions = waitingOrders.length
      ? await db.select({ orderId: merchantOrderFulfillments.orderId, status: merchantOrderFulfillments.status })
          .from(merchantOrderFulfillments)
          .where(inArray(merchantOrderFulfillments.orderId, waitingOrders.map((order) => order.id)))
      : [];
    const portionsByWaitingOrder = groupBy(waitingPortions, (portion) => portion.orderId);

    for (const waitingOrder of prioritizedOrders) {
      const portions = portionsByWaitingOrder.get(waitingOrder.id) ?? [];
      if (portions.length === 0 || portions.some((portion) => portion.status !== "completed")) continue;

      const [claimed] = await db.update(orders)
        .set({ assignedRiderId: rider.id, statusOverride: "packing" })
        .where(and(
          eq(orders.id, waitingOrder.id),
          isNull(orders.assignedRiderId),
          isNull(orders.cancelledAt),
        ))
        .returning({ id: orders.id });
      if (claimed) {
        await sendPushToActor("rider", rider.id, {
          title: "New delivery assigned",
          body: "A customer order is ready for pickup. Open your OMINO Rider app.",
          url: "/",
          tag: `omino-order-${waitingOrder.id}`,
        }).catch(() => console.warn("[web-push] rider claim alert failed"));
        await sendFcmToActor("rider", rider.id, "New delivery assigned", "A customer order is ready for pickup. Open your OMINO Rider app.", { type: "order", orderId: waitingOrder.id, url: "/" })
          .catch(() => console.warn("[fcm] rider claim alert failed"));
      }
    }
  }

  const { rows: orderRows, metadata } = await listScopedOrders(
    eq(orders.assignedRiderId, rider.id),
    optionalOrderPage(c.req.query("limit"), c.req.query("offset")),
  );
  const serialized: AdminOrder[] = [];
  for (const batch of chunks(orderRows)) {
    const [formatted, customers, portions] = await Promise.all([
      serializeOrderBatch(batch),
      db.select({ id: users.id, phone: users.phone, name: users.name })
        .from(users).where(inArray(users.id, [...new Set(batch.map((row) => row.userId))])),
      db.select({ orderId: merchantOrderFulfillments.orderId, status: merchantOrderFulfillments.status })
        .from(merchantOrderFulfillments)
        .where(inArray(merchantOrderFulfillments.orderId, batch.map((row) => row.id))),
    ]);
    const customersById = new Map(customers.map((customer) => [customer.id, customer]));
    const orderById = new Map(batch.map((row) => [row.id, row]));
    const portionsByOrder = groupBy(portions, (portion) => portion.orderId);
    for (const order of formatted) {
      const source = orderById.get(order.id);
      const customer = source ? customersById.get(source.userId) : undefined;
      const merchantReady = (portionsByOrder.get(order.id) ?? []).every((portion) => portion.status === "completed");
      if(order.status==="out_for_delivery"&&order.tracking&&source?.meetingPoint&&Date.now()-source.meetingPoint.at<45000){
        order.tracking.customerCoords={lat:source.meetingPoint.lat,lng:source.meetingPoint.lng};
        order.tracking.customerLive=true;
      }
      serialized.push({ ...order, merchantReady, customerPhone: order.status==="delivered"?"":source?.recipientPhone ?? customer?.phone ?? "unknown", customerName: order.status==="delivered"?null:source?.recipientName ?? customer?.name ?? null });
    }
  }
  return c.json({ orders: serialized, isOnline: rider.isOnline, ...metadata });
});

app.patch("/rider/orders/:id/status", async (c) => {
  const rider = await requireRider(c);
  const orderId = resourceId.parse(c.req.param("id"));
  const rawBody = await c.req.json();
  const body = adminOrderStatusSchema.parse(rawBody);
  if (body.status !== "out_for_delivery" && body.status !== "delivered") {
    return c.json({ error: "Riders can only start delivery or confirm delivery" }, 400);
  }
  const [row] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.assignedRiderId, rider.id)))
    .limit(1);
  if (!row) return c.json({ error: "Assigned order not found" }, 404);
  if (body.status === "out_for_delivery") {
    const portions = await db.select({ status: merchantOrderFulfillments.status })
      .from(merchantOrderFulfillments)
      .where(eq(merchantOrderFulfillments.orderId, row.id));
    if (portions.some((portion) => portion.status !== "completed")) {
      return c.json({ error: "Waiting for all merchants to prepare their order portions" }, 409);
    }
  }
  if (body.status === "delivered" && row.paymentMethod === "cod" && rawBody.cashCollected !== true) {
    return c.json({ error: "Confirm that the full Cash on Delivery amount was collected first." }, 400);
  }
  const currentStatus = statusFromAge(row.createdAt, new Date(), row.cancelledAt, row.statusOverride);
  if ((body.status === "out_for_delivery" && currentStatus !== "packing") ||
      (body.status === "delivered" && currentStatus !== "out_for_delivery")) {
    return c.json({ error: "Invalid delivery status transition" }, 409);
  }

  if(body.status==="delivered" && (!row.deliveryOtp || rawBody.otp!==row.deliveryOtp)){
    if(row.deliveryOtp) await db.update(orders).set({
      otpFailures:sql`(${orders.otpFailures}+1)%5`,
      deliveryOtp:sql`case when ${orders.otpFailures}>=4 then ${String(randomInt(100000,1000000))} else ${orders.deliveryOtp} end`
    }).where(and(eq(orders.id,row.id),eq(orders.deliveryOtp,row.deliveryOtp)));
    return c.json({error:"Check the latest six-digit delivery OTP with the recipient."},400);
  }
  const [updatedOrder] = await db.update(orders)
    .set(body.status === "delivered" && row.paymentMethod === "cod"
      ? {
          statusOverride: body.status,
          meetingPoint:null,deliveryOtp:null, codCollectedAt: new Date(),
          codCollectedAmountPaise: row.grandTotalPaise,
          codCollectedByRiderId: rider.id,
        }
      : { statusOverride: body.status, meetingPoint:null, deliveryOtp: body.status==="delivered"?null:String(randomInt(100000,1000000)) })
    .where(and(
      eq(orders.id, row.id),
      eq(orders.assignedRiderId, rider.id),
      ...(body.status==="delivered"?[eq(orders.deliveryOtp,row.deliveryOtp!)]:[]),
      // Compare against the stored snapshot, not the age-derived display status.
      // A null override is valid when statusFromAge computed "packing".
      ...(row.statusOverride === null
        ? [isNull(orders.statusOverride)]
        : [eq(orders.statusOverride, row.statusOverride)]),
      isNull(orders.cancelledAt),
      ...(body.status === "delivered" && row.paymentMethod === "cod" ? [isNull(orders.codCollectedAt)] : []),
    ))
    .returning({ id: orders.id });
  if (!updatedOrder) return c.json({ error: "Order status changed. Refresh and try again." }, 409);

  const titleMap: Record<string, string> = {
    packing: "Packing your crate",
    out_for_delivery: "Rider is on the way",
    delivered: "Order Delivered",
  };
  if (titleMap[body.status]) {
    await pushNotificationSafely({
      userId: row.userId,
      title: titleMap[body.status],
      body: `Order #${row.id.slice(0, 8)} status updated to ${body.status.replaceAll("_", " ")}.`,
      type: "order",
      orderId: row.id,
    });
  }

  return c.json({ order: await serializeOrder(row.id) });
});

app.post("/rider/orders/:id/location", async (c) => {
  const rider = await requireRider(c);
  const orderId = resourceId.parse(c.req.param("id"));
  const body = riderLocationSchema.parse(await c.req.json());
  const [row] = await db.update(orders).set({ gpsAt:new Date(), riderLat: body.lat, riderLng: body.lng })
    .where(and(
      eq(orders.id, orderId), eq(orders.assignedRiderId, rider.id),
      eq(orders.statusOverride, "out_for_delivery"), isNull(orders.cancelledAt),
    )).returning({ id: orders.id });
  if (!row) return c.json({ error: "Active assigned delivery not found" }, 404);
  return c.json({ order: await serializeOrder(row.id) });
});

app.get("/coupons", async (c) => {
  const rows = await db
    .select()
    .from(coupons)
    .where(eq(coupons.isActive, true))
    .orderBy(desc(coupons.createdAt));
  return c.json({ coupons: rows });
});

const pricingConfigInput = z.object({
  perKmPaise: z.number().int().min(0).max(100000).default(0),
  includedMeters: z.number().int().min(0).max(100000).default(0),
  perItemPaise: z.number().int().min(0).max(100000).default(0),
  includedItems: z.number().int().min(0).max(10000).default(0),
  deliveryFeePaise: z.number().int().min(0).max(100000),
  handlingFeePaise: z.number().int().min(0).max(100000),
  smallCartFeePaise: z.number().int().min(0).max(100000),
  freeDeliveryThresholdPaise: z.number().int().min(0).max(10000000),
  smallCartThresholdPaise: z.number().int().min(0).max(10000000),
}).strict();
app.get("/admin/pricing", async (c) => {
  await requireAdmin(c, "pricing:read");
  const history = await db.select().from(pricingConfigHistory).orderBy(desc(pricingConfigHistory.createdAt), desc(pricingConfigHistory.id)).limit(30);
  const active = await checkoutPricing();
  const events = await db.select().from(checkoutPricingEvents).orderBy(desc(checkoutPricingEvents.id)).limit(2);
  return c.json({ configuration: history[0] ?? active.pricing, history, active, events, checkoutEnabled: active.id !== null });
});
app.post("/admin/pricing/activate", async (c) => {
  const admin = await requireAdmin(c, "pricing:write");
  if (!admin) return c.json({ error: "Authenticated admin account required" }, 403);
  const input = z.object({
    configurationId: z.string().uuid().nullable(),
    version: z.number().int().nonnegative(),
  }).strict().parse(await c.req.json());
  const result = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('omino.checkout.pricing'))`);
    const active = await checkoutPricing(tx);
    if (active.version !== input.version) return null;
    if (active.id === input.configurationId) return active;
    if (input.configurationId) {
      const [row] = await tx.select().from(pricingConfigHistory)
        .where(eq(pricingConfigHistory.id, input.configurationId)).limit(1);
      if (!row) return null;
      pricingConfigInput.strip().parse(row);
      if (row.perKmPaise && !(await coverage(undefined,undefined,tx)).radius)
        throw Object.assign(new Error("Save a delivery area before enabling distance pricing."),{status:409});
    }
    await tx.insert(checkoutPricingEvents).values({ configurationId: input.configurationId, changedBy: admin.email });
    return checkoutPricing(tx);
  });
  if (!result) return c.json({ error: "Pricing changed or draft unavailable. Reload pricing." }, 409);
  return c.json({ active: result, checkoutEnabled: result.id !== null });
});

app.post("/admin/pricing/preview", async (c) => {
  await requireAdmin(c, "pricing:read");
  const input = z.object({
    itemCount: z.number().int().min(1).max(10000).default(1),
    distanceMeters: z.number().int().min(0).max(100000).default(0),
    itemTotalPaise: z.number().int().min(0).max(10000000),
    couponCode: z.string().max(64).optional(),
    tipPaise: z.number().int().min(0).max(100000).default(0),
    hasOminoPass: z.boolean().default(false),
  }).parse(await c.req.json());
  const [configuration] = await db.select().from(pricingConfigHistory)
    .orderBy(desc(pricingConfigHistory.createdAt), desc(pricingConfigHistory.id)).limit(1);
  const bill = await quoteOrderBill(input.itemTotalPaise, input.couponCode, input.tipPaise, input.hasOminoPass, configuration,db,{items:input.itemCount, meters:input.distanceMeters});
  return c.json({ bill, configurationId: configuration?.id ?? null, checkoutEnabled: (await checkoutPricing()).id !== null });
});

app.put("/admin/pricing", async (c) => {
  const admin = await requireAdmin(c, "pricing:write");
  if (!admin) return c.json({ error: "Authenticated admin account required to change pricing" }, 403);
  const input = pricingConfigInput.parse(await c.req.json());
  const [configuration] = await db.insert(pricingConfigHistory).values({ ...input, changedBy: admin.email }).returning();
  return c.json({ configuration, checkoutEnabled: (await checkoutPricing()).id !== null });
});

app.get("/admin/coupons", async (c) => {
  await requireAdmin(c, "coupons:read");
  const rows = await db.select().from(coupons).orderBy(desc(coupons.createdAt));
  return c.json({ coupons: rows });
});

app.post("/admin/coupons", async (c) => {
  await requireAdmin(c, "coupons:write");
  const body = adminCouponInputSchema.parse(await c.req.json());
  const code = body.code.toUpperCase();
  if (["FIRST20","OMINO50","FREEDEL"].includes(code)) return c.json({error:"Reserved coupon code"},409);
  if (body.discountType==="percent" && body.discountValue>100) return c.json({error:"Discount cannot exceed 100%"},400);
  const [created] = await db
    .insert(coupons)
    .values({
      code,
      label: body.label,
      description: body.description,
      discountType: body.discountType,
      discountValue: body.discountValue,
      maxDiscountPaise: body.maxDiscountPaise,
      minOrderPaise: body.minOrderPaise,
      isActive: true,
    })
    .returning();
  return c.json({ coupon: created });
});

app.patch("/admin/coupons/:id", async (c) => {
  await requireAdmin(c, "coupons:write");
  const id = resourceId.parse(c.req.param("id"));
  const payload = await c.req.json();
  const [existing] = await db
    .select()
    .from(coupons)
    .where(eq(coupons.id, id))
    .limit(1);
  if (!existing) return c.json({ error: "Coupon not found" }, 404);

  const nextActive =
    typeof payload.isActive === "boolean" ? payload.isActive : !existing.isActive;
  const [updated] = await db
    .update(coupons)
    .set({ isActive: nextActive })
    .where(eq(coupons.id, id))
    .returning();
  return c.json({ coupon: updated });
});

app.delete("/admin/coupons/:id", async (c) => {
  await requireAdmin(c, "coupons:write");
  const id = resourceId.parse(c.req.param("id"));
  await db.delete(coupons).where(eq(coupons.id, id));
  return c.json({ ok: true });
});

app.post("/orders/:id/claim", async (c) => {
  const user = requireUser(c.get("user"));
  const orderId = resourceId.parse(c.req.param("id"));
  const body = supportClaimInputSchema.parse(await c.req.json());
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);
  if (!order) return c.json({ error: "Order not found" }, 404);

  const [claim] = await db
    .insert(supportClaims)
    .values({
      orderId: order.id,
      userId: user.id,
      reason: body.reason,
      amountPaise: Math.min(body.amountPaise, order.grandTotalPaise),
      status: "open",
    })
    .returning();

  return c.json({
    claim: {
      id: claim.id,
      orderId: claim.orderId,
      userId: claim.userId,
      reason: claim.reason,
      amountPaise: claim.amountPaise,
      status: claim.status as "open" | "approved" | "rejected",
      createdAt: claim.createdAt.toISOString(),
    },
  });
});

app.post("/admin/claims/:id/resolve", async (c) => {
  await requireAdmin(c, "claims:write");
  const claimId = resourceId.parse(c.req.param("id"));
  const {status} = z.object({status:z.enum(["approved","rejected"])}).parse(await c.req.json());
  if (status === "approved") return c.json({error:"Wallet refunds are paused. This claim remains open."},409);

  const [existing] = await db
    .select()
    .from(supportClaims)
    .where(eq(supportClaims.id, claimId))
    .limit(1);
  if (!existing) return c.json({ error: "Claim not found" }, 404);
  if (existing.status !== "open") {
    return c.json({ error: "Claim already resolved" }, 409);
  }

  const [updated] = await db.update(supportClaims).set({status})
    .where(and(eq(supportClaims.id,existing.id),eq(supportClaims.status,"open"))).returning();
  if (!updated) return c.json({error:"Claim already resolved"},409);
  await pushNotificationSafely({
    userId:existing.userId, title:"Support Claim Update",
    body:"Your support claim was reviewed and closed.", type:"order",orderId:existing.orderId,
  });

  return c.json({
    claim: {
      id: updated.id,
      orderId: updated.orderId,
      userId: updated.userId,
      reason: updated.reason,
      amountPaise: updated.amountPaise,
      status: updated.status as "open" | "approved" | "rejected",
      createdAt: updated.createdAt.toISOString(),
    },
  });
});

app.get("/products/:id/reviews", async (c) => {
  const productId = resourceId.parse(c.req.param("id"));
  const rows = await db
    .select()
    .from(productReviews)
    .where(eq(productReviews.productId, productId))
    .orderBy(desc(productReviews.createdAt));

  const userRows = await db.select().from(users);
  const userMap = new Map(userRows.map((u) => [u.id, u.name || `OMINO User`]));

  const reviews = rows.map((r) => ({
    id: r.id,
    productId: r.productId,
    author: userMap.get(r.userId) ?? "OMINO User",
    rating: r.rating,
    comment: r.comment,
    createdAt: r.createdAt.toISOString(),
  }));

  const count = reviews.length;
  const averageRating =
    count > 0
      ? Number((reviews.reduce((s, r) => s + r.rating, 0) / count).toFixed(1))
      : 4.8;

  return c.json({ reviews, averageRating });
});

app.post("/products/:id/reviews", async (c) => {
  const user = requireUser(c.get("user"));
  const productId = resourceId.parse(c.req.param("id"));
  const body = productReviewInputSchema.parse(await c.req.json());
  const [prod] = await db
    .select()
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);
  if (!prod) return c.json({ error: "Product not found" }, 404);

  const [created] = await db
    .insert(productReviews)
    .values({
      productId: prod.id,
      userId: user.id,
      rating: body.rating,
      comment: body.comment,
    })
    .returning();

  return c.json({
    review: {
      id: created.id,
      productId: created.productId,
      author: user.name || "OMINO User",
      rating: created.rating,
      comment: created.comment,
      createdAt: created.createdAt.toISOString(),
    },
  });
});

async function scanNearbyRiders(pincode: string) {
  const dbRiders = await db
    .select()
    .from(riders)
    .where(and(
      and(eq(riders.paused,false),eq(riders.isActive, true)),
      eq(riders.isOnline, true),
      eq(riders.pincode, pincode),
    ))
    .orderBy(desc(riders.createdAt));

  const fleet = dbRiders.map((r, i) => ({
    name: r.name,
    phone: r.phone,
    vehicle: r.vehicle,
    baseDist: 0.4 + i * 0.2,
    baseEta: 3 + i * 2,
  }));
  const seed = pincode.split("").reduce((s, ch) => s + ch.charCodeAt(0), 0);
  const count = Math.min(fleet.length, 3 + (seed % 2));
  return fleet.slice(0, count).map((r, i) => ({
    name: r.name,
    phone: r.phone,
    vehicle: r.vehicle,
    distanceKm: Number((r.baseDist + ((seed + i) % 3) * 0.1).toFixed(1)),
    etaMinutes: r.baseEta + ((seed + i) % 2),
  }));
}

function serializeCustomRequest(
  row: typeof customRequests.$inferSelect,
  revealCustomerDetails = true,
) {
  return {
    id: row.id,
    description: row.description,
    imageDataUrl: revealCustomerDetails ? row.imageDataUrl ?? null : null,
    pincode: row.pincode,
    addressLine: revealCustomerDetails ? row.addressLine ?? null : null,
    customerPhone: revealCustomerDetails ? row.customerPhone ?? null : null,
    status: row.status as "scanning" | "dispatched" | "accepted" | "completed" | "cancelled",
    nearbyRidersCount: row.nearbyRidersCount,
    assignedRiderName: row.assignedRiderName ?? null,
    assignedRiderPhone: row.assignedRiderPhone ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

app.get("/requests", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ requests: [] });
  const rows = await db
    .select()
    .from(customRequests)
    .where(eq(customRequests.userId, user.id))
    .orderBy(desc(customRequests.createdAt))
    .limit(20);
  return c.json({ requests: rows.map((row) => serializeCustomRequest(row)) });
});

app.post("/requests", async (c) => {
  const user = c.get("user");
  const body = customRequestInputSchema.parse(await c.req.json());
  const nearbyRiders = await scanNearbyRiders(body.pincode);

  const [created] = await db
    .insert(customRequests)
    .values({
      userId: user?.id ?? null,
      customerPhone: body.contactPhone || user?.phone || null,
      description: body.description,
      imageDataUrl: body.imageDataUrl ?? null,
      pincode: body.pincode,
      addressLine: body.addressLine ?? null,
      lat: body.lat ?? null,
      lng: body.lng ?? null,
      status: "dispatched",
      nearbyRidersCount: nearbyRiders.length,
    })
    .returning();

  await notifyAfterCommit(async () => {
    if (user) {
      await pushNotificationSafely({
        userId: user.id,
        title: `Broadcast to ${nearbyRiders.length} Nearby Riders`,
        body: `Your request "${body.description.slice(0, 50)}" was sent to nearby OMINO delivery partners.`,
        type: "order",
      });
    }
    await sendFcmToAllAdmins("New custom request", `A customer submitted a custom request in ${body.pincode}.`, { type: "custom_request" })
      .catch(() => console.warn("[fcm] admin custom-request alert failed"));
    if (nearbyRiders.length > 0) {
      const riderRecipients = await db.select({ id: riders.id }).from(riders)
        .where(and(
          and(eq(riders.paused,false),eq(riders.isActive, true)),
          eq(riders.isOnline, true),
          eq(riders.pincode, body.pincode),
        ))
        .orderBy(desc(riders.createdAt))
        .limit(nearbyRiders.length);
      await Promise.allSettled(riderRecipients.map(({ id }) =>
        sendPushToActor("rider", id, {
          title: "New nearby custom request",
          body: `A customer in ${body.pincode} needs help. Open Custom Requests to respond.`,
          url: "/",
          tag: "omino-custom-request",
        })
      ));
      await Promise.allSettled(riderRecipients.map(({ id }) =>
        sendFcmToActor("rider", id, "New nearby custom request", `A customer in ${body.pincode} needs help. Open Custom Requests to respond.`, { type: "custom_request", url: "/" })
      ));
    }
  });

  return c.json({
    request: serializeCustomRequest(created),
    nearbyRiders,
  });
});

app.get("/rider/requests", async (c) => {
  const rider = await requireRider(c);
  const rows = await db.select().from(customRequests)
    .where(or(
      ...(rider.isOnline && !rider.paused ? [and(eq(customRequests.status, "dispatched"), eq(customRequests.pincode, rider.pincode))] : []),
      eq(customRequests.assignedRiderPhone, rider.phone),
    ))
    .orderBy(desc(customRequests.createdAt)).limit(40);
  return c.json({
    requests: rows.map((row) =>
      serializeCustomRequest(
        row,
        row.assignedRiderPhone === rider.phone &&
          (row.status === "accepted" || row.status === "completed"),
      ),
    ),
  });
});

app.patch("/rider/requests/:id/accept", async (c) => {
  const rider = await requireRider(c);
  if (!rider.isOnline || rider.paused) {
    return c.json({ error: "Go online before accepting new custom requests" }, 409);
  }
  const id = resourceId.parse(c.req.param("id"));
  const [updated] = await db.update(customRequests)
    .set({ status: "accepted", assignedRiderName: rider.name, assignedRiderPhone: rider.phone })
    .where(and(eq(customRequests.id, id), eq(customRequests.status, "dispatched"), eq(customRequests.pincode, rider.pincode)))
    .returning();
  if (!updated) return c.json({ error: "Request is no longer available" }, 409);
  if (updated.userId) {
    await pushNotificationSafely({
      userId: updated.userId,
      title: "Rider Accepted Your Request",
      body: `${rider.name} is on the way to fulfill your custom request.`,
      type: "order",
    });
  }
  return c.json({ request: serializeCustomRequest(updated) });
});

function serializeChatMessage(
  row: typeof customRequestMessages.$inferSelect,
  apiOrigin: string,
  viewerRole: "customer" | "rider",
) {
  const mediaPath = viewerRole === "rider"
    ? `/rider/requests/${row.requestId}/messages/${row.id}/media`
    : `/requests/${row.requestId}/messages/${row.id}/media`;
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
    mediaUrl: row.mediaObjectKey ? `${apiOrigin}${mediaPath}` : null,
  };
}

function chatMediaDetails(file: File) {
  const mimeType = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  const allowed: Record<string, { type: "image" | "audio"; extension: string; maxBytes: number }> = {
    "image/jpeg": { type: "image", extension: "jpg", maxBytes: 8 * 1024 * 1024 },
    "image/png": { type: "image", extension: "png", maxBytes: 8 * 1024 * 1024 },
    "image/webp": { type: "image", extension: "webp", maxBytes: 8 * 1024 * 1024 },
    "image/gif": { type: "image", extension: "gif", maxBytes: 8 * 1024 * 1024 },
    "audio/webm": { type: "audio", extension: "webm", maxBytes: 12 * 1024 * 1024 },
    "audio/ogg": { type: "audio", extension: "ogg", maxBytes: 12 * 1024 * 1024 },
    "audio/mp4": { type: "audio", extension: "m4a", maxBytes: 12 * 1024 * 1024 },
    "audio/mpeg": { type: "audio", extension: "mp3", maxBytes: 12 * 1024 * 1024 },
    "audio/wav": { type: "audio", extension: "wav", maxBytes: 12 * 1024 * 1024 },
    "audio/x-wav": { type: "audio", extension: "wav", maxBytes: 12 * 1024 * 1024 },
    "audio/aac": { type: "audio", extension: "aac", maxBytes: 12 * 1024 * 1024 },
  };
  return { mimeType, details: allowed[mimeType] };
}

app.get("/requests/:id/messages", async (c) => {
  const user = requireUser(c.get("user"));
  const requestId = resourceId.parse(c.req.param("id"));
  const [request] = await db.select({ id: customRequests.id, status: customRequests.status }).from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.userId, user.id))).limit(1);
  if (!request) return c.json({ error: "Custom request not found" }, 404);
  if (request.status !== "accepted") return c.json({ error: "Chat is only available while the request is accepted" }, 409);
  const rows = await db.select().from(customRequestMessages)
    .where(eq(customRequestMessages.requestId, requestId)).orderBy(customRequestMessages.createdAt);
  return c.json({ messages: rows.map((row) => serializeChatMessage(row, new URL(c.req.url).origin, "customer")) });
});

app.post("/requests/:id/messages/read", async (c) => {
  const user = requireUser(c.get("user"));
  const requestId = resourceId.parse(c.req.param("id"));
  const [request] = await db.select({ id: customRequests.id, status: customRequests.status }).from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.userId, user.id))).limit(1);
  if (!request) return c.json({ error: "Custom request not found" }, 404);
  if (request.status !== "accepted") return c.json({ error: "Chat is only available while the request is accepted" }, 409);
  const readAt = new Date();
  await db.update(customRequestMessages).set({ readAt })
    .where(and(eq(customRequestMessages.requestId, requestId), eq(customRequestMessages.senderRole, "rider"), isNull(customRequestMessages.readAt)));
  return c.json({ ok: true, readAt: readAt.toISOString() });
});

app.get("/requests/:id/messages/:messageId/media", async (c) => {
  const user = requireUser(c.get("user"));
  const requestId = resourceId.parse(c.req.param("id"));
  const [request] = await db.select({ id: customRequests.id, status: customRequests.status })
    .from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.userId, user.id))).limit(1);
  if (!request || request.status !== "accepted") return c.json({ error: "Chat media not found" }, 404);
  const [message] = await db.select().from(customRequestMessages)
    .where(and(eq(customRequestMessages.id, resourceId.parse(c.req.param("messageId"))), eq(customRequestMessages.requestId, requestId))).limit(1);
  if (!message?.mediaObjectKey) return c.json({ error: "Chat media not found" }, 404);
  try {
    const media = await getChatMedia(message.mediaObjectKey);
    return new Response(media.bytes, { headers: {
      "Content-Type": message.mediaContentType ?? media.contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    console.error("[chat-media] customer download failed");
    return c.json({ error: "Chat media could not be loaded" }, 502);
  }
});

app.post("/requests/:id/messages/media", async (c) => {
  const user = requireUser(c.get("user"));
  const requestId = resourceId.parse(c.req.param("id"));
  const [request] = await db.select().from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.userId, user.id))).limit(1);
  if (!request) return c.json({ error: "Custom request not found" }, 404);
  if (request.status !== "accepted" || !request.assignedRiderPhone) {
    return c.json({ error: "Chat opens after a rider accepts your request" }, 409);
  }
  if (!isChatMediaConfigured()) return c.json({ error: "Chat media storage is not configured" }, 503);
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return c.json({ error: "Choose an image or voice recording" }, 400);
  const { mimeType, details } = chatMediaDetails(file);
  if (!details) return c.json({ error: "Unsupported media format" }, 415);
  if (file.size < 1 || file.size > details.maxBytes) {
    return c.json({ error: details.type === "image" ? "Images must be 8 MB or smaller" : "Voice messages must be 12 MB or smaller" }, 413);
  }
  const durationRaw = Number(form.get("durationSeconds") ?? 0);
  const durationSeconds = details.type === "audio" && Number.isFinite(durationRaw)
    ? Math.max(0, Math.min(120, Math.round(durationRaw))) : null;
  const fileName = `custom-request-${requestId}-${randomToken()}.${details.extension}`;
  let mediaFileId: string;
  try {
    mediaFileId = await uploadChatMedia(fileName, mimeType, new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    console.error("[chat-media] customer upload failed");
    return c.json({ error: "Could not upload media. Try again." }, 502);
  }
  const [created] = await db.insert(customRequestMessages).values({
    requestId, senderRole: "customer", senderId: user.id, message: "",
    mediaType: details.type, mediaObjectKey: mediaFileId, mediaContentType: mimeType,
    mediaSizeBytes: file.size, durationSeconds,
  }).returning();
  const [assignedRider] = await db.select({ id: riders.id })
    .from(riders).where(eq(riders.phone, request.assignedRiderPhone!)).limit(1);
  if (assignedRider) {
    await sendPushToActor("rider", assignedRider.id, { title: "New customer message", body: "A customer sent you a message about their custom request.", url: "/", tag: "omino-rider-chat" }).catch(() => console.warn("[web-push] rider chat alert failed"));
    await sendFcmToActor("rider", assignedRider.id, "New customer message", "A customer sent you a message about their custom request.", { type: "chat", requestId, url: "/" }).catch(() => console.warn("[fcm] rider chat alert failed"));
  }
  return c.json({ message: serializeChatMessage(created, new URL(c.req.url).origin, "customer") }, 201);
});

app.post("/requests/:id/messages", async (c) => {
  const user = requireUser(c.get("user"));
  const requestId = resourceId.parse(c.req.param("id"));
  const payload = await c.req.json().catch(() => ({})) as { message?: unknown };
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  if (!message || message.length > 2000) return c.json({ error: "Message must be between 1 and 2000 characters" }, 400);
  const [request] = await db.select().from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.userId, user.id))).limit(1);
  if (!request) return c.json({ error: "Custom request not found" }, 404);
  if (request.status !== "accepted" || !request.assignedRiderPhone) {
    return c.json({ error: "Chat opens after a rider accepts your request" }, 409);
  }
  const [created] = await db.insert(customRequestMessages).values({
    requestId, senderRole: "customer", senderId: user.id, message,
  }).returning();
  const [assignedRider] = await db.select({ id: riders.id })
    .from(riders).where(eq(riders.phone, request.assignedRiderPhone!)).limit(1);
  if (assignedRider) {
    await sendPushToActor("rider", assignedRider.id, { title: "New customer message", body: "A customer sent you a photo or voice message.", url: "/", tag: "omino-rider-chat" }).catch(() => console.warn("[web-push] rider chat alert failed"));
    await sendFcmToActor("rider", assignedRider.id, "New customer message", "A customer sent you a photo or voice message.", { type: "chat", requestId, url: "/" }).catch(() => console.warn("[fcm] rider chat alert failed"));
  }
  return c.json({ message: { ...created, createdAt: created.createdAt.toISOString() } }, 201);
});

app.get("/rider/requests/:id/messages", async (c) => {
  const rider = await requireRider(c);
  const requestId = resourceId.parse(c.req.param("id"));
  const [request] = await db.select({ id: customRequests.id, status: customRequests.status }).from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.assignedRiderPhone, rider.phone))).limit(1);
  if (!request) return c.json({ error: "Assigned custom request not found" }, 404);
  if (request.status !== "accepted") return c.json({ error: "Chat is only available while the request is accepted" }, 409);
  const rows = await db.select().from(customRequestMessages)
    .where(eq(customRequestMessages.requestId, requestId)).orderBy(customRequestMessages.createdAt);
  return c.json({ messages: rows.map((row) => serializeChatMessage(row, new URL(c.req.url).origin, "rider")) });
});

app.post("/rider/requests/:id/messages/read", async (c) => {
  const rider = await requireRider(c);
  const requestId = resourceId.parse(c.req.param("id"));
  const [request] = await db.select({ id: customRequests.id, status: customRequests.status }).from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.assignedRiderPhone, rider.phone))).limit(1);
  if (!request) return c.json({ error: "Assigned custom request not found" }, 404);
  if (request.status !== "accepted") return c.json({ error: "Chat is only available while the request is accepted" }, 409);
  const readAt = new Date();
  await db.update(customRequestMessages).set({ readAt })
    .where(and(eq(customRequestMessages.requestId, requestId), eq(customRequestMessages.senderRole, "customer"), isNull(customRequestMessages.readAt)));
  return c.json({ ok: true, readAt: readAt.toISOString() });
});

app.get("/rider/requests/:id/messages/:messageId/media", async (c) => {
  const rider = await requireRider(c);
  const requestId = resourceId.parse(c.req.param("id"));
  const [request] = await db.select({ id: customRequests.id, status: customRequests.status })
    .from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.assignedRiderPhone, rider.phone))).limit(1);
  if (!request || request.status !== "accepted") return c.json({ error: "Chat media not found" }, 404);
  const [message] = await db.select().from(customRequestMessages)
    .where(and(eq(customRequestMessages.id, resourceId.parse(c.req.param("messageId"))), eq(customRequestMessages.requestId, requestId))).limit(1);
  if (!message?.mediaObjectKey) return c.json({ error: "Chat media not found" }, 404);
  try {
    const media = await getChatMedia(message.mediaObjectKey);
    return new Response(media.bytes, { headers: {
      "Content-Type": message.mediaContentType ?? media.contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    console.error("[chat-media] rider download failed");
    return c.json({ error: "Chat media could not be loaded" }, 502);
  }
});

app.post("/rider/requests/:id/messages/media", async (c) => {
  const rider = await requireRider(c);
  const requestId = resourceId.parse(c.req.param("id"));
  const [request] = await db.select().from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.assignedRiderPhone, rider.phone))).limit(1);
  if (!request) return c.json({ error: "Assigned custom request not found" }, 404);
  if (request.status !== "accepted") return c.json({ error: "Chat is only available while the request is accepted" }, 409);
  if (!isChatMediaConfigured()) return c.json({ error: "Chat media storage is not configured" }, 503);
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return c.json({ error: "Choose an image or voice recording" }, 400);
  const { mimeType, details } = chatMediaDetails(file);
  if (!details) return c.json({ error: "Unsupported media format" }, 415);
  if (file.size < 1 || file.size > details.maxBytes) {
    return c.json({ error: details.type === "image" ? "Images must be 8 MB or smaller" : "Voice messages must be 12 MB or smaller" }, 413);
  }
  const durationRaw = Number(form.get("durationSeconds") ?? 0);
  const durationSeconds = details.type === "audio" && Number.isFinite(durationRaw)
    ? Math.max(0, Math.min(120, Math.round(durationRaw))) : null;
  const fileName = `custom-request-${requestId}-${randomToken()}.${details.extension}`;
  let mediaFileId: string;
  try {
    mediaFileId = await uploadChatMedia(fileName, mimeType, new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    console.error("[chat-media] rider upload failed");
    return c.json({ error: "Could not upload media. Try again." }, 502);
  }
  const [created] = await db.insert(customRequestMessages).values({
    requestId, senderRole: "rider", senderId: rider.id, message: "",
    mediaType: details.type, mediaObjectKey: mediaFileId, mediaContentType: mimeType,
    mediaSizeBytes: file.size, durationSeconds,
  }).returning();
  if (request.userId) await pushNotificationSafely({
    userId: request.userId,
    title: details.type === "image" ? "Photo from your rider" : "Voice message from your rider",
    body: details.type === "image" ? "Your rider sent a photo." : "Your rider sent a voice message.",
    type: "order",
  });
  return c.json({ message: serializeChatMessage(created, new URL(c.req.url).origin, "rider") }, 201);
});

app.post("/rider/requests/:id/messages", async (c) => {
  const rider = await requireRider(c);
  const requestId = resourceId.parse(c.req.param("id"));
  const payload = await c.req.json().catch(() => ({})) as { message?: unknown };
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  if (!message || message.length > 2000) return c.json({ error: "Message must be between 1 and 2000 characters" }, 400);
  const [request] = await db.select().from(customRequests)
    .where(and(eq(customRequests.id, requestId), eq(customRequests.assignedRiderPhone, rider.phone))).limit(1);
  if (!request) return c.json({ error: "Assigned custom request not found" }, 404);
  if (request.status !== "accepted") return c.json({ error: "Chat is only available while the request is accepted" }, 409);
  const [created] = await db.insert(customRequestMessages).values({
    requestId, senderRole: "rider", senderId: rider.id, message,
  }).returning();
  if (request.userId) await pushNotificationSafely({
    userId: request.userId, title: "New message from your rider",
    body: message.slice(0, 120), type: "order",
  });
  return c.json({ message: { ...created, createdAt: created.createdAt.toISOString() } }, 201);
});

app.patch("/rider/requests/:id/complete", async (c) => {
  const rider = await requireRider(c);
  const id = resourceId.parse(c.req.param("id"));
  const [updated] = await db.update(customRequests).set({ status: "completed" })
    .where(and(eq(customRequests.id, id), eq(customRequests.status, "accepted"), eq(customRequests.assignedRiderPhone, rider.phone)))
    .returning();
  if (!updated) {
    const [existing] = await db.select({ id: customRequests.id, status: customRequests.status })
      .from(customRequests)
      .where(and(eq(customRequests.id, id), eq(customRequests.assignedRiderPhone, rider.phone)))
      .limit(1);
    if (!existing) return c.json({ error: "Assigned request not found" }, 404);
    return c.json({ error: "Request is no longer active or was already completed" }, 409);
  }
  if (updated.userId) {
    await pushNotificationSafely({
      userId: updated.userId,
      title: "Custom Request Completed",
      body: `Your custom request has been delivered by ${updated.assignedRiderName ?? rider.name}.`,
      type: "order",
    });
  }
  return c.json({ request: serializeCustomRequest(updated) });
});

app.get("/admin/riders", async (c) => {
  await requireAdmin(c, "riders:read");
  const rows = await db.select().from(riders).where(eq(riders.archived,false)).orderBy(desc(riders.createdAt));
  return c.json({
    riders: rows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      vehicle: r.vehicle,
      pincode: r.pincode,
      rating: r.rating,
      paused:r.paused, isActive: r.isActive,
      isOnline: r.isOnline,
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

app.post("/admin/riders", async (c) => {
  await requireAdmin(c, "riders:write");
  const body = adminRiderCreateSchema.parse(await c.req.json());
  const [created] = await db.insert(riders).values({ name: body.name, phone: body.phone, email: body.email, passwordHash: await hashPassword(body.password), vehicle: body.vehicle, pincode: body.pincode, isActive: true }).returning();
  return c.json({ rider: { id: created.id, name: created.name, phone: created.phone, email: created.email, vehicle: created.vehicle, pincode: created.pincode, rating: created.rating, isActive: created.isActive, isOnline: created.isOnline, createdAt: created.createdAt.toISOString() } });
});
app.post("/admin/riders/bulk", async (c) => {
  await requireAdmin(c, "riders:write");
  const body = adminBulkRidersSchema.parse(await c.req.json());
  const inserted = await db
    .insert(riders)
    .values(
      body.riders.map((r) => ({
        name: r.name,
        phone: r.phone,
        vehicle: r.vehicle,
        pincode: r.pincode,
        isActive: true,
      })),
    )
    .returning();
  return c.json({ createdCount: inserted.length });
});

// Archive accounts without breaking historical invoices and order references.
async function changePartner(kind:"riders"|"merchants",id:string,state:string){
  const active=state==="activate"||state==="pause";
  const changes={paused:state==="pause",archived:state==="delete",isActive:active};
  await db.transaction(async tx=>{
    const table=kind==="riders"?riders:merchants;
    const [partner]=await tx.select({id:table.id}).from(table).where(and(eq(table.id,id),eq(table.archived,false))).for("update");
    if(!partner)throw Object.assign(new Error("Partner not found"),{status:404});
    if(!active){
      const open=kind==="riders"
        ? await tx.select({id:orders.id}).from(orders).where(and(eq(orders.assignedRiderId,id),isNull(orders.cancelledAt),sql`coalesce(${orders.statusOverride},'placed') not in ('delivered','cancelled')`)).limit(1)
        : await tx.select({id:orders.id}).from(merchantOrderFulfillments).innerJoin(orders,eq(orders.id,merchantOrderFulfillments.orderId)).where(and(eq(merchantOrderFulfillments.merchantId,id),eq(merchantOrderFulfillments.status,"pending"),isNull(orders.cancelledAt))).limit(1);
      if(open.length)throw Object.assign(new Error("Finish or reassign open orders first."),{status:409});
      if(kind==="riders")await tx.delete(riderSessions).where(eq(riderSessions.riderId,id));
      else await tx.delete(merchantSessions).where(eq(merchantSessions.merchantId,id));
    }
    if(kind==="riders")await tx.update(riders).set({...changes,...(!active?{isOnline:false}:{})}).where(eq(riders.id,id));
    else await tx.update(merchants).set(changes).where(eq(merchants.id,id));
  });
}
for(const kind of ["riders","merchants"] as const){
  const permission=kind==="riders"?"riders:write":"partners:write";
  app.patch(`/admin/${kind}/:id`,async c=>{
    await requireAdmin(c,permission);
    const body=await c.req.json();
    const state=z.enum(["pause","activate","deactivate"]).parse(body.state??(typeof body.isActive==="boolean"?(body.isActive?"activate":"deactivate"):undefined));
    await changePartner(kind,resourceId.parse(c.req.param("id")),state);
    return c.json({ok:true});
  });
  app.delete(`/admin/${kind}/:id`,async c=>{
    await requireAdmin(c,permission);
    await changePartner(kind,resourceId.parse(c.req.param("id")),"delete");
    return c.json({ok:true});
  });
}

app.patch("/admin/orders/:id/assign-rider", async (c) => {
  await requireAdmin(c, "orders:write");
  const orderId = resourceId.parse(c.req.param("id"));
  const body = adminAssignRiderSchema.parse(await c.req.json());
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!order) return c.json({ error: "Order not found" }, 404);

  const currentStatus = statusFromAge(
    order.createdAt,
    new Date(),
    order.cancelledAt,
    order.statusOverride,
  );
  if (currentStatus !== "placed" && currentStatus !== "packing") {
    return c.json({ error: "Riders can only be assigned before delivery starts" }, 409);
  }

  if (body.riderId) {
    const [rider] = await db
      .select()
      .from(riders)
      .where(and(eq(riders.id, body.riderId), and(eq(riders.paused,false),eq(riders.isActive, true))))
      .limit(1);
    if (!rider) return c.json({ error: "Active rider not found" }, 404);
    const [destination] = await db.select({ pincode: addresses.pincode, point:addresses.deliveryPoint })
      .from(orders)
      .innerJoin(addresses, eq(orders.addressId, addresses.id))
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!destination || (rider.pincode !== destination.pincode &&
      !(destination.point && (await coverage(destination.pincode,destination.point)).area?.pincode === rider.pincode))) {
      return c.json({ error: "Rider is not assigned to this delivery area" }, 409);
    }
  }

  const statusCondition = order.statusOverride === null
    ? isNull(orders.statusOverride)
    : eq(orders.statusOverride, order.statusOverride);
  const [updated] = await db
    .update(orders)
    .set({
      assignedRiderId: body.riderId,
      riderLat: null,
      riderLng: null,
      ...(body.riderId && currentStatus === "placed" ? { statusOverride: "packing" } : {}),
    })
    .where(and(eq(orders.id, orderId), isNull(orders.cancelledAt), statusCondition))
    .returning({ id: orders.id });
  if (!updated) {
    return c.json({ error: "Order changed while assigning rider. Refresh and try again." }, 409);
  }
  if (body.riderId) {
    await sendPushToActor("rider", body.riderId, { title: "New delivery assigned", body: "A delivery is waiting in your Rider app.", url: "/", tag: "omino-new-delivery" }).catch(() => console.warn("[web-push] rider assignment alert failed"));
    await sendFcmToActor("rider", body.riderId, "New delivery assigned", "A delivery is waiting in your Rider app.", { type: "order", orderId, url: "/" }).catch(() => console.warn("[fcm] rider assignment alert failed"));
  }

  return c.json({ order: await serializeOrder(orderId) });
});

app.notFound((c) => c.json({ error: "Not found" }, 404));

const port = Number(process.env.PORT ?? process.env.API_PORT ?? 4000);
if (process.env.NODE_ENV !== "test") {
  // Keep Kakinada as the only active launch service area.
  void (async () => {
    try {
      await db
        .delete(serviceAreas)
        .where(sql`pincode <> '533001'`);

      await db
        .insert(serviceAreas)
        .values({
          pincode: "533001",
          city: "Kakinada",
          storeName: "OMINO Kakinada",
          etaMinutes: 10,
        })
        .onConflictDoUpdate({
          target: serviceAreas.pincode,
          set: {
            city: "Kakinada",
            storeName: "OMINO Kakinada Hub",
            etaMinutes: 10,
          },
        });

      serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () => {
        console.log(`OMINO API listening on http://0.0.0.0:${port} (LAN access enabled)`);
      });
    } catch (error) {
      console.error("Failed to initialize OMINO service areas:");
      process.exitCode = 1;
    }
  })();
}

export default app;
