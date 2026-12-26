import "./lib/catalog-cache.test";
import { serviceAreas, shopRevisions } from "./db/schema";
import { defaultShop,localEnd,parseEnd,countdown,shopShelves } from "@omino/shared";
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { eq, or } from "drizzle-orm";
import { calculateBill, deliveryDirections } from "@omino/shared";
import { db, sql } from "./db/client";
import {
  addresses,
  adminAccounts,
  checkoutPricingEvents,
  pricingConfigHistory,
  categories,
  banners,
  partnerApplications,
  adminSessions,
  cartItems,
  carts,
  customRequests,
  emailChallenges,
  passwordResetTokens,
  inventory,
  inventoryMovements,
  merchants,
  merchantSessions,
  notifications,
  orderItems,
  orders,
  otpChallenges,
  productReviews,
  products,
  riders,
  riderAuthChallenges,
  riderSessions,
  sessions,
  supportClaims,
  users,
} from "./db/schema";
import app from "./index";
import { takeAttempt } from "./lib/auth-limit";
import { authRateLimits } from "./db/schema";
import { connectionSettings } from "./db/connection";
import { hashPassword, hashValue } from "./lib/crypto";
import { statusFromAge, trackingFromOrder } from "./lib/status";


describe("partner password recovery", () => {
  for (const role of ["merchant", "rider"] as const) {
    it(`${role} does not disclose unknown accounts or accept invalid reset codes`, async () => {
      const email = `nonexistent-reset-${role}@example.invalid`;
      const forgot = await app.request(`/${role}/auth/password/forgot`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      assert.equal(forgot.status, 200);
      const message = await forgot.json() as { message: string };
      assert.match(message.message, /spam or junk/i);
      const reset = await app.request(`/${role}/auth/password/reset`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code: "000000", password: "NewStrongPassword123!" }),
      });
      assert.equal(reset.status, 400);
    });
  }
});

after(async () => {
  try {
  const [testUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.phone, "9876543211"))
    .limit(1);
  if (testUser) {
    const userOrders = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.userId, testUser.id));
    for (const o of userOrders) {
      await db.delete(supportClaims).where(eq(supportClaims.orderId, o.id));
      await db.delete(orderItems).where(eq(orderItems.orderId, o.id));
    }
    await db.delete(orders).where(eq(orders.userId, testUser.id));
    await db.delete(productReviews).where(eq(productReviews.userId, testUser.id));
    await db.delete(customRequests).where(eq(customRequests.userId, testUser.id));
    await db.delete(notifications).where(eq(notifications.userId, testUser.id));
    const userCarts = await db
      .select({ id: carts.id })
      .from(carts)
      .where(eq(carts.userId, testUser.id));
    for (const c of userCarts) {
      await db.delete(cartItems).where(eq(cartItems.cartId, c.id));
    }
    await db.delete(carts).where(eq(carts.userId, testUser.id));
    await db.delete(addresses).where(eq(addresses.userId, testUser.id));
    await db.delete(sessions).where(eq(sessions.userId, testUser.id));
    await db.delete(users).where(eq(users.id, testUser.id));
  }
  const [emailTestUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, "customer@example.com"))
    .limit(1);
  if (emailTestUser) {
    const emailOrders = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.userId, emailTestUser.id));
    for (const order of emailOrders) {
      await db.delete(supportClaims).where(eq(supportClaims.orderId, order.id));
      await db.delete(orderItems).where(eq(orderItems.orderId, order.id));
    }
    await db.delete(orders).where(eq(orders.userId, emailTestUser.id));
    const emailCarts = await db.select({ id: carts.id }).from(carts).where(eq(carts.userId, emailTestUser.id));
    for (const cart of emailCarts) await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await db.delete(carts).where(eq(carts.userId, emailTestUser.id));
    await db.delete(customRequests).where(eq(customRequests.userId, emailTestUser.id));
    await db.delete(productReviews).where(eq(productReviews.userId, emailTestUser.id));
    await db.delete(notifications).where(eq(notifications.userId, emailTestUser.id));
    await db.delete(addresses).where(eq(addresses.userId, emailTestUser.id));
    await db.delete(sessions).where(eq(sessions.userId, emailTestUser.id));
    await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, emailTestUser.id));
    await db.delete(users).where(eq(users.id, emailTestUser.id));
  }
  await db.delete(emailChallenges).where(eq(emailChallenges.email, "legacy-customer@example.com"));
  await db.delete(otpChallenges).where(eq(otpChallenges.phone, "9876509876"));
  const [legacyTestUser] = await db.select({ id: users.id }).from(users).where(eq(users.email, "legacy-customer@example.com")).limit(1);
  if (legacyTestUser) {
    const legacyCarts = await db.select({ id: carts.id }).from(carts).where(eq(carts.userId, legacyTestUser.id));
    for (const cart of legacyCarts) await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await db.delete(carts).where(eq(carts.userId, legacyTestUser.id));
    await db.delete(customRequests).where(eq(customRequests.userId, legacyTestUser.id));
    await db.delete(productReviews).where(eq(productReviews.userId, legacyTestUser.id));
    await db.delete(notifications).where(eq(notifications.userId, legacyTestUser.id));
    await db.delete(addresses).where(eq(addresses.userId, legacyTestUser.id));
    await db.delete(sessions).where(eq(sessions.userId, legacyTestUser.id));
    await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, legacyTestUser.id));
    await db.delete(users).where(eq(users.id, legacyTestUser.id));
  }
  await db.delete(emailChallenges).where(eq(emailChallenges.email, "customer@example.com"));
  await db.delete(otpChallenges).where(eq(otpChallenges.phone, "9876543211"));
  await db.delete(notifications).where(eq(notifications.title, "Test Broadcast"));
  await db.delete(riders).where(eq(riders.name, "Bulk Rider 1"));
  const bulkProds = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.name, "Bulk Test Apple"));
  for (const p of bulkProds) {
    await db.delete(inventoryMovements).where(eq(inventoryMovements.productId, p.id));
    await db.delete(inventory).where(eq(inventory.productId, p.id));
    await db.delete(products).where(eq(products.id, p.id));
  }
  const riderTestProducts = await db
    .select({ id: products.id })
    .from(products)
    .where(or(
      eq(products.name, "Rider Lifecycle Test Product"),
      eq(products.name, "Rider Lifecycle Test Product Two"),
    ));
  for (const p of riderTestProducts) {
    await db.delete(inventoryMovements).where(eq(inventoryMovements.productId, p.id));
    await db.delete(inventory).where(eq(inventory.productId, p.id));
    await db.delete(products).where(eq(products.id, p.id));
  }
  const testMerchants = await db.select({ id: merchants.id })
    .from(merchants).where(or(
      eq(merchants.name, "Rider Lifecycle Merchant"),
      eq(merchants.name, "Rider Lifecycle Merchant Two"),
    ));
  for (const merchant of testMerchants) {
    await db.delete(merchantSessions).where(eq(merchantSessions.merchantId, merchant.id));
    await db.delete(merchants).where(eq(merchants.id, merchant.id));
  }
  } finally {
    // Never leave postgres-js sockets open when cleanup itself fails.
    await sql.end({ timeout: 5 });
  }
});

describe("security defaults", () => {
  it("enforces the same sliding window across concurrent database clients", async () => {
    const key = "test-login:" + crypto.randomUUID();
    const digest = hashValue("auth-limit:" + key);
    try {
      const attempts = await Promise.all(Array.from({ length: 8 }, () => takeAttempt(key, 3, 60000)));
      assert.equal(attempts.filter(Boolean).length, 3);
      await db.update(authRateLimits).set({ hits: [new Date(), new Date(), new Date(0)] })
        .where(eq(authRateLimits.bucketHash, digest));
      assert.equal(await takeAttempt(key, 3, 60000), true);
      assert.equal(await takeAttempt(key, 3, 60000), false);
    } finally {
      await db.delete(authRateLimits).where(eq(authRateLimits.bucketHash, digest));
    }
  });

  it("keeps Capacitor and native access while excluding unknown browser origins", async () => {
    const native = await app.request("/health");
    assert.equal(native.status, 200);
    const allowed = await app.request("/health", { headers: { Origin: "capacitor://localhost" } });
    assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "capacitor://localhost");
    for (const origin of ["null", "https://unlisted.invalid"]) {
      const denied = await app.request("/health", { headers: { Origin: origin } });
      assert.ok(!denied.headers.get("Access-Control-Allow-Origin"));
    }
  });

  it("requires verified database TLS in production and on Neon", () => {
    const settings = connectionSettings("postgres://db.example/omino?sslmode=disable&ssl=false", true);
    assert.equal(settings.ssl?.rejectUnauthorized, true);
    assert.equal(settings.ssl?.servername, "db.example");
    assert.equal(new URL(settings.url).search, "");
    assert.equal(connectionSettings("postgres://example.neon.tech/db", false).ssl?.rejectUnauthorized, true);
    assert.equal(connectionSettings("postgres://localhost/db", false).ssl, undefined);
    assert.throws(() => connectionSettings(undefined, true));
  });

  it("rejects oversized login requests and prevents caching the response", async () => {
    const body = "x".repeat(65537);
    const response = await app.request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": String(body.length) },
      body,
    });
    assert.equal(response.status, 413);
    assert.match(response.headers.get("Cache-Control") ?? "", /no-store/);
  });
});

describe("pricing & status helpers", () => {
  it("calculates empty, small-cart, standard, and free-delivery bills", () => {
    assert.equal(calculateBill(0).grandTotalPaise, 0);

    const small = calculateBill(5000);
    assert.equal(small.smallCartFeePaise, 2000);
    assert.equal(small.deliveryFeePaise, 2500);
    assert.equal(small.handlingFeePaise, 600);
    assert.equal(small.grandTotalPaise, 10100);

    const mid = calculateBill(15000);
    assert.equal(mid.smallCartFeePaise, 0);
    assert.equal(mid.deliveryFeePaise, 2500);
    assert.equal(mid.grandTotalPaise, 18100);

    const free = calculateBill(20000);
    assert.equal(free.deliveryFeePaise, 0);
    assert.equal(free.grandTotalPaise, 20600);

    const passBill = calculateBill(20000, null, 0, true);
    assert.equal(passBill.deliveryFeePaise, 0);
    assert.equal(passBill.handlingFeePaise, 0);
    assert.equal(passBill.cashbackPaise, 0);
    assert.equal(passBill.grandTotalPaise, 20000);
  });

  it("does not advance or deliver orders merely because time has elapsed", () => {
    const now = new Date();
    assert.equal(statusFromAge(now, now), "placed");
    assert.equal(statusFromAge(new Date(now.getTime() - 25_000), now), "placed");
    assert.equal(statusFromAge(new Date(now.getTime() - 55_000), now), "placed");
    assert.equal(statusFromAge(new Date(now.getTime() - 95_000), now), "placed");
  });

  it("uses explicit operational status updates and cancellation", () => {
    const createdAt = new Date(Date.now() - 10 * 60_000);
    assert.equal(statusFromAge(createdAt, new Date(), null, "packing"), "packing");
    assert.equal(
      statusFromAge(createdAt, new Date(), null, "out_for_delivery"),
      "out_for_delivery",
    );
    assert.equal(statusFromAge(createdAt, new Date(), null, "delivered"), "delivered");
    assert.equal(statusFromAge(createdAt, new Date(), new Date(), "packing"), "cancelled");
  });
});

