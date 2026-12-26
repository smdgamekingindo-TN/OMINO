import type {
  AddressInput,
  CustomRequestInput,
  PlaceOrderInput,
} from "./schemas";
import type {
  Address,
  AppNotification,
  AuthSession,
  Cart,
  Category,
  CustomRequest,
  CustomRequestMessage,
  DynamicCoupon,
  HomePayload,
  NearbyRiderMatch,
  Order,
  Product,
  ProductReview,
  Serviceability,
  SupportClaim,
  User,
} from "./types";

export type ClientOptions = {
  baseUrl: string;
  getToken?: () => string | null | Promise<string | null>;
  getCartId?: () => string | null | Promise<string | null>;
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createApiClient(options: ClientOptions) {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (!(typeof FormData !== "undefined" && init.body instanceof FormData)) headers.set("Content-Type", "application/json");
    const token = options.getToken ? await options.getToken() : null;
    const cartId = options.getCartId ? await options.getCartId() : null;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (cartId) headers.set("X-Cart-Id", cartId);

    const response = await fetch(`${options.baseUrl}${path}`, {
      ...init,
      headers,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ApiError(response.status, data.error ?? "Request failed");
    }
    return data as T;
  }

  return {
    health: () => request<{ ok: boolean }>("/health"),
    legacyRequestPhoneOtp: (phone: string) => request<{ ok: boolean; channel?: "sms" | "whatsapp" | "test" | "unconfigured"; devOtp?: string }>("/auth/otp/request", { method: "POST", body: JSON.stringify({ phone }) }),
    legacyVerifyPhoneOtp: (phone: string, code: string, cartId?: string) => request<AuthSession>("/auth/otp/verify", { method: "POST", body: JSON.stringify({ phone, code, cartId }) }),
    register: (input: { email: string; password: string; name?: string }) => request<{ ok: boolean; devOtp?: string }>("/auth/register", { method: "POST", body: JSON.stringify(input) }),
    requestEmailOtp: (email: string) => request<{ ok: boolean; devOtp?: string }>("/auth/email/otp/request", { method: "POST", body: JSON.stringify({ email }) }),
    requestLegacyEmailMigration: (email: string) => request<{ ok: boolean; devOtp?: string }>("/auth/migrate/email/request", { method: "POST", body: JSON.stringify({ email }) }),
    verifyLegacyEmailMigration: (email: string, code: string, password: string) => request<{ ok: boolean; user: User }>("/auth/migrate/email/verify", { method: "POST", body: JSON.stringify({ email, code, password }) }),
    verifyEmailOtp: (email: string, code: string, cartId?: string) => request<AuthSession>("/auth/email/otp/verify", { method: "POST", body: JSON.stringify({ email, code, cartId }) }),
    login: (email: string, password: string, cartId?: string) => request<AuthSession>("/auth/login", { method: "POST", body: JSON.stringify({ email, password, cartId }) }),
    forgotPassword: (email: string) => request<{ ok: boolean }>("/auth/password/forgot", { method: "POST", body: JSON.stringify({ email }) }),
    resetPassword: (token: string, password: string) => request<{ ok: boolean }>("/auth/password/reset", { method: "POST", body: JSON.stringify({ token, password }) }),
    logoutEverywhere: () => request<{ ok: boolean }>("/auth/logout-all", { method: "POST" }),
    me: () => request<{ user: User }>("/me"),
    updateProfile: (name: string) =>
      request<{ user: User }>("/me", {
        method: "PATCH",
        body: JSON.stringify({ name }),
      }),
    subscribePass: () =>
      request<{ user: User }>("/pass/subscribe", { method: "POST" }),
    checkPoint: async (point: {lat:number;lng:number}): Promise<Serviceability | null> => {
      try {
        const result = await request<Serviceability & {needsPincode?:boolean}>("/serviceability", {
          method:"POST", body:JSON.stringify(point),
        });
        if (result.needsPincode) return null;
        if (typeof result.serviceable !== "boolean") throw Error("Invalid delivery response");
        return result;
      } catch (error) {
        // Older origins only support the postal check during rollout.
        if (error instanceof ApiError && [404,405].includes(error.status)) return null;
        throw error;
      }
    },
    serviceability: (pincode: string) =>
      request<Serviceability>(`/serviceability?pincode=${pincode}`),
    home: (pincode?: string) =>
      request<HomePayload>(pincode ? `/home?pincode=${pincode}` : "/home"),
    categories: () => request<{ categories: Category[] }>("/categories"),
    categoryProducts: (id: string) =>
      request<{ category: Category; products: Product[] }>(
        `/categories/${id}/products`,
      ),
    product: (id: string) => request<{ product: Product }>(`/products/${id}`),
    search: (q: string) =>
      request<{ query: string; products: Product[] }>(
        `/search?q=${encodeURIComponent(q)}`,
      ),
    getCart: () => request<{ cart: Cart }>("/cart"),
    quoteCart: (couponCode: string | null, tipPaise: number, addressId?:string) => request<{ bill: Cart["bill"] }>("/cart/quote", { method: "POST", body: JSON.stringify({ couponCode, tipPaise, addressId }) }),
    setCartItem: (productId: string, quantity: number) =>
      request<{ cart: Cart }>("/cart", {
        method: "POST",
        body: JSON.stringify({ productId, quantity }),
      }),
    clearCart: () => request<{ cart: Cart }>("/cart", { method: "DELETE" }),
    addresses: () => request<{ addresses: Address[] }>("/addresses"),
    createAddress: (input: AddressInput) =>
      request<{ address: Address }>("/addresses", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    updateAddress: (id: string, input: AddressInput) =>
      request<{ address: Address }>(`/addresses/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    deleteAddress: (id: string) =>
      request<{ ok: boolean }>(`/addresses/${id}`, {
        method: "DELETE",
      }),
    placeOrder: async (input: PlaceOrderInput) => {
      try {
        const result = await request<{ order: Order }>("/orders", {
          method: "POST", body: JSON.stringify(input),
        });
        if (!result.order?.id) throw new Error("Missing order confirmation");
        return result;
      } catch (error) {
        if (error instanceof ApiError && error.status < 500) throw error;
        throw new Error("We couldn’t confirm checkout. Check My Orders before trying again.");
      }
    },
    orders: () => request<{ orders: Order[] }>("/orders"),
    order: (id: string) => request<{ order: Order }>(`/orders/${id}`),
    sharePosition:(id:string,point:{lat:number;lng:number}|null)=>request<{ok:boolean}>(`/orders/${id}/meeting-point`,{method:"POST",body:JSON.stringify({point})}),
    reviewRider: (id:string, stars:number, review:string) =>
      request<{ok:boolean}>(`/orders/${id}/rider-review`,{method:"POST",body:JSON.stringify({stars,review})}),
    cancelOrder: (id: string) =>
      request<{ order: Order; user: User }>(`/orders/${id}/cancel`, {
        method: "POST",
      }),
    notifications: () =>
      request<{ notifications: AppNotification[]; unreadCount: number }>(
        "/notifications",
      ),
    markNotificationRead: (id: string) =>
      request<{ ok: boolean }>(`/notifications/${id}/read`, { method: "POST" }),
    markAllNotificationsRead: () =>
      request<{ ok: boolean }>("/notifications/read-all", { method: "POST" }),
    coupons: () => request<{ coupons: DynamicCoupon[] }>("/coupons"),
    submitClaim: (orderId: string, reason: string, amountPaise: number) =>
      request<{ claim: SupportClaim }>(`/orders/${orderId}/claim`, {
        method: "POST",
        body: JSON.stringify({ reason, amountPaise }),
      }),
    productReviews: (productId: string) =>
      request<{ reviews: ProductReview[]; averageRating: number }>(
        `/products/${productId}/reviews`,
      ),
    submitReview: (productId: string, rating: number, comment: string) =>
      request<{ review: ProductReview }>(`/products/${productId}/reviews`, {
        method: "POST",
        body: JSON.stringify({ rating, comment }),
      }),
    customRequests: () =>
      request<{ requests: CustomRequest[] }>("/requests"),
    customRequestMessages: (id: string) =>
      request<{ messages: CustomRequestMessage[] }>(`/requests/${id}/messages`),
    markCustomRequestMessagesRead: (id: string) =>
      request<{ ok: boolean; readAt: string }>(`/requests/${id}/messages/read`, { method: "POST" }),
    sendCustomRequestMedia: (id: string, body: FormData) =>
      request<{ message: CustomRequestMessage }>(`/requests/${id}/messages/media`, {
        method: "POST", body,
      }),
    sendCustomRequestMessage: (id: string, message: string) =>
      request<{ message: CustomRequestMessage }>(`/requests/${id}/messages`, {
        method: "POST", body: JSON.stringify({ message }),
      }),
    createCustomRequest: (input: CustomRequestInput) =>
      request<{ request: CustomRequest; nearbyRiders: NearbyRiderMatch[] }>(
        "/requests",
        {
          method: "POST",
          body: JSON.stringify(input),
        },
      ),
    paymentStatus: () =>
      request<{ razorpayConfigured: boolean; keyId: string | null }>(
        "/payments/config",
      ),
    createPaymentOrder: (amountPaise: number, receipt?: string, purpose: "order" | "wallet" = "order") =>
      request<{ id: string; amount: number; currency: string; keyId: string }>(
        "/payments/create-order",
        {
          method: "POST",
          body: JSON.stringify({ amountPaise, receipt, purpose }),
        },
      ),
    verifyPayment: (payload: {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
      purpose?: "order" | "wallet";
      amountPaise?: number;
    }) =>
      request<{ ok: boolean; verified: boolean }>("/payments/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
