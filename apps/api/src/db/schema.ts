import { sql } from "drizzle-orm";
import type { Order } from "@omino/shared";
import {
  boolean,
  check,
  doublePrecision,
  integer,
  serial,
  index,
  pgTable,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  phone: text("phone").unique(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  name: text("name"),
  walletBalancePaise: integer("wallet_balance_paise").notNull().default(50000),
  hasOminoPass: boolean("has_omino_pass").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("sessions_user_id_idx").on(table.userId)]);

export const otpChallenges = pgTable("otp_challenges", {
  id: uuid("id").defaultRandom().primaryKey(),
  phone: text("phone").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const emailChallenges = pgTable("email_challenges", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const serviceAreas = pgTable("service_areas", {
  zones: jsonb("zones").$type<{name:string; lat:number; lng:number; radiusKm:number}[]>(),
  id: uuid("id").defaultRandom().primaryKey(),
  pincode: text("pincode").notNull().unique(),
  city: text("city").notNull(),
  storeName: text("store_name").notNull().default("OMINO Hub"),
  etaMinutes: integer("eta_minutes").notNull().default(12),
});

export const addresses = pgTable("addresses", {
  deliveryPoint: jsonb("delivery_point").$type<{lat:number; lng:number}>(),
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  label: text("label").notNull(),
  line1: text("line1").notNull(),
  line2: text("line2").notNull().default(""),
  landmark: text("landmark").notNull().default(""),
  pincode: text("pincode").notNull(),
  city: text("city").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const categories = pgTable("categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  imageDataUrl: text("image_data_url"),
  emoji: text("emoji").notNull(),
  tint: text("tint").notNull(),
  parentId: uuid("parent_id"),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const merchants = pgTable("merchants", {
  paused: boolean("paused").notNull().default(false),
  archived: boolean("archived").notNull().default(false),

  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  passwordHash: text("password_hash"),
  address: text("address").notNull().default(""),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("merchants_email_unique").on(table.email).where(sql`${table.email} <> ''`),
]);

export const merchantSessions = pgTable("merchant_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  merchantId: uuid("merchant_id").notNull().references(() => merchants.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const products = pgTable("products", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  brand: text("brand").notNull(),
  unit: text("unit").notNull(),
  description: text("description").notNull(),
  emoji: text("emoji").notNull(),
  tint: text("tint").notNull(),
  imageDataUrl: text("image_data_url"),
  imageDriveFileId: text("image_drive_file_id"),
  pricePaise: integer("price_paise").notNull(),
  mrpPaise: integer("mrp_paise").notNull(),
  merchantId: uuid("merchant_id").notNull().references(() => merchants.id),
  categoryId: uuid("category_id")
    .notNull()
    .references(() => categories.id),
  isBestseller: boolean("is_bestseller").notNull().default(false),
  isDeal: boolean("is_deal").notNull().default(false),
});

export const inventory = pgTable(
  "inventory",
  {
    productId: uuid("product_id")
      .primaryKey()
      .references(() => products.id),
    quantity: integer("quantity").notNull().default(0),
  },
  (table) => [check("inventory_quantity_nonnegative", sql`${table.quantity} >= 0`)],
);

export const inventoryMovements = pgTable("inventory_movements", {
  id: uuid("id").defaultRandom().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id),
  movementType: text("movement_type").notNull(),
  quantityDelta: integer("quantity_delta").notNull(),
  quantityBefore: integer("quantity_before").notNull(),
  quantityAfter: integer("quantity_after").notNull(),
  reason: text("reason").notNull(),
  actorLabel: text("actor_label").notNull().default("System"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const suppliers = pgTable("suppliers", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  contactName: text("contact_name").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  address: text("address").notNull().default(""),
  notes: text("notes").notNull().default(""),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const purchaseOrders = pgTable("purchase_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  status: text("status").notNull().default("ordered"),
  reference: text("reference").notNull().default(""),
  notes: text("notes").notNull().default(""),
  totalCostPaise: integer("total_cost_paise").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }),
});

export const purchaseOrderItems = pgTable("purchase_order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  purchaseOrderId: uuid("purchase_order_id").notNull().references(() => purchaseOrders.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  quantityOrdered: integer("quantity_ordered").notNull(),
  quantityReceived: integer("quantity_received").notNull().default(0),
  unitCostPaise: integer("unit_cost_paise").notNull(),
});

export const banners = pgTable("banners", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull(),
  tint: text("tint").notNull(),
  imageDataUrl: text("image_data_url"),
  emoji: text("emoji").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const carts = pgTable("carts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cartItems = pgTable("cart_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  cartId: uuid("cart_id")
    .notNull()
    .references(() => carts.id),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id),
  quantity: integer("quantity").notNull(),
});

export const paymentIntents = pgTable("payment_intents", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  gatewayOrderId: text("gateway_order_id").notNull().unique(),
  gatewayPaymentId: text("gateway_payment_id").unique(),
  amountPaise: integer("amount_paise").notNull(),
  currency: text("currency").notNull().default("INR"),
  purpose: text("purpose").notNull(),
  status: text("status").notNull().default("created"),
  orderId: uuid("order_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  refundedAt: timestamp("refunded_at", { withTimezone: true }),
  walletCreditedAt: timestamp("wallet_credited_at", { withTimezone: true }),
  gatewayRefundId: text("gateway_refund_id").unique(),
  gatewayRefundStatus: text("gateway_refund_status"),
  gatewayRefundAmountPaise: integer("gateway_refund_amount_paise"),
  gatewayRefundUpdatedAt: timestamp("gateway_refund_updated_at", { withTimezone: true }),
});

export const paymentWebhookEvents = pgTable("payment_webhook_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  gatewayEventId: text("gateway_event_id").notNull().unique(),
  eventType: text("event_type").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }).defaultNow().notNull(),
});

