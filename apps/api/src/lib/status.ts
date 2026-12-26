import { validPoint, type OrderStatus, type OrderTracking } from "@omino/shared";

export function statusFromAge(
  _createdAt: Date,
  _now = new Date(),
  cancelledAt?: Date | null,
  statusOverride?: string | null,
): OrderStatus {
  if (cancelledAt) return "cancelled";
  if (
    statusOverride === "placed" ||
    statusOverride === "packing" ||
    statusOverride === "out_for_delivery" ||
    statusOverride === "delivered" ||
    statusOverride === "cancelled"
  ) {
    return statusOverride;
  }

  // Orders must never advance or complete merely because time has elapsed.
  // Admin/rider operations are the source of truth for every lifecycle change.
  return "placed";
}

export function remainingEta(
  createdAt: Date,
  etaMinutes: number,
  now = new Date(),
): number {
  const elapsed = Math.floor((now.getTime() - createdAt.getTime()) / 60_000);
  return Math.max(1, etaMinutes - elapsed);
}

export function trackingFromOrder(
  orderId: string,
  city: string,
  pincode: string,
  createdAt: Date,
  now = new Date(),
  cancelledAt?: Date | null,
  statusOverride?: string | null,
  overrideCoords?: { lat: number | null; lng: number | null },
  overrideRider?: { name: string; phone: string; vehicle: string; rating: string } | null,
  destination?: OrderTracking["customerCoords"],
): OrderTracking {
  const status = statusFromAge(createdAt, now, cancelledAt, statusOverride);
  const rider = overrideRider ?? {
    name: "Delivery partner",
    phone: "",
    vehicle: "Delivery vehicle",
    rating: "—",
  };

  // Never fabricate customer, store, or rider coordinates. The map must
  // remain unavailable until verified coordinates are supplied by the apps.
  const customerCoords = status === "out_for_delivery" && destination && validPoint(destination) ? destination : null;
  const storeCoords = null;
  const point = overrideCoords?.lat != null && overrideCoords.lng != null
    ? { lat: overrideCoords.lat, lng: overrideCoords.lng }
    : null;
  const riderCoords = status === "out_for_delivery" && validPoint(point) ? point : null;

  let progressPercent = 18;
  let headline = "Order received at OMINO store";
  let subtext = "Assigning a nearby EV delivery partner.";

  if (status === "cancelled") {
    progressPercent = 0;
    headline = "Order cancelled";
    subtext = "Any online payment has been refunded to your OMINO Wallet.";
  } else if (status === "delivered") {
    progressPercent = 100;
    headline = "Delivered at your doorstep";
    subtext = "Your OMINO crate has been handed over. Enjoy!";
  } else if (status === "out_for_delivery") {
    progressPercent = 72;
    headline = `${rider.name} is on the way`;
    subtext = "Your order has been marked as picked up by the delivery partner.";
  } else if (status === "packing") {
    progressPercent = 40;
    headline = "Packing your OMINO crate";
    subtext = "The store is preparing your order.";
  } else {
    progressPercent = 14;
  }



  return {
    progressPercent,
    headline,
    subtext,
    storeName: `OMINO Dark Store · ${city}`,
    storeCoords,
    customerCoords,
    riderCoords,
    riderLocationLive: riderCoords !== null && status === "out_for_delivery",
    rider,
  };
}
