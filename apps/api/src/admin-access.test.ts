import assert from "node:assert/strict";
import { randomUUID, scryptSync } from "node:crypto";
import { test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db, sql } from "./db/client";
import { adminAccounts, adminSessions } from "./db/schema";
import app from "./index";
import { hasAdminPermission } from "./lib/admin-access";

test("scoped admin roles do not inherit sensitive capabilities", () => {
  assert.equal(hasAdminPermission("admin", "refunds:write"), true);
  assert.equal(hasAdminPermission("superadmin", "notifications:write"), true);
  assert.equal(hasAdminPermission("catalog_manager", "catalog:write"), true);
  assert.equal(hasAdminPermission("catalog_manager", "orders:read"), false);
  assert.equal(hasAdminPermission("dispatcher", "partners:write"), false);
  assert.equal(hasAdminPermission("support_agent", "refunds:write"), false);
  assert.equal(hasAdminPermission("finance_manager", "refunds:write"), true);
  assert.equal(hasAdminPermission("partner_manager", "pricing:write"), false);
  assert.equal(hasAdminPermission("unrecognized", "session"), false);
});

test("legacy password login, scoped overview, and role changes work over the API", async () => {
  const password = "local-fixture-password!";
  const salt = "00112233445566778899aabbccddeeff";
  const passwordHash = `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
  const email = `scoped-admin-${randomUUID()}@example.invalid`;
  const [account] = await db.insert(adminAccounts).values({ email, name: "Fixture admin", role: "catalog_manager", passwordHash }).returning({ id: adminAccounts.id });
  assert.ok(account);
  try {
    const login = await app.request("/admin/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(login.status, 200);
    const session = await login.json() as { token: string };
    const headers = { authorization: "Bearer " + session.token };
    const overview = await app.request("/admin/overview", { headers });
    assert.equal(overview.status, 200);
    const data = await overview.json() as { products: unknown[]; orders: unknown[]; riders: unknown[]; stats: { revenuePaise: number } };
    assert.ok(data.products.length > 0);
    assert.deepEqual(data.orders, []);
    assert.deepEqual(data.riders, []);
    assert.equal(data.stats.revenuePaise, 0);
    assert.equal((await app.request("/admin/orders", { headers })).status, 403);
    assert.equal((await app.request("/admin/payments/refunds", { headers })).status, 403);

    await db.update(adminAccounts).set({ role: "dispatcher" }).where(eq(adminAccounts.id, account.id));
    assert.equal((await app.request("/admin/orders", { headers })).status, 200);
    assert.equal((await app.request("/admin/shop", { headers })).status, 403);

    await db.update(adminAccounts).set({ role: "role-not-configured" }).where(eq(adminAccounts.id, account.id));
    assert.equal((await app.request("/admin/auth/me", { headers })).status, 403);
  } finally {
    await db.delete(adminSessions).where(inArray(adminSessions.adminId, [account.id]));
    await db.delete(adminAccounts).where(eq(adminAccounts.id, account.id));
    await sql.end({ timeout: 5 });
  }
});