export const orders = pgTable("orders", {
  deliveryOtp: text("delivery_otp"),
  otpFailures: integer("otp_failures").notNull().default(0),
  recipientName: text("recipient_name"),
  recipientPhone: text("recipient_phone"),
  riderStars: integer("rider_stars"),
  riderReview: text("rider_review"),
  meetingPoint:jsonb("meeting_point").$type<{lat:number;lng:number;at:number}>(),
  gpsAt: timestamp("gps_at", {withTimezone:true}),
  destination: jsonb("destination").$type<typeof addresses.$inferSelect>(),

  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  addressId: uuid("address_id")
    .notNull()
    .references(() => addresses.id),
  paymentMethod: text("payment_method").notNull(),
  paymentGatewayOrderId: text("payment_gateway_order_id"),
  paymentGatewayPaymentId: text("payment_gateway_payment_id"),
  itemTotalPaise: integer("item_total_paise").notNull(),
  deliveryFeePaise: integer("delivery_fee_paise").notNull(),
  handlingFeePaise: integer("handling_fee_paise").notNull(),
  smallCartFeePaise: integer("small_cart_fee_paise").notNull(),
  grandTotalPaise: integer("grand_total_paise").notNull(),
  etaMinutes: integer("eta_minutes").notNull().default(12),
  statusOverride: text("status_override"),
  riderLat: doublePrecision("rider_lat"),
  riderLng: doublePrecision("rider_lng"),
  assignedRiderId: uuid("assigned_rider_id"),
  codCollectedAt: timestamp("cod_collected_at", { withTimezone: true }),
  codCollectedAmountPaise: integer("cod_collected_amount_paise"),
  codCollectedByRiderId: uuid("cod_collected_by_rider_id"),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const checkoutRequests = pgTable("checkout_requests", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  key: uuid("idempotency_key").notNull(),
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  requestHash: text("request_hash").notNull(),
  response: jsonb("response").$type<Order>().notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.key] }),
  index("checkout_requests_order_idx").on(table.orderId),
]);

export const orderItems = pgTable("order_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id),
  merchantId: uuid("merchant_id").references(() => merchants.id),
  name: text("name").notNull(),
  unit: text("unit").notNull(),
  emoji: text("emoji").notNull(),
  quantity: integer("quantity").notNull(),
  pricePaise: integer("price_paise").notNull(),
});

