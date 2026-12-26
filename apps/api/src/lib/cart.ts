import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { DEFAULT_PRICING_CONFIG, calculateBill, type Cart } from "@omino/shared";
import { db } from "../db/client";
import { checkoutPricingEvents, pricingConfigHistory, cartItems, carts, products } from "../db/schema";
import { getProduct, listProducts } from "./catalog";

export async function ensureCart(cartId?: string | null, userId?: string | null) {
  if (cartId) {
    const [existing] = await db.select().from(carts).where(eq(carts.id, cartId)).limit(1);
    if (existing && existing.userId === (userId ?? null)) return existing.id;
    if (existing && !existing.userId && userId) {
      const [claimed] = await db.update(carts).set({ userId })
        .where(and(eq(carts.id, existing.id), isNull(carts.userId))).returning({ id: carts.id });
      if (claimed) return claimed.id;
    }
  }

  if (userId) {
    const [userCart] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (userCart) return userCart.id;
  }

  const [created] = await db.insert(carts).values({ userId: userId ?? null }).returning();
  return created.id;
}

export async function checkoutPricing(executor: Pick<typeof db, "select"> = db) {
  const [event] = await executor.select({
    version: checkoutPricingEvents.id,
    config: pricingConfigHistory,
  }).from(checkoutPricingEvents)
    .leftJoin(pricingConfigHistory, eq(pricingConfigHistory.id, checkoutPricingEvents.configurationId))
    .orderBy(desc(checkoutPricingEvents.id)).limit(1);
  const row = event?.config;
  const pricing = row ? {
    perKmPaise: row.perKmPaise,
    includedMeters: row.includedMeters,
    perItemPaise: row.perItemPaise,
    includedItems: row.includedItems,

    deliveryFeePaise: row.deliveryFeePaise,
    handlingFeePaise: row.handlingFeePaise,
    smallCartFeePaise: row.smallCartFeePaise,
    freeDeliveryThresholdPaise: row.freeDeliveryThresholdPaise,
    smallCartThresholdPaise: row.smallCartThresholdPaise,
  } : DEFAULT_PRICING_CONFIG;
  return { version: event?.version ?? 0, id: row?.id ?? null, pricing };
}

export async function readCart(cartId: string, executor: Pick<typeof db, "select"> = db): Promise<Cart> {
  const [rows, { pricing }] = await Promise.all([
    executor.select().from(cartItems).where(eq(cartItems.cartId, cartId)),
    checkoutPricing(executor),
  ]);
  const catalog = rows.length
    ? await listProducts(inArray(products.id, rows.map(row => row.productId)), executor)
    : [];
  const byId = new Map(catalog.map(product => [product.id, product]));
  const items = [];
  for (const row of rows) {
    const product = byId.get(row.productId);
    if (!product) continue;
    items.push({
      product,
      quantity: row.quantity,
      lineTotalPaise: product.pricePaise * row.quantity,
    });
  }
  const itemTotalPaise = items.reduce((sum, item) => sum + item.lineTotalPaise, 0);
  return {
    id: cartId,
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    bill: { ...calculateBill(itemTotalPaise, null, 0, false, pricing, {items:items.reduce((sum,item)=>sum+item.quantity,0)}), pricing },
  };
}

export async function setCartItem(cartId: string, productId: string, quantity: number) {
  const product = await getProduct(productId);
  if (!product) {
    throw Object.assign(new Error("Product not found"), { status: 404 });
  }
  await db.transaction(async (tx) => {
    // Use the same lock as checkout so overlapping taps cannot insert duplicate rows.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${cartId}))`);
    const match = and(eq(cartItems.cartId, cartId), eq(cartItems.productId, productId));
    if (quantity <= 0) {
      await tx.delete(cartItems).where(match);
    } else {
      const changed = await tx.update(cartItems).set({ quantity }).where(match).returning({ id: cartItems.id });
      if (!changed.length) await tx.insert(cartItems).values({ cartId, productId, quantity });
    }
    await tx.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cartId));
  });
  return readCart(cartId);
}

export async function mergeCarts(fromCartId: string, toCartId: string) {
  if (fromCartId === toCartId) return readCart(toCartId);
  await db.transaction(async tx => {
    for (const id of [fromCartId, toCartId].sort()) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${id}))`);
    }
    // Only an unclaimed guest cart may be merged into the signed-in cart.
    const [guest] = await tx.select({ id: carts.id }).from(carts)
      .where(and(eq(carts.id, fromCartId), isNull(carts.userId))).for("update");
    if (!guest) return;
    const source = await tx.select().from(cartItems).where(eq(cartItems.cartId, fromCartId));
    for (const item of source) {
      const [existing] = await tx.select().from(cartItems)
        .where(and(eq(cartItems.cartId, toCartId), eq(cartItems.productId, item.productId))).limit(1);
      const quantity = Math.min(20, (existing?.quantity ?? 0) + item.quantity);
      if (existing) {
        await tx.update(cartItems).set({ quantity }).where(eq(cartItems.id, existing.id));
      } else {
        await tx.insert(cartItems).values({ cartId: toCartId, productId: item.productId, quantity });
      }
    }
    await tx.delete(cartItems).where(eq(cartItems.cartId, fromCartId));
    await tx.delete(carts).where(eq(carts.id, fromCartId));
  });
  return readCart(toCartId);
}

export async function clearCart(cartId: string) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${cartId}))`);
    await tx.delete(cartItems).where(eq(cartItems.cartId, cartId));
  });
  return readCart(cartId);
}
