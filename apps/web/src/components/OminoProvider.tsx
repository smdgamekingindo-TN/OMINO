"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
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
import { api, storage, API_URL } from "@/lib/api";
import { notifyBrowser, playChime } from "@/lib/sound";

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
  toast: string | null;
  setToast: (msg: string | null) => void;
  favorites: string[];
  toggleFavorite: (productId: string) => void;
  isFavorite: (productId: string) => boolean;
  couponCode: string | null;
  setCouponCode: (code: string | null) => void;
  tipPaise: number;
  setTipPaise: (tip: number) => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  retryInit: () => Promise<void>;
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
  logout: () => void;
  updateProfile: (name: string) => Promise<void>;
  topupWallet: (payload: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => Promise<void>;
  subscribePass: () => Promise<void>;
  addComboCrate: (crate: ComboCrate) => Promise<void>;
  saveAddress: (input: AddressInput) => Promise<Address>;
  editAddress: (id: string, input: AddressInput) => Promise<Address>;
  removeAddress: (id: string) => Promise<void>;
  placeOrder: (input: PlaceOrderInput) => Promise<Order>;
  cancelOrder: (id: string) => Promise<Order>;
  reorder: (order: Order) => Promise<void>;
  refreshOrders: () => Promise<void>;
  refreshOrder: (id: string) => Promise<Order>;
  notifications: AppNotification[];
  unreadCount: number;
  notificationsError: string | null;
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
  const [pincode, setPincode] = useState<string>("533001");
  const [serviceability, setServiceability] = useState<Serviceability | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [tipPaise, setTipPaise] = useState<number>(0);
  const [darkMode, setDarkMode] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const prevUnreadRef = useRef<number | null>(null);
  const orderRefreshVersionRef = useRef(0);
  const orderDetailRequestRef = useRef(new Map<string, number>());

  const refreshNotifications = useCallback(async () => {
    try {
      const token = storage.getToken();
      if (!token) return;
      const res = await api.notifications();
      if (storage.getToken() !== token) return;
      if (
        prevUnreadRef.current !== null &&
        res.unreadCount > prevUnreadRef.current &&
        res.notifications.length > 0
      ) {
        playChime("alert");
        notifyBrowser(res.notifications[0].title, res.notifications[0].body);
      }
      prevUnreadRef.current = res.unreadCount;
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
      setNotificationsError(null);
    } catch (error) {
      setNotificationsError(
        error instanceof Error ? error.message : "Unable to refresh notifications. Please try again.",
      );
    }
  }, []);

  const markNotificationRead = useCallback(async (id: string) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) => {
        const wasUnread = prev.some((notification) => notification.id === id && !notification.isRead);
        if (wasUnread) setUnreadCount((count) => Math.max(0, count - 1));
        return prev.map((notification) =>
          notification.id === id ? { ...notification, isRead: true } : notification,
        );
      });
      setNotificationsError(null);
    } catch (error) {
      setNotificationsError(error instanceof Error ? error.message : "Could not mark notification as read.");
      throw error;
    }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((notification) => ({ ...notification, isRead: true })));
      setUnreadCount(0);
      setNotificationsError(null);
    } catch (error) {
      setNotificationsError(error instanceof Error ? error.message : "Could not update notifications.");
      throw error;
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    const initial = setTimeout(refreshNotifications, 0);
    const timer = setInterval(refreshNotifications, 10000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [refreshNotifications, user?.id]);

  function restoreSavedTheme() {
    try {
      const savedTheme = window.localStorage.getItem("omino_theme");
      const isDark = savedTheme === "dark";
      setDarkMode(isDark);
      document.documentElement.classList.toggle("omino-dark", isDark);
    } catch {
      // ignore
    }
  }

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("omino_theme", next ? "dark" : "light");
        document.documentElement.classList.toggle("omino-dark", next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  function restoreFavorites() {
    try {
      const raw = window.localStorage.getItem("omino_favorites");
      if (raw) setFavorites(JSON.parse(raw));
    } catch {
      // ignore
    }
  }

  const toggleFavorite = useCallback((productId: string) => {
    setFavorites((prev) => {
      const next = prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId];
      try {
        window.localStorage.setItem("omino_favorites", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const isFavorite = useCallback(
    (productId: string) => favorites.includes(productId),
    [favorites],
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((current) => (current === msg ? null : current));
    }, 3000);
  }, []);

  const syncCart = useCallback((nextCart: Cart) => {
    setCart(nextCart);
    storage.setCartId(nextCart.id);
  }, []);

  const loadAuthedData = useCallback(async () => {
    const token = storage.getToken();
    if (!token) return;
    try {
      const [meRes, addrRes, ordRes] = await Promise.all([
        api.me(),
        api.addresses(),
        api.orders(),
      ]);
      // A logout or account switch may happen while these requests are in flight.
      if (storage.getToken() !== token) return;
      setUser(meRes.user);
      setAddresses(addrRes.addresses);
      setOrders(ordRes.orders);
    } catch (error) {
      if (storage.getToken() !== token) return;
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      storage.setToken(null);
      storage.setCartId(null);
      setCart(null);
      setUser(null);
      setAddresses([]);
      setOrders([]);
    }
  }, []);

  const checkPincode = useCallback(async (pin: string) => {
    const [res, homeRes] = await Promise.all([
      api.serviceability(pin),
      api.home(pin).catch(() => null),
    ]);
    setPincode(pin);
    storage.setPincode(pin);
    setServiceability(res);
    if (homeRes) setHome(homeRes);
    return res;
  }, []);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const savedPin = storage.getPincode();
      setPincode(savedPin);

      const [homeRes, cartRes, svcRes] = await Promise.all([
        api.home(savedPin),
        api.getCart(),
        api.serviceability(savedPin).catch(() => null),
      ]);

      setHome(homeRes);
      syncCart(cartRes.cart);
      if (svcRes) setServiceability(svcRes);

      if (storage.getToken()) {
        await loadAuthedData();
      }
    } catch (err) {
      const apiError = err as Error & { status?: number };
      const message =
        err instanceof Error ? err.message : "Unable to connect to OMINO API";
      setError(
        typeof apiError.status === "number"
          ? `API returned HTTP ${apiError.status}: ${message}`
          : message,
      );
    } finally {
      setLoading(false);
    }
  }, [loadAuthedData, syncCart]);

  useEffect(() => {
    const initial = setTimeout(() => {
      restoreSavedTheme();
      restoreFavorites();
      void loadInitial();
    }, 0);
    return () => clearTimeout(initial);
  }, [loadInitial]);

  const setItemQty = useCallback(
    async (productId: string, quantity: number) => {
      try {
        const token = storage.getToken();
        const res = await api.setCartItem(productId, Math.max(0, quantity));
        if (token === storage.getToken()) syncCart(res.cart);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not update cart");
      }
    },
    [showToast, syncCart],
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
    storage.setToken(session.token);
    setUser(session.user);
    syncCart(session.cart);
    await loadAuthedData();
  }, [loadAuthedData, syncCart]);

  const verifyEmailOtp = useCallback(async (email: string, code: string) => {
    const session = await api.verifyEmailOtp(email, code, storage.getCartId() ?? undefined);
    await completeEmailLogin(session);
  }, [completeEmailLogin]);

  const login = useCallback(async (email: string, password: string) => {
    const session = await api.login(email, password, storage.getCartId() ?? undefined);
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
    const session = await api.legacyVerifyPhoneOtp(phone, code, storage.getCartId() ?? undefined);
    storage.setToken(session.token);
    setUser(session.user);
    syncCart(session.cart);
    await loadAuthedData();
  }, [loadAuthedData, syncCart]);

  const logout = useCallback(() => {
    checkoutRetry.clear();
    const token = storage.getToken();
    if (token) void fetch(`${API_URL}/auth/logout`, {
      method: "POST", headers: { Authorization: `Bearer ${token}` }, keepalive: true,
    }).catch(() => undefined);
    storage.setToken(null);
    storage.setCartId(null);
    setCart(null);
    prevUnreadRef.current = null;
    setNotifications([]);
    setUnreadCount(0);
    setNotificationsError(null);
    setUser(null);
    setAddresses([]);
    setOrders([]);
    showToast("Logged out");
  }, [checkoutRetry, showToast]);

  const updateProfile = useCallback(
    async (name: string) => {
      const res = await api.updateProfile(name);
      setUser(res.user);
      showToast("Profile updated");
    },
    [showToast],
  );

  const topupWallet = useCallback(
    async (payload: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
      await api.verifyPayment({ ...payload, purpose: "wallet" });
      const res = await api.me();
      setUser(res.user);
      showToast("OMINO Wallet topped up!");
    },
    [showToast],
  );

  const subscribePass = useCallback(async () => {
    const res = await api.subscribePass();
    setUser(res.user);
    showToast("OMINO Pass activated!");
  }, [showToast]);

  const addComboCrate = useCallback(
    async (crate: ComboCrate) => {
      for (const item of crate.items) {
        try {
          const current =
            cart?.items.find((i) => i.product.id === item.productId)?.quantity ??
            0;
          const res = await api.setCartItem(item.productId, current + 1);
          syncCart(res.cart);
        } catch {
          // skip if out of stock
        }
      }
      showToast(`${crate.title} added to cart`);
    },
    [cart, showToast, syncCart],
  );

  const saveAddress = useCallback(
    async (input: AddressInput) => {
      const res = await api.createAddress(input);
      setAddresses((prev) => [res.address, ...prev]);
      showToast("Address saved");
      return res.address;
    },
    [showToast],
  );

  const editAddress = useCallback(
    async (id: string, input: AddressInput) => {
      const res = await api.updateAddress(id, input);
      setAddresses((prev) =>
        prev.map((a) => (a.id === id ? res.address : a)),
      );
      showToast("Address updated");
      return res.address;
    },
    [showToast],
  );

  const removeAddress = useCallback(
    async (id: string) => {
      await api.deleteAddress(id);
      setAddresses((prev) => prev.filter((a) => a.id !== id));
      showToast("Address removed");
    },
    [showToast],
  );

  const placeOrder = useCallback(
    async (input: PlaceOrderInput) => {
      const token = storage.getToken();
      if (!user || !token) throw new Error("Sign in before placing an order.");
      if (!cart) throw new Error("Checkout is not ready. Check My Orders or reopen your cart.");
      return checkoutRetry.submit(user.id, cart, input, async payload => {
        const res = await api.placeOrder(payload);
        if (storage.getToken() !== token) throw new Error("Session changed. Sign in and check My Orders.");
        setOrders((prev) => [res.order, ...prev.filter(order => order.id !== res.order.id)]);
        // Checkout has committed. A refresh failure must never invite another order.
        setCart(null);
        const [emptyCart, homeRes, meRes] = await Promise.allSettled([
          api.getCart(), api.home(), api.me(),
        ]);
        if (storage.getToken() !== token) return res.order;
        if (emptyCart.status === "fulfilled") syncCart(emptyCart.value.cart);
        if (homeRes.status === "fulfilled") setHome(homeRes.value);
        if (meRes.status === "fulfilled") setUser(meRes.value.user);
        showToast("Order placed!");
        return res.order;
      });
    },
    [cart, checkoutRetry, showToast, syncCart, user],
  );

  const cancelOrder = useCallback(
    async (id: string) => {
      const res = await api.cancelOrder(id);
      setOrders((prev) =>
        prev.map((o) => (o.id === res.order.id ? res.order : o)),
      );
      setUser(res.user);
      const homeRes = await api.home().catch(() => null);
      if (homeRes) setHome(homeRes);
      showToast("Order cancelled");
      return res.order;
    },
    [showToast],
  );

  const reorder = useCallback(
    async (order: Order) => {
      let added = 0;
      for (const item of order.items) {
        try {
          const res = await api.setCartItem(item.productId, item.quantity);
          syncCart(res.cart);
          added += 1;
        } catch {
          // skip items that are now out of stock
        }
      }
      showToast(
        added > 0
          ? "Items added to your cart"
          : "Items from this order are currently out of stock",
      );
    },
    [showToast, syncCart],
  );

  const refreshOrders = useCallback(async () => {
    const token = storage.getToken();
    if (!token) return;
    const requestVersion = ++orderRefreshVersionRef.current;
    const res = await api.orders();
    if (storage.getToken() !== token || requestVersion !== orderRefreshVersionRef.current) return;
    setOrders(res.orders);
  }, []);

  const refreshOrder = useCallback(async (id: string) => {
    const token = storage.getToken();
    if (!token) throw new Error("Login required");
    const requestVersion = (orderDetailRequestRef.current.get(id) ?? 0) + 1;
    orderDetailRequestRef.current.set(id, requestVersion);
    const res = await api.order(id);
    if (storage.getToken() !== token) throw new Error("Session changed; refresh the page");
    if (orderDetailRequestRef.current.get(id) !== requestVersion) return res.order;
    setOrders((prev) =>
      prev.map((o) => (o.id === res.order.id ? res.order : o)),
    );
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

  const value: OminoContextValue = {
    home,
    cart,
    user,
    addresses,
    orders,
    pincode,
    serviceability,
    loading,
    error,
    toast,
    setToast,
    favorites,
    toggleFavorite,
    isFavorite,
    couponCode,
    setCouponCode,
    tipPaise,
    setTipPaise,
    darkMode,
    toggleDarkMode,
    retryInit: loadInitial,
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
    editAddress,
    removeAddress,
    placeOrder,
    cancelOrder,
    reorder,
    refreshOrders,
    refreshOrder,
    notifications,
    unreadCount,
    notificationsError,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    getQty,
  };

  return (
    <OminoContext.Provider value={value}>{children}</OminoContext.Provider>
  );
}

export function useOmino() {
  const ctx = useContext(OminoContext);
  if (!ctx) throw new Error("useOmino must be used inside OminoProvider");
  return ctx;
}
