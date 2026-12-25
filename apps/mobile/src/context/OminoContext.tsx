import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  Address,
  AddressInput,
  AuthSession,
  AppNotification,
  Cart,
  ComboCrate,
  HomePayload,
  Order,
  PlaceOrderInput,
  Serviceability,
  User,
} from "@omino/shared";
import { ApiError, createCheckoutRetry } from "@omino/shared";
import { api, mobileStorage, API_URL } from "@/lib/api";

type OminoContextValue = {
  home: HomePayload | null;
  cart: Cart | null;
  user: User | null;
  addresses: Address[];
  orders: Order[];
  pincode: string;
  serviceability: Serviceability | null;
  loading: boolean;
  error: string | null;
  retryInit: () => Promise<void>;
  favorites: string[];
  toggleFavorite: (productId: string) => void;
  isFavorite: (productId: string) => boolean;
  couponCode: string | null;
  setCouponCode: (code: string | null) => void;
  tipPaise: number;
  setTipPaise: (tip: number) => void;
  checkPincode: (pincode: string) => Promise<Serviceability>;
  setItemQty: (productId: string, quantity: number) => Promise<void>;
  clearCart: () => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<{ devOtp?: string }>;
  requestEmailOtp: (email: string) => Promise<{ devOtp?: string }>;
  verifyEmailOtp: (email: string, code: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  forgotPassword: (email: string) => Promise<void>;
  requestLegacyEmailMigration: (email: string) => Promise<{ devOtp?: string }>;
  verifyLegacyEmailMigration: (email: string, code: string, password: string) => Promise<void>;
  legacyRequestPhoneOtp: (phone: string) => Promise<{ devOtp?: string; channel?: string }>;
  legacyVerifyPhoneOtp: (phone: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (name: string) => Promise<void>;
  topupWallet: (payload: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => Promise<void>;
  subscribePass: () => Promise<void>;
  addComboCrate: (crate: ComboCrate) => Promise<void>;
  saveAddress: (input: AddressInput) => Promise<Address>;
  removeAddress: (id: string) => Promise<void>;
  placeOrder: (input: PlaceOrderInput) => Promise<Order>;
  cancelOrder: (id: string) => Promise<Order>;
  reorder: (order: Order) => Promise<void>;
  refreshOrders: () => Promise<void>;
  refreshOrder: (id: string) => Promise<Order>;
  notifications: AppNotification[];
  unreadCount: number;
  notificationsError: string | null;
  latestToast: AppNotification | null;
  dismissToast: () => void;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  getQty: (productId: string) => number;
};

const OminoContext = createContext<OminoContextValue | null>(null);

export function OminoProvider({ children }: { children: React.ReactNode }) {
  const [home, setHome] = useState<HomePayload | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [checkoutRetry] = useState(() => createCheckoutRetry<Order>());
  const [user, setUser] = useState<User | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [pincode, setPincode] = useState<string>(mobileStorage.getPincode());
  const [serviceability, setServiceability] = useState<Serviceability | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [tipPaise, setTipPaise] = useState<number>(0);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [latestToast, setLatestToast] = useState<AppNotification | null>(null);
  const seenNotifIds = React.useRef<Set<string>>(new Set());
  const readNotifIds = React.useRef<Set<string>>(new Set());
  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const notificationsRefreshInFlight = React.useRef(false);
  const notificationsSessionVersion = React.useRef(0);
  const customerSessionVersion = React.useRef(0);
  const ordersRefreshVersion = React.useRef(0);
  const orderRefreshVersions = React.useRef(new Map<string, number>());

  const toggleFavorite = useCallback((productId: string) => {
    const next = favorites.includes(productId)
      ? favorites.filter((id) => id !== productId)
      : [...favorites, productId];
    setFavorites(next);
    void mobileStorage.setFavorites(next).catch(() => undefined);
  }, [favorites]);

  const isFavorite = useCallback(
    (productId: string) => favorites.includes(productId),
    [favorites],
  );

  const syncCart = useCallback((nextCart: Cart) => {
    setCart(nextCart);
    void mobileStorage.setCartId(nextCart.id).catch(() => undefined);
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (notificationsRefreshInFlight.current) return;
    notificationsRefreshInFlight.current = true;
    const sessionVersion = notificationsSessionVersion.current;
    try {
      await mobileStorage.initialize();
      const token = mobileStorage.getToken();
      if (!token) {
        notificationsSessionVersion.current += 1;
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = null;
        setNotifications([]);
        setUnreadCount(0);
        setNotificationsError(null);
        setLatestToast(null);
        seenNotifIds.current.clear();
        readNotifIds.current.clear();
        return;
      }
      const res = await api.notifications();
      if (
        sessionVersion !== notificationsSessionVersion.current ||
        token !== mobileStorage.getToken()
      ) return;
      const nextNotifications = res.notifications.map((notification) =>
        readNotifIds.current.has(notification.id)
          ? { ...notification, isRead: true }
          : notification,
      );
      setNotifications(nextNotifications);
      setUnreadCount(nextNotifications.filter((notification) => !notification.isRead).length);
      setNotificationsError(null);
      const newestUnread = nextNotifications.find(
        (n) => !n.isRead && !seenNotifIds.current.has(n.id),
      );
      for (const n of nextNotifications) seenNotifIds.current.add(n.id);
      if (newestUnread) {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setLatestToast(newestUnread);
        toastTimer.current = setTimeout(() => {
          setLatestToast((cur) => (cur?.id === newestUnread.id ? null : cur));
          toastTimer.current = null;
        }, 4500);
      }
    } catch (error) {
      if (sessionVersion === notificationsSessionVersion.current) {
        setNotificationsError(
          error instanceof Error ? error.message : "Unable to refresh notifications.",
        );
      }
    } finally {
      notificationsRefreshInFlight.current = false;
    }
  }, []);

  const markNotificationRead = useCallback(async (id: string) => {
    await api.markNotificationRead(id);
    readNotifIds.current.add(id);
    setNotifications((prev) => {
      const wasUnread = prev.some((notification) => notification.id === id && !notification.isRead);
      if (wasUnread) setUnreadCount((count) => Math.max(0, count - 1));
      return prev.map((notification) =>
        notification.id === id ? { ...notification, isRead: true } : notification,
      );
    });
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    await api.markAllNotificationsRead();
    setNotifications((prev) => {
      for (const notification of prev) readNotifIds.current.add(notification.id);
      return prev.map((notification) => ({ ...notification, isRead: true }));
    });
    setUnreadCount(0);
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const initial = setTimeout(refreshNotifications, 0);
    const timer = setInterval(refreshNotifications, 8000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = null;
    };
  }, [refreshNotifications, user?.id]);

  const loadAuthedData = useCallback(async () => {
    await mobileStorage.initialize();
    const token = mobileStorage.getToken();
    if (!token) return;
    const sessionVersion = customerSessionVersion.current;
    try {
      const [meRes, addrRes, ordRes] = await Promise.all([
        api.me(),
        api.addresses(),
        api.orders(),
      ]);
      // Never let a previous account's in-flight response repopulate state
      // after logout or a subsequent sign-in.
      if (sessionVersion !== customerSessionVersion.current || token !== mobileStorage.getToken()) return;
      setUser(meRes.user);
      setAddresses(addrRes.addresses);
      setOrders(ordRes.orders);
    } catch (error) {
      if (sessionVersion !== customerSessionVersion.current || token !== mobileStorage.getToken()) return;
      // A temporary network/server failure must not sign the customer out.
      // Only discard the saved session when the API explicitly rejects it.
      if (error instanceof ApiError && error.status === 401) {
        setCart(null);
        await Promise.all([mobileStorage.setToken(null), mobileStorage.setCartId(null)]);
        if (sessionVersion === customerSessionVersion.current) {
          customerSessionVersion.current += 1;
          setUser(null);
          setAddresses([]);
          setOrders([]);
        }
        return;
      }
      throw error;
    }
  }, []);

  const checkPincode = useCallback(async (pin: string) => {
    const [res, homeRes] = await Promise.all([
      api.serviceability(pin),
      api.home(pin).catch(() => null),
    ]);
    setPincode(pin);
    await mobileStorage.setPincode(pin);
    setServiceability(res);
    if (homeRes) setHome(homeRes);
    return res;
  }, []);

  const initVersion = React.useRef(0);
  const retryInit = useCallback(async () => {
    const version = ++initVersion.current;
    setLoading(true);
    setError(null);
    try {
      await mobileStorage.initialize();
      const savedPin = mobileStorage.getPincode();
      if (version === initVersion.current) {
        setPincode(savedPin);
        setFavorites(mobileStorage.getFavorites());
      }
      const [homeRes, cartRes, svcRes] = await Promise.all([
        api.home(savedPin),
        api.getCart(),
        api.serviceability(savedPin).catch(() => null),
      ]);
      if (version !== initVersion.current) return;
      setHome(homeRes);
      syncCart(cartRes.cart);
      if (svcRes) setServiceability(svcRes);
      if (mobileStorage.getToken()) {
        await loadAuthedData();
      }
    } catch (err) {
      if (version !== initVersion.current) return;
      setError(
        err instanceof Error && /network|fetch failed|unknownhost|unable to resolve host|failed to fetch|internet|offline|timed out|timeout/i.test(err.message)
          ? "You appear to be offline, or OMINO is temporarily unreachable. Check your internet connection and try again."
          : err instanceof Error
            ? err.message
            : "Unable to connect to OMINO. Please try again.",
      );
    } finally {
      if (version === initVersion.current) setLoading(false);
    }
  }, [loadAuthedData, syncCart]);

  useEffect(() => {
    const initial = setTimeout(retryInit, 0);
    return () => {
      clearTimeout(initial);
      initVersion.current += 1;
    };
  }, [retryInit]);

  const setItemQty = useCallback(
    async (productId: string, quantity: number) => {
      const version = customerSessionVersion.current;
      const res = await api.setCartItem(productId, Math.max(0, quantity));
      if (version === customerSessionVersion.current) syncCart(res.cart);
    },
    [syncCart],
  );

  const clearCart = useCallback(async () => {
    const res = await api.clearCart();
    syncCart(res.cart);
  }, [syncCart]);

  const register = useCallback(async (email: string, password: string, name?: string) => {
    return api.register({ email, password, name });
  }, []);

  const requestEmailOtp = useCallback(async (email: string) => {
    return api.requestEmailOtp(email);
  }, []);

  const completeEmailLogin = useCallback(async (session: AuthSession) => {
    await mobileStorage.setToken(session.token);
    customerSessionVersion.current += 1;
    setUser(session.user);
    syncCart(session.cart);
    await loadAuthedData();
  }, [loadAuthedData, syncCart]);

  const verifyEmailOtp = useCallback(async (email: string, code: string) => {
    const session = await api.verifyEmailOtp(email, code, mobileStorage.getCartId() ?? undefined);
    await completeEmailLogin(session);
  }, [completeEmailLogin]);

  const login = useCallback(async (email: string, password: string) => {
    const session = await api.login(email, password, mobileStorage.getCartId() ?? undefined);
    await completeEmailLogin(session);
  }, [completeEmailLogin]);

  const forgotPassword = useCallback(async (email: string) => {
    await api.forgotPassword(email);
  }, []);

  const requestLegacyEmailMigration = useCallback(async (email: string) => {
    return api.requestLegacyEmailMigration(email);
  }, []);

  const verifyLegacyEmailMigration = useCallback(async (email: string, code: string, password: string) => {
    const result = await api.verifyLegacyEmailMigration(email, code, password);
    setUser(result.user);
  }, []);

  const legacyRequestPhoneOtp = useCallback(async (phone: string) => {
    return api.legacyRequestPhoneOtp(phone);
  }, []);

  const legacyVerifyPhoneOtp = useCallback(async (phone: string, code: string) => {
    const session = await api.legacyVerifyPhoneOtp(phone, code, mobileStorage.getCartId() ?? undefined);
    await mobileStorage.setToken(session.token);
    customerSessionVersion.current += 1;
    setUser(session.user);
    syncCart(session.cart);
    await loadAuthedData();
  }, [loadAuthedData, syncCart]);

  const logout = useCallback(async () => {
    checkoutRetry.clear();
    customerSessionVersion.current += 1;
    ordersRefreshVersion.current += 1;
    orderRefreshVersions.current.clear();
    notificationsSessionVersion.current += 1;
    const token = mobileStorage.getToken();
    if (token) void fetch(`${API_URL}/auth/logout`, {
      method: "POST", headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined);
    setCart(null);
    await Promise.all([mobileStorage.setToken(null), mobileStorage.setCartId(null)]);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = null;
    seenNotifIds.current.clear();
    readNotifIds.current.clear();
    setLatestToast(null);
    setNotifications([]);
    setUnreadCount(0);
    setNotificationsError(null);
    setUser(null);
    setAddresses([]);
    setOrders([]);
  }, [checkoutRetry]);

  const updateProfile = useCallback(async (name: string) => {
    const res = await api.updateProfile(name);
    setUser(res.user);
  }, []);

  const topupWallet = useCallback(async (payload: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
    await api.verifyPayment({ ...payload, purpose: "wallet" });
    const res = await api.me();
    setUser(res.user);
  }, []);

  const subscribePass = useCallback(async () => {
    const res = await api.subscribePass();
    setUser(res.user);
  }, []);

  const addComboCrate = useCallback(
    async (crate: ComboCrate) => {
      const quantities = new Map<string, number>();
      for (const item of crate.items) {
        quantities.set(
          item.productId,
          (quantities.get(item.productId) ?? 0) + 1,
        );
      }

      let latestCart = cart;
      let addedProducts = 0;
      const failedProducts: string[] = [];

      for (const [productId, quantity] of quantities) {
        const current =
          latestCart?.items.find((item) => item.product.id === productId)
            ?.quantity ?? 0;
        try {
          const res = await api.setCartItem(productId, current + quantity);
          latestCart = res.cart;
          syncCart(res.cart);
          addedProducts += 1;
        } catch {
          failedProducts.push(productId);
        }
      }

      if (failedProducts.length > 0) {
        throw new Error(
          addedProducts > 0
            ? `Added ${addedProducts} product(s), but ${failedProducts.length} couldn't be added. Your cart contains the successful additions.`
            : `Couldn't add this combo crate. ${failedProducts.length} product(s) were unavailable or failed to add.`,
        );
      }
    },
    [cart, syncCart],
  );

  const saveAddress = useCallback(async (input: AddressInput) => {
    const res = await api.createAddress(input);
    setAddresses((prev) => [res.address, ...prev]);
    return res.address;
  }, []);

  const removeAddress = useCallback(async (id: string) => {
    await api.deleteAddress(id);
    setAddresses((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const placeOrder = useCallback(
    async (input: PlaceOrderInput) => {
      const token = mobileStorage.getToken();
      if (!user || !token) throw new Error("Sign in before placing an order.");
      if (!cart) throw new Error("Checkout is not ready. Check My Orders or reopen your cart.");
      return checkoutRetry.submit(user.id, cart, input, async payload => {
        const res = await api.placeOrder(payload);
        if (mobileStorage.getToken() !== token) throw new Error("Session changed. Sign in and check My Orders.");
        setOrders((prev) => [res.order, ...prev.filter(order => order.id !== res.order.id)]);
        setCart(null);
        // The order is already committed by the API. Follow-up refreshes are
        // best-effort and must never make a successful checkout look like a failure.
        const [cartResult, homeResult, userResult] = await Promise.allSettled([
          api.getCart(),
          api.home(),
          api.me(),
        ]);
        if (mobileStorage.getToken() !== token) return res.order;
        if (cartResult.status === "fulfilled") syncCart(cartResult.value.cart);
        if (homeResult.status === "fulfilled") setHome(homeResult.value);
        if (userResult.status === "fulfilled") setUser(userResult.value.user);
        return res.order;
      });
    },
    [cart, checkoutRetry, syncCart, user],
  );

  const cancelOrder = useCallback(async (id: string) => {
    const res = await api.cancelOrder(id);
    setOrders((prev) =>
      prev.map((o) => (o.id === res.order.id ? res.order : o)),
    );
    setUser(res.user);
    const homeRes = await api.home().catch(() => null);
    if (homeRes) setHome(homeRes);
    return res.order;
  }, []);

  const reorder = useCallback(
    async (order: Order) => {
      const quantities = new Map<string, number>();
      for (const item of order.items) {
        quantities.set(
          item.productId,
          (quantities.get(item.productId) ?? 0) + item.quantity,
        );
      }

      let latestCart = cart;
      let addedProducts = 0;
      const failedProducts: string[] = [];

      for (const [productId, quantity] of quantities) {
        try {
          const current =
            latestCart?.items.find((item) => item.product.id === productId)
              ?.quantity ?? 0;
          const res = await api.setCartItem(productId, current + quantity);
          latestCart = res.cart;
          syncCart(res.cart);
          addedProducts += 1;
        } catch {
          failedProducts.push(productId);
        }
      }

      if (failedProducts.length > 0) {
        throw new Error(
          addedProducts > 0
            ? `Added ${addedProducts} product(s) to your cart, but ${failedProducts.length} couldn't be reordered. Review your cart before checkout.`
            : `Couldn't reorder this order. ${failedProducts.length} product(s) were unavailable or failed to add.`,
        );
      }
    },
    [cart, syncCart],
  );

  const refreshOrders = useCallback(async () => {
    await mobileStorage.initialize();
    const token = mobileStorage.getToken();
    if (!token) return;
    const sessionVersion = customerSessionVersion.current;
    const requestVersion = ++ordersRefreshVersion.current;
    const res = await api.orders();
    // Newer refreshes and account changes always win over stale responses.
    if (
      sessionVersion === customerSessionVersion.current &&
      token === mobileStorage.getToken() &&
      requestVersion === ordersRefreshVersion.current
    ) setOrders(res.orders);
  }, []);

  const refreshOrder = useCallback(async (id: string) => {
    await mobileStorage.initialize();
    const token = mobileStorage.getToken();
    if (!token) throw new Error("Sign in to view this order.");
    const sessionVersion = customerSessionVersion.current;
    const requestVersion = (orderRefreshVersions.current.get(id) ?? 0) + 1;
    orderRefreshVersions.current.set(id, requestVersion);
    const res = await api.order(id);
    if (
      sessionVersion === customerSessionVersion.current &&
      token === mobileStorage.getToken() &&
      orderRefreshVersions.current.get(id) === requestVersion
    ) {
      setOrders((prev) =>
        prev.map((o) => (o.id === res.order.id ? res.order : o)),
      );
    }
    return res.order;
  }, []);

  const qtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart?.items ?? []) {
      map.set(item.product.id, item.quantity);
    }
    return map;
  }, [cart]);

  const getQty = useCallback(
    (productId: string) => qtyMap.get(productId) ?? 0,
    [qtyMap],
  );

  return (
    <OminoContext.Provider
      value={{
        home,
        cart,
        user,
        addresses,
        orders,
        pincode,
        serviceability,
        loading,
        error,
        retryInit,
        favorites,
        toggleFavorite,
        isFavorite,
        couponCode,
        setCouponCode,
        tipPaise,
        setTipPaise,
        checkPincode,
        setItemQty,
        clearCart,
        register,
        requestEmailOtp,
        verifyEmailOtp,
        login,
        forgotPassword,
        requestLegacyEmailMigration,
        verifyLegacyEmailMigration,
        legacyRequestPhoneOtp,
        legacyVerifyPhoneOtp,
        logout,
        updateProfile,
        topupWallet,
        subscribePass,
        addComboCrate,
        saveAddress,
        removeAddress,
        placeOrder,
        cancelOrder,
        reorder,
        refreshOrders,
        refreshOrder,
        notifications,
        unreadCount,
        notificationsError,
        latestToast,
        dismissToast: () => setLatestToast(null),
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        getQty,
      }}
    >
      {children}
    </OminoContext.Provider>
  );
}

export function useOmino() {
  const ctx = useContext(OminoContext);
  if (!ctx) throw new Error("useOmino must be used inside OminoProvider");
  return ctx;
}