export const merchantOrderFulfillments = pgTable(
  "merchant_order_fulfillments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    merchantId: uuid("merchant_id").notNull().references(() => merchants.id),
    status: text("status").notNull().default("pending"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("merchant_order_fulfillments_order_merchant_unique").on(table.orderId, table.merchantId)],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorType: text("actor_type").notNull(),
    actorId: uuid("actor_id").notNull(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh"),
    auth: text("auth"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check("push_subscriptions_actor_type_check", sql`${table.actorType} in ('rider', 'merchant')`),
    index("push_subscriptions_actor_idx").on(table.actorType, table.actorId),
  ],
);

export const fcmDevices = pgTable(
  "fcm_devices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorType: text("actor_type").notNull(),
    actorId: uuid("actor_id").notNull(),
    token: text("token").notNull().unique(),
    platform: text("platform").notNull().default("android"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check("fcm_devices_actor_type_check", sql`${table.actorType} in ('client', 'admin', 'rider', 'merchant')`),
    index("fcm_devices_actor_idx").on(table.actorType, table.actorId),
  ],
);

export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  type: text("type").notNull().default("order"),
  orderId: uuid("order_id"),
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const notificationReads = pgTable(
  "notification_reads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    notificationId: uuid("notification_id").notNull().references(() => notifications.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("notification_reads_user_notification_unique").on(table.userId, table.notificationId)],
);

export const coupons = pgTable("coupons", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  label: text("label").notNull(),
  description: text("description").notNull(),
  discountType: text("discount_type").notNull().default("flat"),
  discountValue: integer("discount_value").notNull(),
  maxDiscountPaise: integer("max_discount_paise").notNull().default(5000),
  minOrderPaise: integer("min_order_paise").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const supportClaims = pgTable("support_claims", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id")
    .notNull()
    .references(() => orders.id),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  reason: text("reason").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const productReviews = pgTable("product_reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  productId: uuid("product_id")
    .notNull()
    .references(() => products.id),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id),
  rating: integer("rating").notNull(),
  comment: text("comment").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const customRequests = pgTable("custom_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id),
  customerPhone: text("customer_phone"),
  description: text("description").notNull(),
  imageDataUrl: text("image_data_url"),
  pincode: text("pincode").notNull(),
  addressLine: text("address_line"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  status: text("status").notNull().default("dispatched"),
  nearbyRidersCount: integer("nearby_riders_count").notNull().default(3),
  assignedRiderName: text("assigned_rider_name"),
  assignedRiderPhone: text("assigned_rider_phone"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const customRequestMessages = pgTable("custom_request_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id").notNull().references(() => customRequests.id, { onDelete: "cascade" }),
  senderRole: text("sender_role").notNull(),
  senderId: uuid("sender_id").notNull(),
  message: text("message").notNull().default(""),
  mediaType: text("media_type").notNull().default("text"),
  mediaObjectKey: text("media_object_key"),
  mediaContentType: text("media_content_type"),
  mediaSizeBytes: integer("media_size_bytes"),
  durationSeconds: integer("duration_seconds"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const riders = pgTable("riders", {
  paused: boolean("paused").notNull().default(false),
  archived: boolean("archived").notNull().default(false),

  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  vehicle: text("vehicle").notNull(),
  pincode: text("pincode").notNull(),
  rating: text("rating").notNull().default("Not rated"),
  isActive: boolean("is_active").notNull().default(true),
  isOnline: boolean("is_online").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const riderAuthChallenges = pgTable("rider_auth_challenges", {
  id: uuid("id").defaultRandom().primaryKey(),
  riderId: uuid("rider_id").notNull().references(() => riders.id),
  codeHash: text("code_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const riderSessions = pgTable("rider_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  riderId: uuid("rider_id").notNull().references(() => riders.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const adminAccounts = pgTable("admin_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("admin"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const adminSessions = pgTable("admin_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  adminId: uuid("admin_id")
    .notNull()
    .references(() => adminAccounts.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});


export const paymentRefundAudits = pgTable("payment_refund_audits", {
  id: uuid("id").defaultRandom().primaryKey(),
  paymentIntentId: uuid("payment_intent_id").notNull().unique().references(() => paymentIntents.id),
  adminId: uuid("admin_id").references(() => adminAccounts.id),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  reason: text("reason").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  gatewayRefundId: text("gateway_refund_id").unique(),
  gatewayRefundStatus: text("gateway_refund_status").notNull().default("requested"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
// Pending applications have no account or session. Review consumes the row.
export const partnerApplications = pgTable("partner_applications", {
  id: uuid("id").defaultRandom().primaryKey(),
  role: text("role").$type<"merchant" | "rider">().notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  passwordHash: text("password_hash").notNull(),
  address: text("address"),
  vehicle: text("vehicle"),
  pincode: text("pincode"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex("partner_pending_email").on(table.role, table.email),
  check("partner_role", sql`${table.role} in ('merchant', 'rider')`),
]);

export const pricingConfigHistory = pgTable("pricing_config_history", {
  perKmPaise: integer("per_km_paise").notNull().default(0),
  includedMeters: integer("included_meters").notNull().default(0),
  perItemPaise: integer("per_item_paise").notNull().default(0),
  includedItems: integer("included_items").notNull().default(0),

  id: uuid("id").defaultRandom().primaryKey(),
  deliveryFeePaise: integer("delivery_fee_paise").notNull(),
  handlingFeePaise: integer("handling_fee_paise").notNull(),
  smallCartFeePaise: integer("small_cart_fee_paise").notNull(),
  freeDeliveryThresholdPaise: integer("free_delivery_threshold_paise").notNull(),
  smallCartThresholdPaise: integer("small_cart_threshold_paise").notNull(),
  changedBy: text("changed_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const checkoutPricingEvents = pgTable("checkout_pricing_events", {
  id: serial("id").primaryKey(),
  configurationId: uuid("configuration_id").references(() => pricingConfigHistory.id),
  changedBy: text("changed_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const authRateLimits = pgTable("auth_rate_limits", {
  bucketHash: text("bucket_hash").primaryKey(),
  hits: timestamp("hits", { withTimezone: true }).array().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, table => [index("auth_rate_limits_expiry_idx").on(table.expiresAt)]);

export const shopRevisions = pgTable("shop_revisions", {
  id: serial("id").primaryKey(),
  configuration: text("configuration").notNull(),
  changedBy: text("changed_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