describe("OMINO API endpoints", () => {
  for (const role of ["merchant", "rider"] as const) {
    it(`requires admin approval before a new ${role} can sign in`, async () => {
      const email = `applicant-${role}-${Date.now()}@example.com`;
      const credentials = { email, password: "SamplePass123!" };
      const profile = {
        role, ...credentials, name: "Test Partner", phone: "9876500001",
        ...(role === "merchant" ? { address: "Market Road, 533001" } : { vehicle: "Bike 01", pincode: "533001" }),
      };
      const admin = { "X-Admin-Key": "omino-admin-2026" };
      const post = (path: string, body: object, authorized = false) => app.request(path, {
        method: "POST", headers: { "Content-Type": "application/json", ...(authorized ? admin : {}) },
        body: JSON.stringify(body),
      });
      const login = () => post(`/${role}/auth/login`, credentials);
      const apply = () => post("/partner-applications", profile);
      const pending = async () => {
        const res = await app.request("/admin/overview", { headers: admin });
        const { applications } = await res.json();
        const row = applications.find((item: { email: string }) => item.email === email);
        assert.ok(row);
        assert.equal("passwordHash" in row, false);
        return `/admin/partner-applications/${row.id}/review`;
      };
      try {
        assert.equal((await post("/partner-applications", { ...profile, isActive: true })).status, 400);
        assert.equal((await apply()).status, 202);
        assert.equal((await apply()).status, 409);
        assert.equal((await login()).status, 401);
        const first = await pending();
        assert.equal((await post(first, { decision: "approve" })).status, 401);
        assert.equal((await post(first, { decision: "reject" }, true)).status, 200);
        assert.equal((await login()).status, 401);
        assert.equal((await apply()).status, 202);
        const second = await pending();
        const approve = () => post(second, { decision: "approve" }, true);
        const results = await Promise.all([approve(), approve()]);
        assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
        assert.equal((await login()).status, 200);
        assert.equal((await apply()).status, 409);
      } finally {
        await db.delete(partnerApplications).where(eq(partnerApplications.email, email));
        if (role === "merchant") await db.delete(merchants).where(eq(merchants.email, email));
        else {
          const [rider] = await db.select().from(riders).where(eq(riders.email, email));
          if (rider) {
            await db.delete(riderSessions).where(eq(riderSessions.riderId, rider.id));
            await db.delete(riders).where(eq(riders.id, rider.id));
          }
        }
      }
    });
  }

  it("handles bad request data without creating carts for health checks", async () => {
    assert.equal((await app.request("/health")).headers.get("X-Cart-Id"), null);
    assert.equal((await app.request("/products/invalid")).status, 400);
    const response = await app.request("/cart", { headers: { "X-Cart-Id": "stale" } });
    assert.equal(response.status, 200);
    const cartId = response.headers.get("X-Cart-Id");
    assert.ok(cartId);
    try {
      const malformed = await app.request("/cart", {
        method: "POST",
        headers: { "X-Cart-Id": cartId, "Content-Type": "application/json" },
        body: "{",
      });
      assert.equal(malformed.status, 400);
    } finally {
      await db.delete(carts).where(eq(carts.id, cartId));
    }
  });

  it("serializes duplicate cart taps into one line", async () => {
    const [product] = await db.select({ id: products.id }).from(products).limit(1);
    const [cart] = await db.insert(carts).values({}).returning();
    try {
      const updates = await Promise.all(Array.from({ length: 5 }, () =>
        app.request("/cart", {
          method: "POST",
          headers: { "X-Cart-Id": cart.id, "Content-Type": "application/json" },
          body: JSON.stringify({ productId: product.id, quantity: 2 }),
        }),
      ));
      assert.ok(updates.every(res => res.status === 200));
      const rows = await db.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
      assert.deepEqual(rows.map(row => row.quantity), [2]);
    } finally {
      await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      await db.delete(carts).where(eq(carts.id, cart.id));
    }
  });

  it("uses pins or full addresses for directions and hides inactive GPS", () => {
    const address = { line1: "A & B", landmark: "Gate #2", city: "Kakinada", pincode: "533001" };
    const point = { lat: 16.98, lng: 82.24 };
    const url = new URL(deliveryDirections(address, { lat: 91, lng: 0 }, point));
    assert.equal(url.searchParams.get("destination"), "A & B, Gate #2, Kakinada, 533001, India");
    assert.equal(url.searchParams.get("origin"), "16.98,82.24");
    const pinned = new URL(deliveryDirections(address, point));
    assert.equal(pinned.searchParams.get("destination"), "16.98,82.24");
    assert.equal(pinned.searchParams.has("origin"), false);
    const now = new Date();
    const track = (status: string) => trackingFromOrder("id", address.city, address.pincode, now, now, null, status, point);
    assert.deepEqual(track("out_for_delivery").riderCoords, point);
    assert.equal(track("delivered").riderCoords, null);
    assert.equal(track("cancelled").riderCoords, null);
  });

  it("serves health, serviceability, and home catalog", async () => {
    const healthRes = await app.request("/health");
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { ok: true });

    const okSvc = await (
      await app.request("/serviceability?pincode=533001")
    ).json();
    assert.equal(okSvc.serviceable, true);

    const badSvc = await (
      await app.request("/serviceability?pincode=110001")
    ).json();
    assert.equal(badSvc.serviceable, false);

    const home = await (await app.request("/home?pincode=533001")).json();
    assert.ok(home.categories.length >= 8);
    assert.ok(Array.isArray(home.shelves));
    assert.ok(Array.isArray(home.combos));
    const breakfastCrate = home.combos.find((crate: { id: string }) => crate.id === "breakfast-crate");
    if (breakfastCrate) {
      const itemSellingTotal = breakfastCrate.items.reduce(
        (sum: number, item: { pricePaise: number }) => sum + item.pricePaise,
        0,
      );
      assert.ok(breakfastCrate.mrpPaise > itemSellingTotal);
      assert.ok(breakfastCrate.bundlePricePaise < breakfastCrate.mrpPaise);
    }
    assert.ok(home.storeName);

    const firstProd = home.shelves[0]?.products?.[0];
    if (firstProd) {
      const artRes = await app.request(firstProd.imageUrl);
      assert.equal(artRes.status, 200);
    }
  });

  it("restricts image writes and serves category and banner images without embedding them in home", async () => {
    const headers = { "Content-Type": "application/json", "X-Admin-Key": "omino-admin-2026" };
    const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
    const write = (path: string, body: object, method = "POST") =>
      app.request(path, { method, headers, body: JSON.stringify(body) });
    for (const resource of ["categories", "banners"] as const) {
      const path = "/admin/" + resource;
      const fields = resource === "categories" ? { name: "Image fixture" } : { title: "Image fixture", subtitle: "New" };
      assert.equal((await app.request(path, { method: "POST", body: JSON.stringify(fields) })).status, 401);
      assert.equal((await write(path, { ...fields, imageDataUrl: "data:image/png;base64,AAAA" })).status, 400);
      const res = await write(path, { ...fields, imageDataUrl });
      assert.equal(res.status, 200);
      const entity = (await res.json())[resource === "categories" ? "category" : "banner"];
      try {
        assert.ok(entity.imageUrl.startsWith("/catalog-images/" + resource + "/"));
        const image = await app.request(entity.imageUrl);
        assert.equal(image.headers.get("Content-Type"), "image/png");
        assert.equal(Buffer.from(await image.arrayBuffer()).toString("base64"), imageDataUrl.split(",")[1]);
        const home = await (await app.request("/home")).json();
        const item = home[resource].find((row: { id: string }) => row.id === entity.id);
        assert.equal(item.imageUrl, entity.imageUrl);
        assert.equal("imageDataUrl" in item, false);
        assert.equal((await write(path + "/" + entity.id, { imageDataUrl: null }, "PATCH")).status, 200);
        assert.equal((await app.request(entity.imageUrl)).status, 404);
      } finally {
        if (resource === "categories") await db.delete(categories).where(eq(categories.id, entity.id));
        else await db.delete(banners).where(eq(banners.id, entity.id));
      }
    }
  });

  it("preserves prices and promotions across edits and finds the updated listing", async () => {
    const home = await (await app.request("/home")).json();
    const headers = { "Content-Type": "application/json", "X-Admin-Key": "omino-admin-2026" };
    const created = await app.request("/admin/products", {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Catalog fixture", brand: "Testshop", unit: "1 pack",
        categoryId: home.categories[0].children?.[0]?.id ?? home.categories[0].id,
        pricePaise: 4995, mrpPaise: 5500, isBestseller: true, isDeal: false,
      }),
    });
    assert.equal(created.status, 200);
    const { product } = await created.json();
    const patch = (fields: object) => app.request(`/admin/products/${product.id}`, {
      method: "PATCH", headers, body: JSON.stringify(fields),
    });
    try {
      assert.equal((await patch({ mrpPaise: 4900 })).status, 400);
      assert.equal((await patch({ name: "   " })).status, 400);
      const updated = await patch({ name: "Fixture oats", unit: "375 g", brand: "Grainlab" });
      assert.equal(updated.status, 200);
      const result = await (await app.request("/search?q=375%20GRAINLAB%20oats")).json();
      const match = result.products.find((item: { id: string }) => item.id === product.id);
      assert.ok(match);
      assert.equal(match.pricePaise, 4995);
      assert.equal(match.mrpPaise, 5500);
      assert.equal(match.isBestseller, true);
      assert.equal(match.isDeal, false);
      const literal = await (await app.request("/search?q=grainlab%20%25")).json();
      assert.ok(!literal.products.some((item: { id: string }) => item.id === product.id));
    } finally {
      await db.delete(products).where(eq(products.id, product.id));
    }
  });

  it("stores new product photos only in Drive and does not overwrite legacy photos on failure", async (t) => {
    const home = await (await app.request("/home")).json();
    const headers = { "Content-Type": "application/json", "X-Admin-Key": "omino-admin-2026" };
    const name = "Drive migration fixture";
    const bulkName = "Bulk Drive migration fixture";
    const categoryId = home.categories[0].children?.[0]?.id ?? home.categories[0].id;
    const fields = { name, brand: "Drive tests", unit: "1 pack", categoryId, pricePaise: 4995, mrpPaise: 5500 };
    const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
    const write = (path: string, body: object, method = "POST") =>
      app.request(path, { method, headers, body: JSON.stringify(body) });
    const getRow = async (productName: string) => {
      const [row] = await db.select().from(products).where(eq(products.name, productName));
      return row;
    };
    const vars = ["GOOGLE_DRIVE_CLIENT_ID", "GOOGLE_DRIVE_CLIENT_SECRET", "GOOGLE_DRIVE_REFRESH_TOKEN", "GOOGLE_DRIVE_FOLDER_ID"];
    const saved = vars.map(key => process.env[key]);
    let oauthFailed = true;
    let uploadFailed = false;
    const privateError = "sensitive mock OAuth diagnostics";
    const fetchStub = t.mock.method(globalThis, "fetch", async (url: string, options?: RequestInit) => {
      assert.ok(options?.signal);
      if (url === "https://oauth2.googleapis.com/token") {
        return oauthFailed
          ? Response.json({ error_description: privateError }, { status: 400 })
          : Response.json({ access_token: "fake-token", expires_in: 1 });
      }
      assert.match(url, /^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\?/);
      return uploadFailed
        ? Response.json({ error: { message: privateError } }, { status: 403 })
        : Response.json({ id: "fake-drive-photo" });
    });
    try {
      for (const key of vars) delete process.env[key];
      const missing = await write("/admin/products", { ...fields, imageDataUrl });
      assert.equal(missing.status, 424);
      assert.match((await missing.json()).error, /connect google drive/i);
      assert.equal(fetchStub.mock.callCount(), 0);
      assert.equal(await getRow(name), undefined);
      assert.equal((await write("/admin/products", { ...fields, imageDataUrl: "data:image/png;base64,AAAA" })).status, 400);

      const noPhoto = await write("/admin/products", fields);
      assert.equal(noPhoto.status, 200);
      const { product } = await noPhoto.json();
      const productPath = "/admin/products/" + product.id;
      await db.update(products).set({ imageDataUrl }).where(eq(products.id, product.id));
      const legacy = await app.request("/products/" + product.id + "/image");
      assert.equal(legacy.status, 200);
      assert.equal(legacy.headers.get("Content-Type"), "image/png");
      assert.equal(Buffer.from(await legacy.arrayBuffer()).toString("base64"), imageDataUrl.split(",")[1]);
      assert.equal((await write(productPath, { description: "Legacy photo stays" }, "PATCH")).status, 200);
      assert.equal((await getRow(name))?.imageDataUrl, imageDataUrl);

      for (const key of vars) process.env[key] = "mock-config";
      const authFailure = await write(productPath, { imageDataUrl }, "PATCH");
      assert.equal(authFailure.status, 424);
      assert.doesNotMatch(await authFailure.text(), /sensitive mock/);
      assert.equal((await getRow(name))?.imageDataUrl, imageDataUrl);

      oauthFailed = false;
      uploadFailed = true;
      const createFailure = await write("/admin/products", { ...fields, name: bulkName, imageDataUrl });
      assert.equal(createFailure.status, 424);
      assert.doesNotMatch(await createFailure.text(), /sensitive mock/);
      assert.equal(await getRow(bulkName), undefined);

      const bulkFailure = await write("/admin/products/bulk", { items: [{ ...fields, name: bulkName, imageDataUrl }] });
      assert.equal(bulkFailure.status, 400);
      assert.match((await bulkFailure.json()).error, /single-product endpoint/i);
      assert.equal(await getRow(bulkName), undefined);

      uploadFailed = false;
      const createSuccess = await write("/admin/products", { ...fields, name: bulkName, imageDataUrl });
      assert.equal(createSuccess.status, 200);
      assert.equal((await getRow(bulkName))?.imageDataUrl, null);
      assert.equal((await getRow(bulkName))?.imageDriveFileId, "fake-drive-photo");

      assert.equal((await write(productPath, { imageDataUrl }, "PATCH")).status, 200);
      assert.equal((await getRow(name))?.imageDataUrl, null);
      assert.equal((await getRow(name))?.imageDriveFileId, "fake-drive-photo");
      for (const key of vars) delete process.env[key];
      assert.equal((await write(productPath, { imageDataUrl: null }, "PATCH")).status, 200);
      assert.equal((await getRow(name))?.imageDriveFileId, null);
      assert.equal((await app.request("/products/" + product.id + "/image")).status, 404);
    } finally {
      vars.forEach((key, index) => {
        if (saved[index] === undefined) delete process.env[key];
        else process.env[key] = saved[index];
      });
      await db.delete(products).where(or(eq(products.name, name), eq(products.name, bulkName)));
    }
  });

  it("supports email auth, profile update, address CRUD, and order lifecycle", async () => {
    const registerRes = await app.request("/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "customer@example.com", password: "StrongPass123!", name: "Customer" }),
    });
    assert.equal(registerRes.status, 201);
    const { devOtp } = (await registerRes.json()) as { devOtp: string };
    assert.match(devOtp, /^\d{6}$/);

    const verifyRes = await app.request("/auth/email/otp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "customer@example.com", code: devOtp }),
    });
    assert.equal(verifyRes.status, 200);
    const session = (await verifyRes.json()) as {
      token: string;
      cart: { id: string };
    };

    const guestResponse = await app.request("/cart", { headers: { "X-Cart-Id": session.cart.id } });
    const guestCart = (await guestResponse.json()).cart;
    assert.notEqual(guestCart.id, session.cart.id);
    assert.equal(guestCart.itemCount, 0);
    await db.delete(carts).where(eq(carts.id, guestCart.id));

    const loginRes = await app.request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "customer@example.com", password: "StrongPass123!" }),
    });
    assert.equal(loginRes.status, 200);
    const loginSession = await loginRes.json() as { token: string; user: { email: string } };
    assert.equal(loginSession.user.email, "customer@example.com");

    const wrongPasswordRes = await app.request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "customer@example.com", password: "WrongPassword123!" }),
    });
    assert.equal(wrongPasswordRes.status, 401);

    const legacyOtpRequest = await app.request("/auth/otp/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "9876509876" }),
    });
    assert.equal(legacyOtpRequest.status, 200);
    const legacyOtp = (await legacyOtpRequest.json()) as { devOtp: string };
    const legacyLogin = await app.request("/auth/otp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "9876509876", code: legacyOtp.devOtp }),
    });
    assert.equal(legacyLogin.status, 200);
    const legacySession = (await legacyLogin.json()) as { token: string; user: { id: string; phone: string } };
    const migrationRequest = await app.request("/auth/migrate/email/request", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${legacySession.token}` },
      body: JSON.stringify({ email: "legacy-customer@example.com" }),
    });
    assert.equal(migrationRequest.status, 200);
    const migrationOtp = (await migrationRequest.json()) as { devOtp: string };
    const migrationVerify = await app.request("/auth/migrate/email/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${legacySession.token}` },
      body: JSON.stringify({ email: "legacy-customer@example.com", code: migrationOtp.devOtp, password: "LegacyPass123!" }),
    });
    assert.equal(migrationVerify.status, 200);
    const migrated = (await migrationVerify.json()) as { user: { id: string; phone: string; email: string } };
    assert.equal(migrated.user.id, legacySession.user.id);
    assert.equal(migrated.user.phone, "9876509876");
    assert.equal(migrated.user.email, "legacy-customer@example.com");
    const migratedLogin = await app.request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "legacy-customer@example.com", password: "LegacyPass123!" }),
    });
    assert.equal(migratedLogin.status, 200);

    const replayedOtp = await app.request("/auth/email/otp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "customer@example.com", code: devOtp }),
    });
    assert.equal(replayedOtp.status, 401);

    const paymentConfig = await (await app.request("/payments/config")).json() as {
      availableMethods: string[];
      onlinePaymentsEnabled: boolean;
    };
    assert.deepEqual(paymentConfig.availableMethods, ["cod"]);
    assert.equal(paymentConfig.onlinePaymentsEnabled, false);

    const disabledGatewayOrder = await app.request("/payments/create-order", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amountPaise: 5000 }),
    });
    assert.equal(disabledGatewayOrder.status, 410);

    const disabledGatewayVerify = await app.request("/payments/verify", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(disabledGatewayVerify.status, 410);

    const queryTokenRes = await app.request(`/me?token=${encodeURIComponent(session.token)}`);
    assert.equal(queryTokenRes.status, 401);



    const mePatch = await app.request("/me", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({ name: "Aarav" }),
    });
    assert.equal(mePatch.status, 200);
    const meData = (await mePatch.json()) as { user: { name: string } };
    assert.equal(meData.user.name, "Aarav");

    const addrCreate = await app.request("/addresses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        label: "Home",
        line1: "123 4th Cross",
        pincode: "533001",
      }),
    });
    assert.equal(addrCreate.status, 200);
    const { address } = (await addrCreate.json()) as {
      address: { id: string };
    };

    const addrPatch = await app.request(`/addresses/${address.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        label: "Work",
        line1: "456 8th Main",
        pincode: "533001",
      }),
    });
    assert.equal(addrPatch.status, 200);
    const updatedAddr = (await addrPatch.json()) as {
      address: { label: string; pincode: string };
    };
    assert.equal(updatedAddr.address.label, "Work");
    assert.equal(updatedAddr.address.pincode, "533001");

    const unusedAddrRes = await app.request("/addresses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        label: "Temp",
        line1: "99 1st Cross",
        pincode: "533001",
      }),
    });
    assert.equal(unusedAddrRes.status, 200);
    const { address: tempAddr } = (await unusedAddrRes.json()) as {
      address: { id: string };
    };
    const delAddrRes = await app.request(`/addresses/${tempAddr.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.token}` },
    });
    assert.equal(delAddrRes.status, 200);

    const home = await (await app.request("/home")).json();
    let product = home.shelves[0]?.products?.[0];
    if (!product) {
      const catId = home.categories[0]?.children?.[0]?.id ?? home.categories[0]?.id;
      const createProdRes = await app.request("/admin/products", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": "omino-admin-2026",
        },
        body: JSON.stringify({
          name: "Bulk Test Apple",
          brand: "OMINO",
          unit: "500 g",
          emoji: "A",
          tint: "#ECFDF3",
          pricePaise: 9900,
          mrpPaise: 12000,
          categoryId: catId,
        }),
      });
      assert.equal(createProdRes.status, 200);
      product = ((await createProdRes.json()) as { product: { id: string } }).product;
    }
    const initialProductRes = await app.request(`/products/${product.id}`);
    assert.equal(initialProductRes.status, 200);
    const initialProductData = (await initialProductRes.json()) as { product: Record<string, unknown> };
    assert.equal("stock" in initialProductData.product, false);
    assert.equal("inStock" in initialProductData.product, false);

    const cartRes = await app.request("/cart", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
        "X-Cart-Id": session.cart.id,
      },
      body: JSON.stringify({ productId: product.id, quantity: 2 }),
    });
    assert.equal(cartRes.status, 200);

    const topupRes = await app.request("/wallet/topup", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({ amountPaise: 25000 }),
    });
    assert.equal(topupRes.status, 410);
    assert.equal((await app.request("/pass/subscribe",{
      method:"POST",headers:{Authorization:"Bearer "+session.token},
    })).status,410);

    const checkoutHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`,
      "X-Cart-Id": session.cart.id,
    };
    const quoted = await app.request("/cart/quote", {
      method: "POST", headers: checkoutHeaders, body: "{}",
    });
    assert.equal(quoted.status, 200);
    const { bill: confirmed } = await quoted.json() as { bill: { grandTotalPaise: number } };
    assert.ok(confirmed.grandTotalPaise > 0);
    for(const invalid of [{paymentMethod:"wallet"},{paymentMethod:"cod",gatewayPaymentId:"invalid"}]){
      assert.equal((await app.request("/orders",{
        method:"POST",headers:checkoutHeaders,body:JSON.stringify({addressId:address.id,...invalid})
      })).status,400);
    }
    assert.equal((await app.request("/orders",{
      method:"POST",headers:checkoutHeaders,body:JSON.stringify({addressId:address.id,paymentMethod:"cod",couponCode:"UNAVAILABLE"})
    })).status,409);
    const staleOrder = await app.request("/orders", {
      method: "POST", headers: checkoutHeaders,
      body: JSON.stringify({ addressId: address.id, paymentMethod: "cod", expectedTotalPaise: confirmed.grandTotalPaise + 1 }),
    });
    assert.equal(staleOrder.status, 409);
    const idempotencyKey = crypto.randomUUID();
    const checkoutPayload = { addressId: address.id, paymentMethod: "cod", expectedTotalPaise: confirmed.grandTotalPaise, idempotencyKey };
    const checkout = (payload = checkoutPayload, headers = checkoutHeaders) => app.request("/orders", {
      method: "POST", headers, body: JSON.stringify(payload),
    });
    // Scope this configuration change to the disposable local integration DB.
    if (process.env.DATABASE_URL?.includes("@127.0.0.1:54329/omino")) {
      const centre = {lat:16.989,lng:82.247};
      const zone = {...centre,name:"Central",radiusKm:1};
      const setZones = (zones:unknown) => app.request("/admin/delivery-zones",{
        method:"PUT",headers:{"Content-Type":"application/json","X-Admin-Key":"omino-admin-2026"},
        body:JSON.stringify(zones)
      });
      const probe = async (lat:number) => (await app.request("/serviceability",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...centre,lat})
      })).json();
      const patch = (deliveryPoint:unknown) => app.request("/addresses/"+address.id,{
        method:"PATCH",headers:checkoutHeaders,
        body:JSON.stringify({label:"Work",line1:"456 8th Main",pincode:"533001",deliveryPoint})
      });
      const [original] = await db.select().from(serviceAreas).where(eq(serviceAreas.pincode,"533001"));
      try {
        assert.equal((await app.request("/admin/delivery-zones",{method:"PUT",body:"[]"})).status,401);
        assert.equal((await setZones([{...zone,radiusKm:0}])).status,400);
        assert.equal((await setZones([zone,{...zone,name:"North",lat:17.05}])).status,200);
        assert.equal((await probe(16.997)).serviceable,true);
        assert.equal((await probe(16.999)).serviceable,false);
        assert.equal((await probe(17.05)).zoneName,"North");
        assert.equal((await (await app.request("/serviceability?pincode=533001")).json()).serviceable,false);
        assert.equal((await checkout()).status,400);
        assert.equal((await patch({...centre,lat:17.1})).status,400);
        assert.equal((await patch(centre)).status,200);
        assert.equal((await setZones([{...zone,lat:17.1}])).status,200);
        assert.equal((await checkout()).status,400);
      } finally {
        await db.update(serviceAreas).set({zones:original.zones}).where(eq(serviceAreas.id,original.id));
      }
    }
    const preconditionFailure = await checkout({ ...checkoutPayload, expectedTotalPaise: confirmed.grandTotalPaise + 1 });
    assert.equal(preconditionFailure.status, 409);
    const [created, concurrent] = await Promise.all([checkout(), checkout()]);
    assert.equal(created.status, 200);
    assert.equal(concurrent.status, 200);
    const originalResult = await created.clone().json();
    assert.deepEqual(await concurrent.json(), originalResult);
    const retry = await checkout();
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), originalResult);
    const conflict = await checkout({ ...checkoutPayload, expectedTotalPaise: confirmed.grandTotalPaise + 1 });
    assert.equal(conflict.status, 409);
    const history = await app.request("/orders", { headers: checkoutHeaders });
    assert.equal(history.status, 200);
    assert.equal((await history.json() as { orders: unknown[] }).orders.length, 1);

    const [differentCustomer] = await db.insert(users).values({ name: "Unrelated checkout customer" }).returning({ id: users.id });
    const otherToken = crypto.randomUUID();
    try {
      await db.insert(sessions).values({ userId: differentCustomer!.id, tokenHash: hashValue(otherToken), expiresAt: new Date(Date.now() + 60000) });
      const blocked = await checkout(checkoutPayload, { ...checkoutHeaders, Authorization: "Bearer " + otherToken });
      assert.equal(blocked.status, 404);
    } finally {
      await db.delete(sessions).where(eq(sessions.userId, differentCustomer!.id));
      await db.delete(carts).where(eq(carts.userId, differentCustomer!.id));
      await db.delete(users).where(eq(users.id, differentCustomer!.id));
    }
    const { order } = (await created.json()) as {
      order: {
        id: string;
        paymentStatus: string;
        tracking?: {
          progressPercent: number;
          rider: { name: string };
          riderCoords: { lat: number; lng: number } | null;
        };
      };
    };
    const soldOutProduct = await app.request(`/products/${product.id}`);
    assert.equal(soldOutProduct.status, 200);
    const soldOutData = await soldOutProduct.json() as { product: Record<string, unknown> };
    assert.equal("stock" in soldOutData.product, false);
    assert.ok(order.id);
    assert.equal(order.paymentStatus, "pending");
    assert.ok(order.tracking);
    assert.ok(order.tracking.progressPercent >= 14);
    assert.ok(order.tracking.rider.name.length > 0);
    // Coordinates must remain unavailable until a rider sends verified GPS data.
    assert.equal(order.tracking.riderCoords, null);

    const customerHeaders = { Authorization: `Bearer ${session.token}` };
    const customerLegacyList = await app.request("/orders", { headers: customerHeaders });
    assert.equal(customerLegacyList.status, 200);
    const customerLegacyBody = await customerLegacyList.json() as { orders: { id: string; address: { id: string }; items: unknown[] }[] };
    assert.deepEqual(Object.keys(customerLegacyBody), ["orders"]);
    assert.equal(customerLegacyBody.orders[0]?.id, order.id);
    assert.equal(customerLegacyBody.orders[0]?.address.id, address.id);
    assert.ok(customerLegacyBody.orders[0]?.items.length);

    const customerPage = await app.request("/orders?limit=1&offset=0", { headers: customerHeaders });
    assert.equal(customerPage.status, 200);
    const customerPageBody = await customerPage.json();
    assert.equal(customerPageBody.limit, 1);
    assert.equal(customerPageBody.offset, 0);
    assert.equal(customerPageBody.hasMore, customerLegacyBody.orders.length > 1);
    assert.deepEqual(customerPageBody.orders.map((entry: {id: string}) => entry.id), customerLegacyBody.orders.slice(0, 1).map((entry) => entry.id));
    const pastCustomerPage = await app.request("/orders?limit=1&offset=100", { headers: customerHeaders });
    assert.deepEqual(await pastCustomerPage.json(), { orders: [], limit: 1, offset: 100, hasMore: false });
    assert.equal((await app.request("/orders?limit=1")).status, 401);

    const gpsRes = await app.request(`/rider/orders/${order.id}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Rider-Key": "legacy-shared-key" },
      body: JSON.stringify({ lat: 12.9501, lng: 77.6402 }),
    });
    assert.equal(gpsRes.status, 401);

    const cancelResponses = await Promise.all([
      app.request(`/orders/${order.id}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
      }),
      app.request(`/orders/${order.id}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
      }),
    ]);
    assert.equal(cancelResponses.filter((response) => response.status === 200).length, 1);
    assert.equal(cancelResponses.filter((response) => response.status === 409).length, 1);
    const cancelRes = cancelResponses.find((response) => response.status === 200)!;
    const cancelled = (await cancelRes.json()) as {
      order: { status: string; paymentStatus: string };
    };
    assert.equal(cancelled.order.status, "cancelled");
    assert.equal(cancelled.order.paymentStatus, "pending");

    const restoredProduct = await app.request(`/products/${product.id}`);
    assert.equal(restoredProduct.status, 200);
    const restoredProductData = (await restoredProduct.json()) as {
      product: Record<string, unknown>;
    };
    assert.equal("stock" in restoredProductData.product, false);

    const adminUnauth = await app.request("/admin/overview");
    assert.equal(adminUnauth.status, 401);

    const adminOk = await app.request("/admin/overview", {
      headers: { "X-Admin-Key": "omino-admin-2026" },
    });
    assert.equal(adminOk.status, 200);
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const sharedKeyDenied = await app.request("/admin/overview", {
        headers: { "X-Admin-Key": "omino-admin-2026" },
      });
      assert.equal(sharedKeyDenied.status, 401);
    } finally {
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
    }
    const overview = (await adminOk.json()) as {
      stats: { totalProducts: number; totalOrders: number };
    };
    assert.ok(overview.stats.totalProducts >= 1);

    const firstOrderPage = await app.request("/admin/orders?limit=1&offset=0", {
      headers: { "X-Admin-Key": "omino-admin-2026" },
    });
    assert.equal(firstOrderPage.status, 200);
    const firstPagePayload = await firstOrderPage.json() as {
      orders: { id: string }[];
      total: number;
      limit: number;
      offset: number;
    };
    assert.equal(firstPagePayload.limit, 1);
    assert.equal(firstPagePayload.offset, 0);
    assert.equal(firstPagePayload.total, overview.stats.totalOrders);
    assert.ok(firstPagePayload.orders.length <= 1);

    const secondOrderPage = await app.request("/admin/orders?limit=1&offset=1", {
      headers: { "X-Admin-Key": "omino-admin-2026" },
    });
    assert.equal(secondOrderPage.status, 200);
    const secondPagePayload = await secondOrderPage.json() as {
      orders: { id: string }[];
      total: number;
      limit: number;
      offset: number;
    };
    assert.equal(secondPagePayload.offset, 1);
    assert.equal(secondPagePayload.total, firstPagePayload.total);
    if (firstPagePayload.total > 1) {
      assert.equal(secondPagePayload.orders.length, 1);
      assert.notEqual(secondPagePayload.orders[0]?.id, firstPagePayload.orders[0]?.id);
    }

    const cappedOrderPage = await app.request("/admin/orders?limit=500&offset=-5", {
      headers: { "X-Admin-Key": "omino-admin-2026" },
    });
    assert.equal(cappedOrderPage.status, 200);
    const cappedPagePayload = await cappedOrderPage.json() as { limit: number; offset: number };
    assert.equal(cappedPagePayload.limit, 100);
    assert.equal(cappedPagePayload.offset, 0);

    const retiredAdminRoutes = [
      "/admin/inventory/movements",
      "/admin/inventory/analytics",
      "/admin/inventory/forecast",
      "/admin/procurement",
      "/admin/suppliers",
      "/admin/purchase-orders",
    ];
    for (const path of retiredAdminRoutes) {
      const response = await app.request(path, {
        headers: { "X-Admin-Key": "omino-admin-2026" },
      });
      assert.equal(response.status, 404, `${path} should be removed`);
    }

    const riderUnauth = await app.request("/rider/orders");
    assert.equal(riderUnauth.status, 401);

    const legacyRiderKey = await app.request("/rider/orders", {
      headers: { "X-Rider-Key": "omino-rider-2026" },
    });
    assert.equal(legacyRiderKey.status, 401);

    const broadcastRes = await app.request("/admin/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": "omino-admin-2026",
      },
      body: JSON.stringify({
        title: "Test Broadcast",
        body: "Save ₹50 today",
      }),
    });
    assert.equal(broadcastRes.status, 200);

    const notifRes = await app.request("/notifications", {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    assert.equal(notifRes.status, 200);
    const notifs = (await notifRes.json()) as {
      notifications: { id: string; title: string; isRead: boolean }[];
      unreadCount: number;
    };
    assert.ok(notifs.notifications.length >= 1);
    const broadcastNotification = notifs.notifications.find((item) => item.title === "Test Broadcast");
    assert.ok(broadcastNotification);
    assert.equal(broadcastNotification.isRead, false);
    const unauthenticatedRead = await app.request(`/notifications/${broadcastNotification.id}/read`, { method: "POST" });
    assert.equal(unauthenticatedRead.status, 401);
    const markBroadcastRead = await app.request(`/notifications/${broadcastNotification.id}/read`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}` },
    });
    assert.equal(markBroadcastRead.status, 200);
    const refreshedNotifications = await app.request("/notifications", {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    const refreshedPayload = await refreshedNotifications.json() as {
      notifications: { id: string; isRead: boolean }[];
    };
    assert.equal(refreshedPayload.notifications.find((item) => item.id === broadcastNotification.id)?.isRead, true);

    const dynCode = `TEST${Date.now().toString().slice(-5)}`;
    const createCouponRes = await app.request("/admin/coupons", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": "omino-admin-2026",
      },
      body: JSON.stringify({
        code: dynCode,
        label: "Test ₹30 OFF",
        description: "Test dynamic coupon",
        discountType: "flat",
        discountValue: 3000,
        maxDiscountPaise: 3000,
        minOrderPaise: 0,
      }),
    });
    assert.equal(createCouponRes.status, 200);
    const createdCoupon = (await createCouponRes.json()) as {
      coupon: { id: string; code: string };
    };
    assert.equal(createdCoupon.coupon.code, dynCode);

    const publicCouponsRes = await app.request("/coupons");
    assert.equal(publicCouponsRes.status, 200);
    const publicCoupons = (await publicCouponsRes.json()) as {
      coupons: { code: string }[];
    };
    assert.ok(publicCoupons.coupons.some((c) => c.code === dynCode));

    for(const [code,value,expected] of [["FIRST20",10,409],["BADPCT",101,400]] as const) {
      const bad=await app.request("/admin/coupons",{
        method:"POST",headers:{"Content-Type":"application/json","X-Admin-Key":"omino-admin-2026"},
        body:JSON.stringify({code,label:"Test coupon",description:"Validation",discountType:"percent",discountValue:value}),
      });
      assert.equal(bad.status,expected);
    }
    const delCouponRes = await app.request(
      `/admin/coupons/${createdCoupon.coupon.id}`,
      {
        method: "DELETE",
        headers: { "X-Admin-Key": "omino-admin-2026" },
      },
    );
    assert.equal(delCouponRes.status, 200);

    const claimRes = await app.request(`/orders/${order.id}/claim`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({ reason: "Missing item", amountPaise: 1000 }),
    });
    assert.equal(claimRes.status, 200);
    const { claim } = (await claimRes.json()) as {
      claim: { id: string; status: string };
    };
    assert.equal(claim.status, "open");

    const resolveClaimRes = await app.request(
      `/admin/claims/${claim.id}/resolve`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": "omino-admin-2026",
        },
        body: JSON.stringify({ status: "approved" }),
      },
    );
    assert.equal(resolveClaimRes.status,409);
    const closed = await app.request(`/admin/claims/${claim.id}/resolve`, {
      method:"POST",headers:{"Content-Type":"application/json","X-Admin-Key":"omino-admin-2026"},
      body:JSON.stringify({status:"rejected"}),
    });
    assert.equal(closed.status,200);
    assert.equal((await closed.json()).claim.status,"rejected");

    const postReviewRes = await app.request(`/products/${product.id}/reviews`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({ rating: 5, comment: "Super fresh!" }),
    });
    assert.equal(postReviewRes.status, 200);

    const getReviewsRes = await app.request(`/products/${product.id}/reviews`);
    assert.equal(getReviewsRes.status, 200);
    const reviewsBody = (await getReviewsRes.json()) as {
      reviews: { comment: string; rating: number }[];
      averageRating: number;
    };
    assert.ok(reviewsBody.reviews.length >= 1);
    assert.ok(reviewsBody.averageRating >= 1);
    assert.ok(
      reviewsBody.reviews.some(
        (r) => r.rating === 5 && r.comment === "Super fresh!",
      ),
    );

    const customReqRes = await app.request("/requests", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        description: "Need Dolo 650 and 1L milk from nearby shop",
        imageDataUrl: "data:image/png;base64,iVBORw0KGgo=",
        pincode: "533001",
        addressLine: "12th Main Indiranagar",
        contactPhone: "+91 98765 43210",
      }),
    });
    assert.equal(customReqRes.status, 200);
    const customReqBody = (await customReqRes.json()) as {
      request: { id: string; status: string; nearbyRidersCount: number };
      nearbyRiders: { name: string; distanceKm: number }[];
    };
    assert.equal(customReqBody.request.status, "dispatched");
    assert.equal(customReqBody.nearbyRiders.length, 0);
    assert.equal(customReqBody.request.nearbyRidersCount, 0);

    const anonymousCustomRequests = await app.request("/requests");
    assert.equal(anonymousCustomRequests.status, 200);
    assert.deepEqual(
      (await anonymousCustomRequests.json() as { requests: unknown[] }).requests,
      [],
    );

    const ownCustomRequests = await app.request("/requests", {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    assert.equal(ownCustomRequests.status, 200);
    const ownCustomRequestRows = (await ownCustomRequests.json() as {
      requests: { id: string; customerPhone: string | null; addressLine: string | null }[];
    }).requests;
    assert.ok(ownCustomRequestRows.some((row) => row.id === customReqBody.request.id));

    const legacyRequestAccess = await app.request("/rider/requests", {
      headers: { "X-Rider-Key": "omino-rider-2026" },
    });
    assert.equal(legacyRequestAccess.status, 401);

    const addRiderRes = await app.request("/admin/riders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": "omino-admin-2026",
      },
      body: JSON.stringify({
        name: "Suresh P.",
        phone: "+91 98111 22334",
        email: "suresh.rider@example.com",
        password: "SureshRider#2026",
        vehicle: "EV Scooter · KA-02-EV-5555",
        pincode: "533001",
      }),
    });
    assert.equal(addRiderRes.status, 200);
    const { rider: createdRider } = (await addRiderRes.json()) as {
      rider: { id: string; name: string; isActive: boolean };
    };
    assert.equal(createdRider.name, "Suresh P.");
    assert.equal(createdRider.isActive, true);

    const riderLogin = await app.request("/rider/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "suresh.rider@example.com", password: "SureshRider#2026" }),
    });
    assert.equal(riderLogin.status, 200);
    const riderSession = (await riderLogin.json()) as { token: string; rider: { id: string; isOnline: boolean } };
    assert.equal(riderSession.rider.id, createdRider.id);
    assert.equal(riderSession.rider.isOnline, false);
    const offlineRequests = await app.request("/rider/requests", {
      headers: { Authorization: `Bearer ${riderSession.token}` },
    });
    const offlineRequestRows = (await offlineRequests.json() as { requests: { id: string }[] }).requests;
    assert.equal(offlineRequestRows.some((row) => row.id === customReqBody.request.id), false);
    const offlineAcceptAttempt = await app.request(`/rider/requests/${customReqBody.request.id}/accept`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${riderSession.token}` },
    });
    assert.equal(offlineAcceptAttempt.status, 409);

    const availabilityUpdate = await app.request("/rider/availability", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${riderSession.token}` },
      body: JSON.stringify({ isOnline: true }),
    });
    assert.equal(availabilityUpdate.status, 200);
    assert.equal((await availabilityUpdate.json() as { isOnline: boolean }).isOnline, true);

    const liveBroadcast = await app.request("/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({ description: "Please pick up a parcel", pincode: "533001", contactPhone: "+91 98765 43210" }),
    });
    assert.equal(liveBroadcast.status, 200);
    const liveBroadcastBody = await liveBroadcast.json() as { nearbyRiders: { name: string }[] };
    assert.ok(liveBroadcastBody.nearbyRiders.some((rider) => rider.name === "Suresh P."));

    const dispatchedRequests = await app.request("/rider/requests", {
      headers: { Authorization: `Bearer ${riderSession.token}` },
    });
    assert.equal(dispatchedRequests.status, 200);
    const dispatchedRequestRows = (await dispatchedRequests.json() as {
      requests: { id: string; addressLine: string | null; customerPhone: string | null; imageDataUrl: string | null }[];
    }).requests;
    const dispatchedRequest = dispatchedRequestRows.find(
      (row) => row.id === customReqBody.request.id,
    );
    assert.ok(dispatchedRequest);
    assert.equal(dispatchedRequest.addressLine, null);
    assert.equal(dispatchedRequest.customerPhone, null);
    assert.equal(dispatchedRequest.imageDataUrl, null);

    const prematureCompletion = await app.request(
      `/rider/requests/${customReqBody.request.id}/complete`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${riderSession.token}` },
      },
    );
    assert.equal(prematureCompletion.status, 404);

    const acceptCustomRequest = await app.request(
      `/rider/requests/${customReqBody.request.id}/accept`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${riderSession.token}` },
      },
    );
    assert.equal(acceptCustomRequest.status, 200);
    const duplicateAccept = await app.request(
      `/rider/requests/${customReqBody.request.id}/accept`,
      { method: "PATCH", headers: { Authorization: `Bearer ${riderSession.token}` } },
    );
    assert.equal(duplicateAccept.status, 409);

    const acceptedRequests = await app.request("/rider/requests", {
      headers: { Authorization: `Bearer ${riderSession.token}` },
    });
    const acceptedRequestRows = (await acceptedRequests.json() as {
      requests: { id: string; addressLine: string | null; customerPhone: string | null; imageDataUrl: string | null }[];
    }).requests;
    const acceptedRequest = acceptedRequestRows.find(
      (row) => row.id === customReqBody.request.id,
    );
    assert.ok(acceptedRequest);
    assert.equal(acceptedRequest.addressLine, "12th Main Indiranagar");
    assert.ok(acceptedRequest.customerPhone);
    assert.ok(acceptedRequest.imageDataUrl);

    const customerChatSend = await app.request(
      `/requests/${customReqBody.request.id}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ message: "Please call me when you arrive." }),
      },
    );
    assert.equal(customerChatSend.status, 201);

    const riderChatRead = await app.request(
      `/rider/requests/${customReqBody.request.id}/messages`,
      { headers: { Authorization: `Bearer ${riderSession.token}` } },
    );
    assert.equal(riderChatRead.status, 200);
    const riderChatBody = await riderChatRead.json() as {
      messages: { message: string; senderRole: string }[];
    };
    assert.ok(riderChatBody.messages.some(
      (message) => message.message === "Please call me when you arrive." &&
        message.senderRole === "customer",
    ));

    const riderMarkRead = await app.request(
      `/rider/requests/${customReqBody.request.id}/messages/read`,
      { method: "POST", headers: { Authorization: `Bearer ${riderSession.token}` } },
    );
    assert.equal(riderMarkRead.status, 200);

    const customerReadReceipt = await app.request(
      `/requests/${customReqBody.request.id}/messages`,
      { headers: { Authorization: `Bearer ${session.token}` } },
    );
    const customerReadReceiptBody = await customerReadReceipt.json() as {
      messages: { message: string; readAt: string | null }[];
    };
    assert.ok(customerReadReceiptBody.messages.some(
      (message) => message.message === "Please call me when you arrive." && message.readAt,
    ));

    const riderChatSend = await app.request(
      `/rider/requests/${customReqBody.request.id}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ message: "I am at the pickup point." }),
      },
    );
    assert.equal(riderChatSend.status, 201);

    const customerChatRead = await app.request(
      `/requests/${customReqBody.request.id}/messages`,
      { headers: { Authorization: `Bearer ${session.token}` } },
    );
    assert.equal(customerChatRead.status, 200);
    const customerChatBody = await customerChatRead.json() as {
      messages: { message: string; senderRole: string }[];
    };
    assert.ok(customerChatBody.messages.some(
      (message) => message.message === "I am at the pickup point." &&
        message.senderRole === "rider",
    ));

    const customerMarkRead = await app.request(
      `/requests/${customReqBody.request.id}/messages/read`,
      { method: "POST", headers: { Authorization: `Bearer ${session.token}` } },
    );
    assert.equal(customerMarkRead.status, 200);

    const riderReadReceipt = await app.request(
      `/rider/requests/${customReqBody.request.id}/messages`,
      { headers: { Authorization: `Bearer ${riderSession.token}` } },
    );
    const riderReadReceiptBody = await riderReadReceipt.json() as {
      messages: { message: string; readAt: string | null }[];
    };
    assert.ok(riderReadReceiptBody.messages.some(
      (message) => message.message === "I am at the pickup point." && message.readAt,
    ));

    const completeCustomRequest = await app.request(
      `/rider/requests/${customReqBody.request.id}/complete`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${riderSession.token}` },
      },
    );
    assert.equal(completeCustomRequest.status, 200);
    const duplicateComplete = await app.request(
      `/rider/requests/${customReqBody.request.id}/complete`,
      { method: "PATCH", headers: { Authorization: `Bearer ${riderSession.token}` } },
    );
    assert.equal(duplicateComplete.status, 409);

    const completedCustomerChatRead = await app.request(
      `/requests/${customReqBody.request.id}/messages`,
      { headers: { Authorization: `Bearer ${session.token}` } },
    );
    assert.equal(completedCustomerChatRead.status, 409);

    const completedRiderChatRead = await app.request(
      `/rider/requests/${customReqBody.request.id}/messages`,
      { headers: { Authorization: `Bearer ${riderSession.token}` } },
    );
    assert.equal(completedRiderChatRead.status, 409);

    const completedRiderChatSend = await app.request(
      `/rider/requests/${customReqBody.request.id}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ message: "This should be blocked after completion." }),
      },
    );
    assert.equal(completedRiderChatSend.status, 409);

    const riderOrdersAuthed = await app.request("/rider/orders", {
      headers: { Authorization: `Bearer ${riderSession.token}` },
    });
    assert.equal(riderOrdersAuthed.status, 200);
    const riderOrdersBody = (await riderOrdersAuthed.json()) as { orders: { id: string }[] };
    assert.equal(riderOrdersBody.orders.some((entry) => entry.id === order.id), false);

    const rejectedRiderLogin = await app.request("/rider/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "suresh.rider@example.com", password: "incorrect-password" }),
    });
    assert.equal(rejectedRiderLogin.status, 401);
    const riderHome = await (await app.request("/home?pincode=533001")).json() as {
      categories: { id: string; children?: { id: string }[] }[];
    };
    const riderCategoryId = riderHome.categories[0]?.children?.[0]?.id ?? riderHome.categories[0]?.id;
    assert.ok(riderCategoryId, "rider lifecycle test needs a catalog category");
    const riderProductResponse = await app.request("/admin/products", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": "omino-admin-2026",
      },
      body: JSON.stringify({
        name: "Rider Lifecycle Test Product",
        brand: "OMINO",
        unit: "1 pack",
        emoji: "R",
        tint: "#ECFDF3",
        pricePaise: 9900,
        mrpPaise: 12000,
        categoryId: riderCategoryId,
      }),
    });
    assert.equal(riderProductResponse.status, 200);
    const riderProduct = (await riderProductResponse.json() as { product: { id: string } }).product;
    const merchantEmail = `rider.lifecycle.merchant-${Date.now()}@example.com`;
    const merchantCreate = await app.request("/admin/merchants", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": "omino-admin-2026",
      },
      body: JSON.stringify({
        name: "Rider Lifecycle Merchant",
        phone: "+91 98111 22334",
        email: merchantEmail,
        password: "MerchantPass#2026",
        address: "Kakinada test store",
      }),
    });
    assert.equal(merchantCreate.status, 201);
    const merchantCreated = await merchantCreate.json() as { merchant: { id: string } };
    await db.update(products)
      .set({ merchantId: merchantCreated.merchant.id })
      .where(eq(products.id, riderProduct.id));

    const merchantTwoEmail = `rider.lifecycle.merchant.two-${Date.now()}@example.com`;
    const merchantTwoCreate = await app.request("/admin/merchants", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Admin-Key": "omino-admin-2026" },
      body: JSON.stringify({
        name: "Rider Lifecycle Merchant Two",
        phone: "+91 98111 22336",
        email: merchantTwoEmail,
        password: "MerchantPass#2026",
        address: "Kakinada second test store",
      }),
    });
    assert.equal(merchantTwoCreate.status, 201);
    const merchantTwoCreated = await merchantTwoCreate.json() as { merchant: { id: string } };
    const merchantCredentialUpdate = await app.request(
      `/admin/merchants/${merchantTwoCreated.merchant.id}/credentials`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Admin-Key": "omino-admin-2026" },
        body: JSON.stringify({ email: merchantTwoEmail, password: "MerchantPass#Updated2026" }),
      },
    );
    assert.equal(merchantCredentialUpdate.status, 200);
    const secondProductResponse = await app.request("/admin/products", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Admin-Key": "omino-admin-2026" },
      body: JSON.stringify({
        name: "Rider Lifecycle Test Product Two",
        brand: "OMINO",
        unit: "1 pack",
        emoji: "S",
        tint: "#EFEDFF",
        pricePaise: 4900,
        mrpPaise: 5900,
        categoryId: riderCategoryId,
        merchantId: merchantTwoCreated.merchant.id,
      }),
    });
    assert.equal(secondProductResponse.status, 200);
    const secondProduct = (await secondProductResponse.json() as { product: { id: string } }).product;

    const merchantLogin = await app.request("/merchant/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: merchantEmail, password: "MerchantPass#2026" }),
    });
    assert.equal(merchantLogin.status, 200);
    const merchantSession = await merchantLogin.json() as { token: string };
    const merchantTwoLogin = await app.request("/merchant/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: merchantTwoEmail, password: "MerchantPass#Updated2026" }),
    });
    assert.equal(merchantTwoLogin.status, 200);
    const merchantTwoSession = await merchantTwoLogin.json() as { token: string };

    const riderCartItem = await app.request("/cart", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
        "X-Cart-Id": session.cart.id,
      },
      body: JSON.stringify({ productId: riderProduct.id, quantity: 2 }),
    });
    assert.equal(riderCartItem.status, 200);
    const secondRiderCartItem = await app.request("/cart", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
        "X-Cart-Id": session.cart.id,
      },
      body: JSON.stringify({ productId: secondProduct.id, quantity: 1 }),
    });
    assert.equal(secondRiderCartItem.status, 200);
    const riderCheckout = await app.request("/orders", {
      method: "POST",
      headers: checkoutHeaders,
      body: JSON.stringify({ addressId: address.id, paymentMethod: "cod",recipient:{name:"Recipient",phone:"9876543210"} }),
    });
    assert.equal(riderCheckout.status, 200);
    const { order: riderOrder } = await riderCheckout.json() as { order: { id: string; bill: { grandTotalPaise: number } } };
    // Reassigning a catalog product after checkout must not move its existing order portion.
    await db.update(products)
      .set({ merchantId: merchantTwoCreated.merchant.id })
      .where(eq(products.id, riderProduct.id));

    const wrongAreaRider = await app.request("/admin/riders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": "omino-admin-2026",
      },
      body: JSON.stringify({
        name: "Wrong Area Rider",
        phone: "+91 98111 22335",
        email: "wrong.area.rider@example.com",
        password: "WrongAreaRider#2026",
        vehicle: "EV Scooter",
        pincode: "533002",
      }),
    });
    assert.equal(wrongAreaRider.status, 200);
    const wrongAreaRiderBody = await wrongAreaRider.json() as { rider: { id: string } };
    const wrongAreaAssignment = await app.request(
      `/admin/orders/${riderOrder.id}/assign-rider`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": "omino-admin-2026",
        },
        body: JSON.stringify({ riderId: wrongAreaRiderBody.rider.id }),
      },
    );
    assert.equal(wrongAreaAssignment.status, 409);
    await app.request(`/admin/riders/${wrongAreaRiderBody.rider.id}`, {
      method: "DELETE",
      headers: { "X-Admin-Key": "omino-admin-2026" },
    });

    const assignRes = await app.request(
      `/admin/orders/${riderOrder.id}/assign-rider`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": "omino-admin-2026",
        },
        body: JSON.stringify({ riderId: createdRider.id }),
      },
    );
    assert.equal(assignRes.status, 200);
    const assignedOrder = (await assignRes.json()) as {
      order: { tracking?: { rider: { name: string } } };
    };
    assert.equal(assignedOrder.order.tracking?.rider.name, "Suresh P.");

    const assignedRiderOrders = await app.request("/rider/orders", {
      headers: { Authorization: `Bearer ${riderSession.token}` },
    });
    assert.equal(assignedRiderOrders.status, 200);
    const assignedRiderOrdersBody = (await assignedRiderOrders.json()) as { orders: { id: string }[] };
    const contact=assignedRiderOrdersBody.orders.find(entry=>entry.id===riderOrder.id) as {customerName?:string;customerPhone?:string}|undefined;
    assert.equal(contact?.customerName,"Recipient");
    assert.equal(contact?.customerPhone,"9876543210");
    assert.ok(assignedRiderOrdersBody.orders.some((entry) => entry.id === riderOrder.id));

    const riderPage = await app.request("/rider/orders?limit=1&offset=0", {
      headers: { Authorization: `Bearer ${riderSession.token}` },
    });
    const riderPageBody = await riderPage.json() as { orders: { id: string }[]; isOnline: boolean; limit: number; offset: number; hasMore: boolean };
    assert.equal(riderPage.status, 200);
    assert.deepEqual(riderPageBody.orders.map((entry) => entry.id), assignedRiderOrdersBody.orders.slice(0, 1).map((entry) => entry.id));
    assert.equal(riderPageBody.limit, 1);
    assert.equal(riderPageBody.offset, 0);
    assert.equal(riderPageBody.hasMore, assignedRiderOrdersBody.orders.length > 1);
    assert.equal(typeof riderPageBody.isOnline, "boolean");

    const backwardsAdminStatus = await app.request(
      `/admin/orders/${riderOrder.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": "omino-admin-2026",
        },
        body: JSON.stringify({ status: "placed" }),
      },
    );
    assert.equal(backwardsAdminStatus.status, 409);

    const merchantOrdersPending = await app.request("/merchant/orders", {
      headers: { Authorization: `Bearer ${merchantSession.token}` },
    });
    assert.equal(merchantOrdersPending.status, 200);
    const merchantOrdersPendingBody = await merchantOrdersPending.json() as {
      orders: { id: string; status: string; merchantSubtotalPaise: number; items: { quantity: number }[] }[];
    };
    const merchantPendingOrder = merchantOrdersPendingBody.orders.find((entry) => entry.id === riderOrder.id);
    assert.ok(merchantPendingOrder);
    assert.equal(merchantPendingOrder.status, "pending");
    assert.equal(merchantPendingOrder.items.length, 1);
    assert.ok(merchantPendingOrder.merchantSubtotalPaise > 0);
    const merchantPage = await app.request("/merchant/orders?limit=1&offset=0", {
      headers: { Authorization: `Bearer ${merchantSession.token}` },
    });
    assert.equal(merchantPage.status, 200);
    const merchantPageBody = await merchantPage.json() as {
      orders: { id: string; items: { orderId?: string }[] }[];
      limit: number; offset: number; hasMore: boolean;
    };
    assert.deepEqual([merchantPageBody.limit, merchantPageBody.offset, merchantPageBody.hasMore], [1, 0, false]);
    assert.equal(merchantPageBody.orders[0].id, riderOrder.id);
    assert.equal(merchantPageBody.orders[0].items[0].orderId, undefined);
    const merchantLastPage = await app.request("/merchant/orders?limit=1&offset=1", {
      headers: { Authorization: `Bearer ${merchantSession.token}` },
    });
    assert.deepEqual((await merchantLastPage.json() as {orders: unknown[]}).orders, []);

    const merchantTwoOrdersPending = await app.request("/merchant/orders", {
      headers: { Authorization: `Bearer ${merchantTwoSession.token}` },
    });
    assert.equal(merchantTwoOrdersPending.status, 200);
    const merchantTwoOrdersPendingBody = await merchantTwoOrdersPending.json() as {
      orders: { id: string; status: string; items: { productId: string }[] }[];
    };
    const merchantTwoPendingOrder = merchantTwoOrdersPendingBody.orders.find((entry) => entry.id === riderOrder.id);
    assert.ok(merchantTwoPendingOrder);
    assert.equal(merchantTwoPendingOrder.status, "pending");
    assert.equal(merchantTwoPendingOrder.items.length, 1);
    assert.equal(merchantTwoPendingOrder.items[0].productId, secondProduct.id);
    await db.update(products)
      .set({ merchantId: merchantCreated.merchant.id })
      .where(eq(products.id, riderProduct.id));

    const blockedRiderPickup = await app.request(
      `/rider/orders/${riderOrder.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ status: "out_for_delivery" }),
      },
    );
    assert.equal(blockedRiderPickup.status, 409);

    const merchantComplete = await app.request(
      `/merchant/orders/${riderOrder.id}/complete`,
      { method: "PATCH", headers: { Authorization: `Bearer ${merchantSession.token}` } },
    );
    assert.equal(merchantComplete.status, 200);
    const merchantCompleteBody = await merchantComplete.json() as { readyForPickup: boolean };
    assert.equal(merchantCompleteBody.readyForPickup, false);
    const merchantTwoComplete = await app.request(
      `/merchant/orders/${riderOrder.id}/complete`,
      { method: "PATCH", headers: { Authorization: `Bearer ${merchantTwoSession.token}` } },
    );
    assert.equal(merchantTwoComplete.status, 200);
    const merchantTwoCompleteBody = await merchantTwoComplete.json() as { readyForPickup: boolean };
    assert.equal(merchantTwoCompleteBody.readyForPickup, true);
    const duplicateMerchantComplete = await app.request(
      `/merchant/orders/${riderOrder.id}/complete`,
      { method: "PATCH", headers: { Authorization: `Bearer ${merchantSession.token}` } },
    );
    assert.equal(duplicateMerchantComplete.status, 409);

    const riderPickup = await app.request(
      `/rider/orders/${riderOrder.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ status: "out_for_delivery" }),
      },
    );
    assert.equal(riderPickup.status, 200);

    const riderLocationUpdate = await app.request(
      `/rider/orders/${riderOrder.id}/location`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ lat: 12.9501, lng: 77.6402 }),
      },
    );
    assert.equal(riderLocationUpdate.status, 200);
    const riderLocationBody = await riderLocationUpdate.json() as {
      order: { tracking: { riderCoords: { lat: number; lng: number } } };
    };
    assert.equal(riderLocationBody.order.tracking.riderCoords.lat, 12.9501);
    assert.equal(riderLocationBody.order.tracking.riderCoords.lng, 77.6402);

    const reassignDuringDelivery = await app.request(
      `/admin/orders/${riderOrder.id}/assign-rider`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": "omino-admin-2026",
        },
        body: JSON.stringify({ riderId: createdRider.id }),
      },
    );
    assert.equal(reassignDuringDelivery.status, 409);

    async function deliveryCode(id:string){
      const response=await app.request("/orders/"+id,{headers:{Authorization:`Bearer ${session.token}`}});
      const {order}=await response.json() as {order:{deliveryOtp:string}};
      assert.match(order.deliveryOtp,/^[0-9]{6}$/);
      return order.deliveryOtp;
    }
    assert.equal("deliveryOtp" in riderLocationBody.order,false);
    const wrong=await app.request(`/rider/orders/${riderOrder.id}/status`,{method:"PATCH",headers:{"Content-Type":"application/json",Authorization:`Bearer ${riderSession.token}`},body:JSON.stringify({status:"delivered",cashCollected:true,otp:"000000"})});
    assert.equal(wrong.status,400);
    const riderDelivered = await app.request(
      `/rider/orders/${riderOrder.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ status: "delivered", otp:await deliveryCode(riderOrder.id), cashCollected: true }),
      },
    );
    assert.equal(riderDelivered.status, 200);
    const review=()=>app.request(`/orders/${riderOrder.id}/rider-review`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.token}`},body:JSON.stringify({stars:4,review:"Prompt"})});
    assert.equal((await review()).status,200);
    assert.equal((await review()).status,409);
    const riderDeliveredBody = (await riderDelivered.json()) as {
      order: { status: string; paymentStatus: string; codCollectedAt: string | null; codCollectedAmountPaise: number | null };
    };
    assert.equal(riderDeliveredBody.order.status, "delivered");
    assert.equal(riderDeliveredBody.order.paymentStatus, "paid");
    assert.ok(riderDeliveredBody.order.codCollectedAt);
    assert.equal(riderDeliveredBody.order.codCollectedAmountPaise, riderOrder.bill.grandTotalPaise);

    const duplicateRiderDelivery = await app.request(
      `/rider/orders/${riderOrder.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ status: "delivered", cashCollected: true }),
      },
    );
    assert.equal(duplicateRiderDelivery.status, 409);

    // Wallet-paid deliveries must not require a COD cash-collection confirmation.
    const prepaidCartItem = await app.request("/cart", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`,
        "X-Cart-Id": session.cart.id,
      },
      body: JSON.stringify({ productId: riderProduct.id, quantity: 1 }),
    });
    assert.equal(prepaidCartItem.status, 200);
    const prepaidCheckout = await app.request("/orders", {
      method: "POST",
      headers: checkoutHeaders,
      body: JSON.stringify({ addressId: address.id, paymentMethod: "cod" }),
    });
    assert.equal(prepaidCheckout.status, 200);
    const { order: prepaidOrder } = await prepaidCheckout.json() as { order: { id: string } };
    // Model a previously prepaid order; checkout currently exposes COD only.
    await db.update(orders)
      .set({ paymentMethod: "wallet" })
      .where(eq(orders.id, prepaidOrder.id));
    const prepaidAssignment = await app.request(
      `/admin/orders/${prepaidOrder.id}/assign-rider`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": "omino-admin-2026",
        },
        body: JSON.stringify({ riderId: createdRider.id }),
      },
    );
    assert.equal(prepaidAssignment.status, 200);
    const prepaidMerchantComplete = await app.request(
      `/merchant/orders/${prepaidOrder.id}/complete`,
      { method: "PATCH", headers: { Authorization: `Bearer ${merchantSession.token}` } },
    );
    assert.equal(prepaidMerchantComplete.status, 200);
    const prepaidPickup = await app.request(
      `/rider/orders/${prepaidOrder.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ status: "out_for_delivery" }),
      },
    );
    assert.equal(prepaidPickup.status, 200);
    const prepaidDelivered = await app.request(
      `/rider/orders/${prepaidOrder.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${riderSession.token}`,
        },
        body: JSON.stringify({ status: "delivered",otp:await deliveryCode(prepaidOrder.id) }),
      },
    );
    assert.equal(prepaidDelivered.status, 200);
    const prepaidDeliveredBody = await prepaidDelivered.json() as {
      order: { status: string; paymentStatus: string; codCollectedAt: string | null };
    };
    assert.equal(prepaidDeliveredBody.order.status, "delivered");
    assert.equal(prepaidDeliveredBody.order.paymentStatus, "paid");
    assert.equal(prepaidDeliveredBody.order.codCollectedAt, null);

    const reopenDeliveredOrder = await app.request(
      `/admin/orders/${riderOrder.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Key": "omino-admin-2026",
        },
        body: JSON.stringify({ status: "packing" }),
      },
    );
    assert.equal(reopenDeliveredOrder.status, 409);

    await db.update(riderSessions)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(riderSessions.riderId, createdRider.id));

    const expiredRiderOrders = await app.request("/rider/orders", {
      headers: { Authorization: `Bearer ${riderSession.token}` },
    });
    assert.equal(expiredRiderOrders.status, 401);

    const renewedRiderLogin = await app.request("/rider/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "suresh.rider@example.com", password: "SureshRider#2026" }),
    });
    assert.equal(renewedRiderLogin.status, 200);
    const renewedRiderSession = await renewedRiderLogin.json() as { token: string };
    const riderLogout = await app.request("/rider/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${renewedRiderSession.token}` },
    });
    assert.equal(riderLogout.status, 200);
    const merchantLogout = await app.request("/merchant/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${merchantSession.token}` },
    });
    assert.equal(merchantLogout.status, 200);
    const merchantTwoLogout = await app.request("/merchant/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${merchantTwoSession.token}` },
    });
    assert.equal(merchantTwoLogout.status, 200);
    const revokedMerchantOrders = await app.request("/merchant/orders", {
      headers: { Authorization: `Bearer ${merchantSession.token}` },
    });
    assert.equal(revokedMerchantOrders.status, 401);

    const revokedRiderOrders = await app.request("/rider/orders", {
      headers: { Authorization: `Bearer ${renewedRiderSession.token}` },
    });
    assert.equal(revokedRiderOrders.status, 401);

    await db.delete(riderSessions).where(eq(riderSessions.riderId, createdRider.id));
    await db.delete(riderAuthChallenges).where(eq(riderAuthChallenges.riderId, createdRider.id));

    const delRiderRes = await app.request(`/admin/riders/${createdRider.id}`, {
      method: "DELETE",
      headers: { "X-Admin-Key": "omino-admin-2026" },
    });
    assert.equal(delRiderRes.status, 200);

    const bulkProdRes = await app.request("/admin/products/bulk", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": "omino-admin-2026",
      },
      body: JSON.stringify({
        items: [
          {
            name: "Bulk Test Apple",
            brand: "Farmcart",
            unit: "500 g",
            emoji: "🍎",
            tint: "#ECFDF3",
            pricePaise: 9900,
            mrpPaise: 12000,
            stock: 25,
            categoryHint: "fruits",
          },
        ],
      }),
    });
    assert.equal(bulkProdRes.status, 200);
    const bulkProdBody = (await bulkProdRes.json()) as { createdCount: number };
    assert.equal(bulkProdBody.createdCount, 1);

    const bulkRiderRes = await app.request("/admin/riders/bulk", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Key": "omino-admin-2026",
      },
      body: JSON.stringify({
        riders: [
          {
            name: "Bulk Rider 1",
            phone: "+91 98000 11223",
            vehicle: "EV Bike · KA-01-EV-9999",
            pincode: "533001",
          },
        ],
      }),
    });
    assert.equal(bulkRiderRes.status, 200);
    const bulkRiderBody = (await bulkRiderRes.json()) as { createdCount: number };
    assert.equal(bulkRiderBody.createdCount, 1);

    const adminEmail = `testadmin-${Date.now()}@omino.app`;
    const [createdAdmin] = await db
      .insert(adminAccounts)
      .values({
        email: adminEmail,
        name: "Test Admin",
        passwordHash: await hashPassword("Secret123!"),
        role: "superadmin",
        isActive: true,
      })
      .returning();

    const malformedLogin = await app.request("/admin/auth/login", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({email:{invalid:true},password:"invalid"}),
    });
    assert.equal(malformedLogin.status,400);
    const adminLoginRes = await app.request("/admin/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: "Secret123!" }),
    });
    assert.equal(adminLoginRes.status, 200);
    const loginBody = (await adminLoginRes.json()) as {
      token: string;
      admin: { email: string };
    };
    assert.equal(loginBody.admin.email, adminEmail);

    const pricingHeaders = { "Content-Type": "application/json", Authorization: "Bearer " + loginBody.token };
    assert.equal((await app.request("/admin/shop")).status,401);
    const editor = await (await app.request("/admin/shop",{headers:pricingHeaders})).json();
    const current = defaultShop([{ ...editor.sources[0], id:"new-category", name:"New group" }]);
    assert.equal(current.sections[1].source, "category:new-category");
    assert.ok(editor.shop.sections.every((row:{source:string}) =>
      editor.sources.some((source:{id:string}) => source.id === row.source)));
    const publish = (shop: unknown) => app.request("/admin/shop", {
      method:"PUT", headers:pricingHeaders, body:JSON.stringify({revision:editor.revision,shop}),
    });
    try {
      const shop = {...editor.shop,sections:[
        {source:"best",title:"Fresh picks",enabled:true,endsAt:null},
        {source:"best",title:"Expired",enabled:true,endsAt:"2020-01-01T00:00:00.000Z"},
      ],filters:[{kind:"price",value:99,label:"Up to ₹99"}]};
      assert.equal((await publish({...shop,filters:[{kind:"discount",value:101,label:"Invalid"}]})).status,400);
      assert.equal((await publish(shop)).status,200);
      assert.equal((await publish(shop)).status,409);
      const home = await (await app.request("/home")).json();
      assert.equal(home.shelves.length,1);
      assert.equal(home.shelves[0].title,"Fresh picks");
      assert.deepEqual(home.filters,shop.filters);
      assert.equal(localEnd(parseEnd("2030-01-01 05:30")), "2030-01-01 05:30");
      assert.throws(() => parseEnd("2026-02-30 09:05"));
      assert.equal(countdown("2030-01-01T00:00:00.000Z",Date.UTC(2030,0,1)), "");
      home.shelves[0].products = [{pricePaise:9900,mrpPaise:12000},{pricePaise:9901,mrpPaise:10000}];
      assert.equal(shopShelves(home,"Up to ₹99")[0].products.length,1);
      home.filters = [{kind:"discount",label:"15% off",value:15}];
      assert.equal(shopShelves(home,"15% off")[0].products.length,1);
    } finally {
      await db.delete(shopRevisions).where(eq(shopRevisions.changedBy,adminEmail));
    }
    const activePrices = async () => {
      const response = await app.request("/admin/pricing", { headers: pricingHeaders });
      assert.equal(response.status, 200);
      return (await response.json() as { active: { id: string | null; version: number } }).active;
    };
    const beforePricing = await activePrices();
    try {
      const sampleRates = {deliveryFeePaise:1200,handlingFeePaise:300,smallCartFeePaise:400,
        freeDeliveryThresholdPaise:30000,smallCartThresholdPaise:5000,perKmPaise:800,
        includedMeters:1000,perItemPaise:200,includedItems:2};
      const variable = await app.request("/admin/pricing",{method:"PUT",headers:pricingHeaders,body:JSON.stringify(sampleRates)});
      assert.equal(variable.status,200);
      const sample = await app.request("/admin/pricing/preview",{method:"POST",headers:pricingHeaders,
        body:JSON.stringify({itemTotalPaise:15000,itemCount:5,distanceMeters:2500})});
      assert.equal(sample.status,200);
      const sampleBill = (await sample.json()).bill;
      assert.equal(sampleBill.deliveryFeePaise,2400);
      assert.equal(sampleBill.handlingFeePaise,900);
      assert.equal(sampleBill.grandTotalPaise,18300);
      assert.equal((await app.request("/admin/pricing",{method:"PUT",headers:pricingHeaders,
        body:JSON.stringify({...sampleRates,includedItems:2.5})})).status,400);
      assert.deepEqual(await activePrices(),beforePricing);
      const saved = await app.request("/admin/pricing", {
        method: "PUT", headers: pricingHeaders,
        body: JSON.stringify({ deliveryFeePaise: 1200, handlingFeePaise: 300, smallCartFeePaise: 400,
          freeDeliveryThresholdPaise: 30000, smallCartThresholdPaise: 5000 }),
      });
      assert.equal(saved.status, 200);
      const draft = (await saved.json() as { configuration: { id: string } }).configuration;
      assert.deepEqual(await activePrices(), beforePricing);
      const activate = (configurationId: string | null, version: number) =>
        app.request("/admin/pricing/activate", {
          method: "POST", headers: pricingHeaders, body: JSON.stringify({ configurationId, version }),
        });
      assert.equal((await activate(draft.id, beforePricing.version)).status, 200);
      const live = await activePrices();
      assert.equal(live.id, draft.id);
      assert.equal((await activate(beforePricing.id, beforePricing.version)).status, 409);
      const liveQuote = await app.request("/cart/quote", { method: "POST", headers: checkoutHeaders, body: "{}" });
      assert.equal(liveQuote.status, 200);
      assert.equal((await liveQuote.json() as { bill: { pricing: { deliveryFeePaise: number } } }).bill.pricing.deliveryFeePaise, 1200);
      assert.equal((await activate(beforePricing.id, live.version)).status, 200);
      assert.equal((await activePrices()).id, beforePricing.id);
    } finally {
      await db.delete(checkoutPricingEvents).where(eq(checkoutPricingEvents.changedBy, adminEmail));
      await db.delete(pricingConfigHistory).where(eq(pricingConfigHistory.changedBy, adminEmail));
    }

    const bearerOverview = await app.request("/admin/overview", {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(bearerOverview.status, 200);

    await db.update(adminSessions)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(adminSessions.adminId, createdAdmin.id));

    const expiredAdminOverview = await app.request("/admin/overview", {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(expiredAdminOverview.status, 401);

    const renewedAdminLogin = await app.request("/admin/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: "Secret123!" }),
    });
    assert.equal(renewedAdminLogin.status, 200);
    const renewedAdminBody = await renewedAdminLogin.json() as { token: string };

    const revokeAll = await app.request("/admin/auth/logout-all",{
      method:"POST", headers:{Authorization:"Bearer "+renewedAdminBody.token},
    });
    assert.equal(revokeAll.status,200);
    assert.equal((await app.request("/admin/auth/me",{headers:{Authorization:"Bearer "+renewedAdminBody.token}})).status,401);
    const adminLogout = await app.request("/admin/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${renewedAdminBody.token}` },
    });
    assert.equal(adminLogout.status, 200);

    const revokedAdminOverview = await app.request("/admin/overview", {
      headers: { Authorization: `Bearer ${loginBody.token}` },
    });
    assert.equal(revokedAdminOverview.status, 401);

    await db.delete(adminSessions).where(eq(adminSessions.adminId, createdAdmin.id));
    await db.delete(adminAccounts).where(eq(adminAccounts.id, createdAdmin.id));
    await db.update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(sessions.tokenHash, hashValue(session.token)));

    const expiredCustomerProfile = await app.request("/me", {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    assert.equal(expiredCustomerProfile.status, 401);

    const renewedCustomerOtp = await app.request("/auth/otp/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "9876543211" }),
    });
    assert.equal(renewedCustomerOtp.status, 200);
    const renewedCustomerOtpBody = await renewedCustomerOtp.json() as { devOtp: string };
    const renewedCustomerVerify = await app.request("/auth/otp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "9876543211", code: renewedCustomerOtpBody.devOtp }),
    });
    assert.equal(renewedCustomerVerify.status, 200);
    const renewedCustomerSession = await renewedCustomerVerify.json() as { token: string };

    const [currentSession] = await db.select().from(sessions)
      .where(eq(sessions.tokenHash, hashValue(renewedCustomerSession.token)));
    const otherDevice = crypto.randomUUID();
    await db.insert(sessions).values({
      userId: currentSession.userId,
      tokenHash: hashValue(otherDevice),
      expiresAt: new Date(Date.now() + 60000),
    });
    const otherHeaders = { Authorization: "Bearer " + otherDevice };
    assert.equal((await app.request("/auth/logout-all", { method: "POST" })).status, 401);
    assert.equal((await app.request("/me", { headers: otherHeaders })).status, 200);
    const logoutEverywhere = await app.request("/auth/logout-all", {
      method: "POST", headers: { Authorization: "Bearer " + renewedCustomerSession.token },
    });
    assert.equal(logoutEverywhere.status, 200);
    assert.equal((await app.request("/me", { headers: otherHeaders })).status, 401);
    assert.equal((await app.request("/me", {
      headers: { Authorization: "Bearer " + renewedCustomerSession.token },
    })).status, 401);

    const singleDevice = crypto.randomUUID();
    await db.insert(sessions).values({
      userId: currentSession.userId,
      tokenHash: hashValue(singleDevice),
      expiresAt: new Date(Date.now() + 60000),
    });
    assert.equal((await app.request("/me", {
      headers: { Authorization: "Bearer " + singleDevice },
    })).status, 200);
    const logoutResponse = await app.request("/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${singleDevice}` },
    });
    assert.equal(logoutResponse.status, 200);
    const revokedResponse = await app.request("/me", {
      headers: { Authorization: `Bearer ${singleDevice}` },
    });
    assert.equal(revokedResponse.status, 401);

  });
});
