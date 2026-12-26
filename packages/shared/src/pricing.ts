export const DELIVERY_FEE_PAISE = 2500;
export const HANDLING_FEE_PAISE = 600;
export const SMALL_CART_FEE_PAISE = 2000;
export const FREE_DELIVERY_THRESHOLD_PAISE = 19900;
export const SMALL_CART_THRESHOLD_PAISE = 9900;

export type PricingConfig = {
  perKmPaise?: number;
  includedMeters?: number;
  perItemPaise?: number;
  includedItems?: number;

  deliveryFeePaise: number;
  handlingFeePaise: number;
  smallCartFeePaise: number;
  freeDeliveryThresholdPaise: number;
  smallCartThresholdPaise: number;
};

export const DEFAULT_PRICING_CONFIG: Readonly<PricingConfig> = Object.freeze({
  perKmPaise: 0,
  includedMeters: 0,
  perItemPaise: 0,
  includedItems: 0,
  deliveryFeePaise: DELIVERY_FEE_PAISE,
  handlingFeePaise: HANDLING_FEE_PAISE,
  smallCartFeePaise: SMALL_CART_FEE_PAISE,
  freeDeliveryThresholdPaise: FREE_DELIVERY_THRESHOLD_PAISE,
  smallCartThresholdPaise: SMALL_CART_THRESHOLD_PAISE,
});

export type CouponDef = {
  code: string;
  label: string;
  description: string;
  minOrderPaise: number;
};

export const AVAILABLE_COUPONS: CouponDef[] = [
  {
    code: "OMINO50",
    label: "Flat ₹50 OFF",
    description: "Save ₹50 on orders ₹299 and above",
    minOrderPaise: 29900,
  },
  {
    code: "FIRST20",
    label: "20% OFF up to ₹40",
    description: "First order only · ₹149 minimum",
    minOrderPaise: 14900,
  },
  {
    code: "FREEDEL",
    label: "Free Delivery",
    description: "Waives the delivery fee on orders ₹99+",
    minOrderPaise: 9900,
  },
];

export type Bill = {
  pricing?: Readonly<PricingConfig>;
  distanceChargePaise?: number;
  itemChargePaise?: number;
  distanceMeters?: number;
  needsDeliveryPoint?: boolean;
  itemTotalPaise: number;
  deliveryFeePaise: number;
  handlingFeePaise: number;
  smallCartFeePaise: number;
  discountPaise: number;
  tipPaise: number;
  cashbackPaise: number;
  couponCode: string | null;
  grandTotalPaise: number;
};

export function calculateBill(
  itemTotalPaise: number,
  couponCode?: string | null,
  tipPaise = 0,
  hasOminoPass = false,
  pricing: Readonly<PricingConfig> = DEFAULT_PRICING_CONFIG,
  usage: {items:number; meters?:number} = {items:0},
): Bill {
  const normalizedCode = couponCode?.trim().toUpperCase() || null;
  const safeTip = itemTotalPaise === 0 ? 0 : Math.max(0, Math.round(tipPaise));

  const distanceCharge = Math.round(Math.max(0,(usage.meters ?? 0)-(pricing.includedMeters ?? 0)) * (pricing.perKmPaise ?? 0) / 1000);
  const itemCharge = Math.max(0,usage.items-(pricing.includedItems ?? 0)) * (pricing.perItemPaise ?? 0);
  let deliveryFeePaise =
    itemTotalPaise === 0 ||
    hasOminoPass ||
    itemTotalPaise >= pricing.freeDeliveryThresholdPaise
      ? 0
      : pricing.deliveryFeePaise + distanceCharge;
  const handlingFeePaise =
    itemTotalPaise === 0 || hasOminoPass ? 0 : pricing.handlingFeePaise + itemCharge;
  const smallCartFeePaise =
    itemTotalPaise > 0 && itemTotalPaise < pricing.smallCartThresholdPaise
      ? pricing.smallCartFeePaise
      : 0;
  const cashbackPaise = 0;

  let discountPaise = 0;
  let appliedCoupon: string | null = null;

  if (itemTotalPaise > 0 && normalizedCode) {
    if (normalizedCode === "OMINO50" && itemTotalPaise >= 29900) {
      discountPaise = 5000;
      appliedCoupon = "OMINO50";
    } else if (normalizedCode === "FIRST20" && itemTotalPaise >= 14900) {
      discountPaise = Math.min(4000, Math.round(itemTotalPaise * 0.2));
      appliedCoupon = "FIRST20";
    } else if (normalizedCode === "FREEDEL" && itemTotalPaise >= 9900) {
      deliveryFeePaise = 0;
      appliedCoupon = "FREEDEL";
    }
  }

  const rawTotal =
    itemTotalPaise +
    deliveryFeePaise +
    handlingFeePaise +
    smallCartFeePaise +
    safeTip -
    discountPaise;

  return {
    ...(pricing.perKmPaise ? {distanceChargePaise:deliveryFeePaise ? distanceCharge : 0,
      distanceMeters:usage.meters, needsDeliveryPoint:usage.meters === undefined && !hasOminoPass &&
        itemTotalPaise > 0 && itemTotalPaise < pricing.freeDeliveryThresholdPaise && appliedCoupon !== "FREEDEL"} : {}),
    ...(pricing.perItemPaise ? {itemChargePaise:handlingFeePaise ? itemCharge : 0} : {}),
    itemTotalPaise,
    deliveryFeePaise,
    handlingFeePaise,
    smallCartFeePaise,
    discountPaise,
    tipPaise: safeTip,
    cashbackPaise,
    couponCode: appliedCoupon,
    grandTotalPaise: Math.max(0, rawTotal),
  };
}

export function formatInr(paise: number): string {
  return `₹${(paise / 100).toFixed(paise % 100 === 0 ? 0 : 2)}`;
}

export function discountPercent(pricePaise: number, mrpPaise: number): number {
  if (mrpPaise <= pricePaise) return 0;
  return Math.round(((mrpPaise - pricePaise) / mrpPaise) * 100);
}
