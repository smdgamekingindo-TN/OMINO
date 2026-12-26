import type { Bill } from "./pricing";

export type OrderStatus =
  | "placed"
  | "packing"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";
export type PaymentMethod = "wallet" | "cod" | "razorpay";

export type User = {
  id: string;
  phone: string;
  email?: string | null;
  name: string | null;
  walletBalancePaise: number;
  hasOminoPass: boolean;
};

export type Serviceability = {
  needsLocation?: boolean;
  zoneName?: string;
  pincode: string;
  serviceable: boolean;
  city: string | null;
  etaMinutes: number | null;
  message: string;
};

export type Category = {
  imageUrl?: string | null;
  id: string;
  slug: string;
  name: string;
  emoji: string;
  tint: string;
  parentId: string | null;
  children?: Category[];
};

export type ProductVariant = {
  id: string;
  unit: string;
  pricePaise: number;
  mrpPaise: number;
};

export type Merchant = { id: string; name: string; phone: string; email: string; address: string; isActive: boolean; createdAt: string };

export type Product = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  unit: string;
  description: string;
  emoji: string;
  tint: string;
  imageUrl?: string | null;
  pricePaise: number;
  mrpPaise: number;
  categoryId: string;
  categoryName: string;
  merchantId?: string;
  merchantName?: string;
  isBestseller?: boolean;
  isDeal?: boolean;
  variants?: ProductVariant[];
};

export type ComboCrate = {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  tint: string;
  items: {
    productId: string;
    name: string;
    unit: string;
    emoji: string;
    pricePaise: number;
  }[];
  bundlePricePaise: number;
  mrpPaise: number;
};

export type Banner = {
  imageUrl?: string | null;
  id: string;
  title: string;
  subtitle: string;
  tint: string;
  emoji: string;
};

export type HomePayload = {
  filters?: import("./shop").Shop["filters"];
  showBuyAgain?: boolean;
  etaMinutes: number;
  storeName?: string;
  banners: Banner[];
  categories: Category[];
  combos?: ComboCrate[];
  shelves: {
    endsAt?: string | null;
    id: string;
    title: string;
    categoryId?: string;
    products: Product[];
  }[];
};

export type CartItem = {
  product: Product;
  quantity: number;
  lineTotalPaise: number;
};

export type Cart = {
  id: string;
  items: CartItem[];
  itemCount: number;
  bill: Bill;
};

export type Address = {
  id: string;
  label: string;
  line1: string;
  line2: string;
  landmark: string;
  pincode: string;
  city: string;
};

export type OrderItem = {
  productId: string;
  name: string;
  unit: string;
  emoji: string;
  quantity: number;
  pricePaise: number;
};

export type LatLng = {
  lat: number;
  lng: number;
};

export type OrderTracking = {
  progressPercent: number;
  headline: string;
  subtext: string;
  storeName: string;
  storeCoords: LatLng | null;
  customerCoords: LatLng | null;
  riderCoords: LatLng | null;
  customerLive?: boolean;
  riderLocationLive: boolean;
  rider: {
    name: string;
    phone: string;
    vehicle: string;
    rating: string;
  };
};

export type Order = {
  deliveryOtp?: string;
  riderStars?: number | null;
  riderReview?: string | null;
  id: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: "paid" | "pending" | "refunded";
  codCollectedAt?: string | null;
  codCollectedAmountPaise?: number | null;
  codCollectedByRiderId?: string | null;
  merchantReady?: boolean;
  etaMinutes: number;
  createdAt: string;
  address: Address;
  items: OrderItem[];
  bill: Bill;
  tracking?: OrderTracking;
};

export type AuthSession = {
  token: string;
  user: User;
  cart: Cart;
  devOtp?: string;
};

export type AdminServiceArea = {
  id: string;
  pincode: string;
  city: string;
  storeName: string;
  etaMinutes: number;
};

export type AdminOrder = Order & {
  customerPhone: string;
  customerName: string | null;
};

export type AdminStats = {
  revenuePaise: number;
  totalOrders: number;
  activeOrders: number;
  totalProducts: number;
  serviceAreasCount: number;
};

export type AppNotification = {
  id: string;
  title: string;
  body: string;
  type: string;
  orderId: string | null;
  isRead: boolean;
  createdAt: string;
};

export type AdminUserSummary = {
  id: string;
  phone: string;
  name: string | null;
  walletBalancePaise: number;
  hasOminoPass: boolean;
  createdAt: string;
};

export type DynamicCoupon = {
  id: string;
  code: string;
  label: string;
  description: string;
  discountType: "flat" | "percent" | "free_delivery";
  discountValue: number;
  maxDiscountPaise: number;
  minOrderPaise: number;
  isActive: boolean;
};

export type SupportClaim = {
  id: string;
  orderId: string;
  userId: string;
  customerPhone?: string;
  reason: string;
  amountPaise: number;
  status: "open" | "approved" | "rejected";
  createdAt: string;
};

export type ProductReview = {
  id: string;
  productId: string;
  author: string;
  rating: number;
  comment: string;
  createdAt: string;
};

export type NearbyRiderMatch = {
  name: string;
  phone: string;
  vehicle: string;
  distanceKm: number;
  etaMinutes: number;
};

export type CustomRequest = {
  id: string;
  description: string;
  imageDataUrl: string | null;
  pincode: string;
  addressLine: string | null;
  customerPhone: string | null;
  status: "scanning" | "dispatched" | "accepted" | "completed" | "cancelled";
  nearbyRidersCount: number;
  assignedRiderName: string | null;
  assignedRiderPhone: string | null;
  createdAt: string;
};

export type CustomRequestMessage = {
  id: string;
  requestId: string;
  senderRole: "customer" | "rider";
  senderId: string;
  message: string;
  mediaType: "text" | "image" | "audio";
  mediaUrl: string | null;
  mediaContentType: string | null;
  mediaSizeBytes: number | null;
  durationSeconds: number | null;
  readAt: string | null;
  createdAt: string;
};

export type RiderProfile = {
  id: string;
  name: string;
  phone: string;
  vehicle: string;
  pincode: string;
  rating: string;
  isActive: boolean;
  createdAt: string;
};
