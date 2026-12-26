import { z } from "zod";

export const phoneSchema = z
  .string()
  .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number");

export const pincodeSchema = z.string().regex(/^\d{6}$/, "Enter a 6-digit pincode");

export const legacyPhoneOtpRequestSchema = z.object({ phone: phoneSchema, cartId: z.string().uuid().optional() });
export const legacyPhoneOtpVerifySchema = z.object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/, "Enter the 6-digit OTP"), cartId: z.string().uuid().optional() });

export const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
export const registerSchema = z.object({ email: emailSchema, password: z.string().min(10).max(128), name: z.string().trim().min(1).max(60).optional() });
export const emailOtpRequestSchema = z.object({ email: emailSchema });
export const legacyEmailMigrationRequestSchema = z.object({ email: emailSchema });
export const legacyEmailMigrationVerifySchema = z.object({
  email: emailSchema,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit OTP"),
  password: z.string().min(10).max(128),
});
export const emailOtpVerifySchema = z.object({ email: emailSchema, code: z.string().regex(/^\d{6}$/, "Enter the 6-digit OTP"), cartId: z.string().uuid().optional() });
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128), cartId: z.string().uuid().optional() });
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({ token: z.string().min(32).max(256), password: z.string().min(10).max(128) });

export const deliveryPointSchema = z.object({lat:z.number().min(-90).max(90), lng:z.number().min(-180).max(180)});
export const addressInputSchema = z.object({
  deliveryPoint: deliveryPointSchema.optional(),
  label: z.string().min(1).max(40).default("Home"),
  line1: z.string().min(3).max(120),
  line2: z.string().max(120).optional().default(""),
  landmark: z.string().max(80).optional().default(""),
  pincode: pincodeSchema,
  city: z.string().min(2).max(60).default("Bengaluru"),
});

export const cartItemInputSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(0).max(20),
});

export const placeOrderSchema = z.object({
  recipient: z.object({name:z.string().trim().min(1).max(80),phone:z.string().regex(/^[6-9]\d{9}$/)}).optional(),
  // Optional for compatibility with already-deployed clients.
  idempotencyKey: z.string().uuid().transform(value => value.toLowerCase()).optional(),
  expectedTotalPaise: z.number().int().nonnegative().optional(),
  addressId: z.string().uuid(),
  paymentMethod: z.enum(["wallet", "cod", "razorpay"]),
  couponCode: z.string().trim().max(24).optional(),
  tipPaise: z.number().int().min(0).max(50000).optional(),
  gatewayOrderId: z.string().trim().max(80).optional(),
  gatewayPaymentId: z.string().trim().max(80).optional(),
  gatewaySignature: z.string().trim().max(200).optional(),
});

export const walletTopupSchema = z.object({
  amountPaise: z.number().int().min(1000).max(1000000),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

export const adminMerchantInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(20).optional().default(""),
  email: emailSchema,
  password: z.string().min(10).max(128),
  address: z.string().trim().max(240).optional().default(""),
});

export const adminMerchantCredentialsSchema = z.object({
  email: emailSchema,
  password: z.string().min(10).max(128),
});

const catalogImage = z.string().max(1_500_000)
  .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/, "Choose a JPEG, PNG or WebP image")
  .refine(data => {
    const [header, bytes] = data.split(",");
    if (!bytes || bytes.length % 4 !== 0) return false;
    if (header === "data:image/png;base64") return bytes.startsWith("iVBORw0KGgo");
    if (header === "data:image/jpeg;base64") return bytes.startsWith("/9j/");
    return bytes.startsWith("UklGR") && bytes.slice(12, 16) === "RUJQ";
  }, "Image data does not match its format").nullable();

export const adminCategoryImageSchema = z.object({ imageDataUrl: catalogImage });

export const adminProductInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  brand: z.string().trim().min(1).max(60),
  unit: z.string().trim().min(1).max(30),
  description: z.string().trim().max(300).optional(),
  emoji: z.string().trim().max(8).default(""),
  tint: z.string().trim().min(4).max(16).default("#ECFDF3"),
  imageDataUrl: catalogImage.optional(),
  pricePaise: z.number().int().min(100),
  mrpPaise: z.number().int().min(100),
  categoryId: z.string().uuid(),
  merchantId: z.string().uuid().optional(),
  isBestseller: z.boolean().optional().default(false),
  isDeal: z.boolean().optional().default(false),
});

export const adminProductPatchSchema = adminProductInputSchema.pick({
  name: true,
  brand: true,
  unit: true,
  description: true,
  categoryId: true,
}).partial().extend({
  pricePaise: z.number().int().min(100).optional(),
  mrpPaise: z.number().int().min(100).optional(),
  isBestseller: z.boolean().optional(),
  isDeal: z.boolean().optional(),
  imageDataUrl: catalogImage.optional(),
});

export const adminOrderStatusSchema = z.object({
  status: z.enum([
    "placed",
    "packing",
    "out_for_delivery",
    "delivered",
    "cancelled",
  ]),
});

export const adminBannerInputSchema = z.object({
  imageDataUrl: catalogImage.optional(),
  title: z.string().trim().min(2).max(60),
  subtitle: z.string().trim().min(2).max(100),
  tint: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default("#1f4d3a"),
  emoji: z.string().trim().max(8).default(""),
});

export const adminBannerPatchSchema = z.object({
  imageDataUrl: catalogImage.optional(),
  title: z.string().trim().min(2).max(60).optional(),
  subtitle: z.string().trim().min(2).max(100).optional(),
  tint: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  emoji: z.string().trim().max(8).optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
}).refine((value) => Object.keys(value).length > 0, "Provide at least one banner field");

export const adminServiceAreaInputSchema = z.object({
  pincode: pincodeSchema,
  city: z.string().trim().min(2).max(60),
  storeName: z.string().trim().min(2).max(80),
  etaMinutes: z.number().int().min(5).max(60).default(10),
});

export const adminBroadcastSchema = z.object({
  title: z.string().trim().min(2).max(80),
  body: z.string().trim().min(2).max(240),
  userId: z.string().uuid().optional(),
});

export const riderLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const adminCouponInputSchema = z.object({
  code: z.string().trim().min(3).max(24),
  label: z.string().trim().min(2).max(60),
  description: z.string().trim().min(2).max(140),
  discountType: z.enum(["flat", "percent", "free_delivery"]).default("flat"),
  discountValue: z.number().int().min(0).max(100000),
  maxDiscountPaise: z.number().int().min(0).max(100000).default(5000),
  minOrderPaise: z.number().int().min(0).max(500000).default(0),
});

export const supportClaimInputSchema = z.object({
  reason: z.string().trim().min(3).max(240),
  amountPaise: z.number().int().min(100).max(500000),
});

export const productReviewInputSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(280).optional().default(""),
});

export const customRequestInputSchema = z.object({
  description: z.string().trim().min(3).max(500),
  imageDataUrl: z.string().max(1_500_000).nullable().optional(),
  pincode: pincodeSchema,
  addressLine: z.string().trim().max(200).optional(),
  contactPhone: z.string().trim().max(20).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export const adminRiderInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  phone: z.string().trim().min(6).max(20),
  vehicle: z.string().trim().min(2).max(60),
  pincode: pincodeSchema,
});

export const adminRiderCreateSchema = adminRiderInputSchema.extend({ email: emailSchema, password: z.string().min(10).max(128) });
export const riderLoginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
export const merchantLoginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });

export const adminAssignRiderSchema = z.object({
  riderId: z.string().uuid().nullable(),
});

export const adminBulkProductsSchema = z.object({
  items: z
    .array(
      z.object({
        name: z.string().trim().min(2).max(120),
        brand: z.string().trim().min(1).max(60).default("OMINO"),
        unit: z.string().trim().min(1).max(40).default("1 pc"),
        emoji: z.string().trim().min(1).max(16).default("📦"),
        tint: z.string().trim().min(4).max(20).default("#ECFDF3"),
        pricePaise: z.number().int().min(100),
        mrpPaise: z.number().int().min(100),
        categoryId: z.string().uuid().optional(),
        categoryHint: z.string().trim().optional(),
        imageDataUrl: z.null({ invalid_type_error: "Upload photos through the single-product endpoint" }).optional(),
      }),
    )
    .min(1)
    .max(500),
});

export const adminBulkRidersSchema = z.object({
  riders: z.array(adminRiderInputSchema).min(1).max(500),
});

export const adminLoginSchema = z.object({
  email: z.string().trim().email().max(120),
  password: z.string().min(6).max(120),
});

export const adminCategoryInputSchema = z.object({
  imageDataUrl: catalogImage.optional(),
  name: z.string().trim().min(2).max(60),
  parentId: z.string().uuid().nullable().optional(),
  tint: z.string().trim().min(4).max(20).default("#ECFDF3"),
});

export const paymentVerifySchema = z.object({
  razorpay_order_id: z.string().trim().min(4),
  razorpay_payment_id: z.string().trim().min(4),
  razorpay_signature: z.string().trim().min(10),
  purpose: z.enum(["order", "wallet"]).default("order"),
  amountPaise: z.number().int().min(100).optional(),
});

export type CustomRequestInput = z.infer<typeof customRequestInputSchema>;
export type Phone = z.infer<typeof phoneSchema>;
export type AddressInput = z.infer<typeof addressInputSchema>;
export type CartItemInput = z.infer<typeof cartItemInputSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
export type WalletTopupInput = z.infer<typeof walletTopupSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

const partnerPhone = z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number");
export const partnerApplicationSchema = z.discriminatedUnion("role", [
  adminRiderCreateSchema.extend({ role: z.literal("rider"), phone: partnerPhone }).strict(),
  adminMerchantInputSchema.extend({
    role: z.literal("merchant"),
    phone: partnerPhone,
    address: z.string().trim().min(6).max(240),
  }).strict(),
]);
