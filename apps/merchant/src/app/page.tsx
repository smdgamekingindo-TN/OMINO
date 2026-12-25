"use client";

import Link from "next/link";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Check,
  CheckCircle2,
  Clock3,
  Bell,
  BellRing,
  Search,
  CalendarDays,
  X,
  Loader2,
  LogOut,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  Store,
  UserRound,
} from "lucide-react";
import { formatInr } from "@omino/shared";
import { API_URL } from "@/lib/api";
import { enableWebPush, disableWebPush } from "@/lib/push";

type MerchantProfile = {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
};

type MerchantOrder = {
  id: string;
  status: "pending" | "completed";
  createdAt: string;
  completedAt: string | null;
  paymentMethod: string;
  orderTotalPaise: number;
  merchantSubtotalPaise: number;
  customerName: string | null;
  customerPhone: string;
  address: {
    label: string;
    line1: string;
    line2: string;
    landmark: string;
    pincode: string;
    city: string;
  } | null;
  items: {
    productId: string;
    name: string;
    unit: string;
    emoji: string;
    quantity: number;
    pricePaise: number;
  }[];
};

type Tab = "orders" | "account";
type OrderFilter = "pending" | "completed";

export default function MerchantPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [merchant, setMerchant] = useState<MerchantProfile | null>(null);
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [tab, setTab] = useState<Tab>("orders");
  const [filter, setFilter] = useState<OrderFilter>("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (!token || !("serviceWorker" in navigator)) {
      setPushEnabled(false);
      return;
    }
    let active = true;
    void navigator.serviceWorker.getRegistration("/").then((registration) =>
      registration?.pushManager.getSubscription()
    ).then((subscription) => {
      if (active) setPushEnabled(Boolean(subscription));
    }).catch(() => {});
    return () => { active = false; };
  }, [token]);
  const [newOrderIds, setNewOrderIds] = useState<string[]>([]);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const hasInitialOrderSnapshotRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => current === message ? null : current), 3000);
  }, []);

  const playNewOrderAlert = useCallback(() => {
    if (!alertsEnabled) return;
    try {
      const context = audioContextRef.current ?? new window.AudioContext();
      audioContextRef.current = context;
      if (context.state === "suspended") void context.resume();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(880, context.currentTime);
      oscillator.frequency.setValueAtTime(660, context.currentTime + 0.16);
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.42);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.44);
    } catch {
      // Sound is best-effort; visual alerts must keep working.
    }
  }, [alertsEnabled]);

  const enableAlerts = useCallback(async () => {
    try {
      if ("Notification" in window && Notification.permission === "default") {
        await Notification.requestPermission();
      }
      const context = audioContextRef.current ?? new window.AudioContext();
      audioContextRef.current = context;
      await context.resume();
      setAlertsEnabled(true);
      notify("New-order sound alerts enabled.");
    } catch {
      setAlertsEnabled(true);
      notify("Visual alerts enabled. Sound may be blocked by this browser.");
    }
  }, [notify]);

  async function togglePushNotifications() {
    if (!token || pushBusy) return;
    setPushBusy(true);
    try {
      if (pushEnabled) {
        await disableWebPush(token, "merchant");
        setPushEnabled(false);
        notify("Background notifications disabled.");
      } else {
        await enableWebPush(token, "merchant");
        setPushEnabled(true);
        notify("Background notifications enabled.");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update notification settings.");
    } finally {
      setPushBusy(false);
    }
  }

  const loadOrders = useCallback(async (tokenOverride?: string) => {
    const activeToken = tokenOverride ?? token;
    if (!activeToken) return;
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/merchant/orders`, {
        headers: { Authorization: `Bearer ${activeToken}` },
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) {
          window.localStorage.removeItem("omino_merchant_token"); window.sessionStorage.removeItem("omino_merchant_token");
          setToken(null);
          setMerchant(null);
          setOrders([]);
        }
        throw new Error(result.error ?? "Could not load merchant orders");
      }
      const nextOrders: MerchantOrder[] = result.orders ?? [];
      const nextIds = new Set(nextOrders.map((order) => order.id));
      if (!hasInitialOrderSnapshotRef.current) {
        knownOrderIdsRef.current = nextIds;
        hasInitialOrderSnapshotRef.current = true;
      } else {
        const incomingOrders = nextOrders.filter((order) =>
          order.status === "pending" && !knownOrderIdsRef.current.has(order.id)
        );
        if (incomingOrders.length > 0) {
          setNewOrderIds((current) => [...new Set([...current, ...incomingOrders.map((order) => order.id)])]);
          playNewOrderAlert();
          if ("Notification" in window && Notification.permission === "granted") {
            const notification = new Notification(
              incomingOrders.length === 1 ? "New OMINO order" : `${incomingOrders.length} new OMINO orders`,
              {
                body: incomingOrders.length === 1
                  ? `New order from ${incomingOrders[0].customerName || "a customer"} is waiting.`
                  : "New orders are waiting in your merchant portal.",
                tag: "omino-merchant-new-orders",
              }
            );
            notification.onclick = () => {
              window.focus();
              notification.close();
            };
          }
        }
        knownOrderIdsRef.current = nextIds;
      }
      setMerchant(result.merchant ?? null);
      setOrders(nextOrders);
      setLastUpdated(new Date());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load orders");
    } finally {
      setLoading(false);
    }
  }, [token, playNewOrderAlert]);

  useEffect(() => {
    let stored: string | null = null;
    try { stored = window.localStorage.getItem("omino_merchant_token"); } catch {}
    if (!stored) {
      try { stored = window.sessionStorage.getItem("omino_merchant_token"); } catch {}
    }
    if (stored) {
      try { window.localStorage.setItem("omino_merchant_token", stored); } catch {}
      setToken(stored);
      void loadOrders(stored);
    }
  }, [loadOrders]);

  useEffect(() => {
    if (!token) return;
    const interval = window.setInterval(() => void loadOrders(), 8000);
    return () => window.clearInterval(interval);
  }, [token, loadOrders]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginLoading) return;
    setLoginLoading(true);
    setError(null);
    try {
      const response = await fetch(`${API_URL}/merchant/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.token) throw new Error(result.error ?? "Invalid email or password");
      try { window.localStorage.setItem("omino_merchant_token", result.token); } catch {}
      knownOrderIdsRef.current = new Set();
      hasInitialOrderSnapshotRef.current = false;
      setNewOrderIds([]);
      setToken(result.token);
      setMerchant(result.merchant ?? null);
      setPassword("");
      await loadOrders(result.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in");
    } finally {
      setLoginLoading(false);
    }
  }

  async function completeOrder(orderId: string) {
    if (!token || completingId) return;
    setCompletingId(orderId);
    try {
      const response = await fetch(`${API_URL}/merchant/orders/${orderId}/complete`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Could not complete this order");
      setNewOrderIds((current) => current.filter((id) => id !== orderId));
      notify(result.readyForPickup
        ? "Your portion is ready. All stores are ready for rider pickup."
        : "Your portion is ready for rider pickup.");
      await loadOrders();
      setFilter("completed");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not complete order");
    } finally {
      setCompletingId(null);
    }
  }

  async function signOut() {
    const activeToken = token;
    try {
      if (activeToken) {
        await disableWebPush(activeToken, "merchant").catch(() => {});
        await fetch(`${API_URL}/merchant/auth/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${activeToken}` },
        });
      }
    } catch {
      // Clear local credentials even if the network is unavailable.
    }
    try { window.localStorage.removeItem("omino_merchant_token"); window.sessionStorage.removeItem("omino_merchant_token"); } catch {}
    setToken(null);
    setMerchant(null);
    setOrders([]);
    knownOrderIdsRef.current = new Set();
    hasInitialOrderSnapshotRef.current = false;
    setNewOrderIds([]);
    setTab("orders");
    setFilter("pending");
  }

  const pendingOrders = useMemo(() => orders.filter((order) => order.status === "pending"), [orders]);
  const completedOrders = useMemo(() => orders.filter((order) => order.status === "completed"), [orders]);
  const visibleOrders = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return (filter === "pending" ? pendingOrders : completedOrders).filter((order) => {
      const searchable = [
        order.id,
        order.customerName ?? "",
        order.customerPhone,
        ...order.items.map((item) => item.name),
      ].join(" ").toLocaleLowerCase();
      if (query && !searchable.includes(query)) return false;
      const orderDate = new Date(order.createdAt);
      if (dateFrom) {
        const [year, month, day] = dateFrom.split("-").map(Number);
        const start = new Date(year, month - 1, day);
        if (orderDate < start) return false;
      }
      if (dateTo) {
        const [year, month, day] = dateTo.split("-").map(Number);
        const endExclusive = new Date(year, month - 1, day + 1);
        if (orderDate >= endExclusive) return false;
      }
      return true;
    });
  }, [filter, pendingOrders, completedOrders, searchQuery, dateFrom, dateTo]);
  const hasOrderFilters = Boolean(searchQuery || dateFrom || dateTo);
  const newOrderCount = newOrderIds.filter((id) => pendingOrders.some((order) => order.id === id)).length;
  const clearOrderFilters = () => {
    setSearchQuery("");
    setDateFrom("");
    setDateTo("");
  };

  if (!token) {
    return (
      <main className="partner-auth flex min-h-screen items-center justify-center bg-canvas p-4">
        <section className="partner-panel w-full max-w-md rounded-3xl border border-divider bg-white p-6 shadow-xl sm:p-8">
          <div className="flex items-center gap-3">
            <span className="partner-icon" aria-hidden="true" />
            <div>
              <p className="text-lg font-black tracking-tight">OMINO Merchant</p>
              <p className="text-xs font-bold uppercase tracking-widest text-iris">Store partner</p>
            </div>
          </div>
          <h1 className="mt-7 text-3xl font-black tracking-tight">Sign in</h1>
          <p className="mt-2 text-sm text-muted">Use your approved merchant account.</p>
          <form onSubmit={signIn} className="mt-6 space-y-3">
            <label className="block space-y-1.5"><span className="text-xs font-bold text-[#34415a]">Email</span><input required type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="store@example.com" className="w-full rounded-xl border border-divider px-4 py-3 text-sm outline-none focus:border-iris" /></label>
            <label className="block space-y-1.5"><span className="text-xs font-bold text-[#34415a]">Password</span><div className="relative flex gap-2"><input required type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your password" className="min-w-0 flex-1 rounded-xl border border-divider px-4 py-3 text-sm outline-none focus:border-iris" /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)} className="relative z-10 shrink-0 rounded-xl border border-divider bg-white px-3 py-2 text-xs font-bold text-iris active:bg-lavender">{showPassword ? "Hide" : "Show"}</button></div></label>
            <Link href="/forgot-password" className="block text-right text-sm font-bold text-iris hover:underline">Forgot password?</Link>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}
            <button disabled={loginLoading} className="flex w-full items-center justify-center gap-2 rounded-xl bg-iris px-4 py-3.5 text-sm font-extrabold text-white">{loginLoading ? <Loader2 className="animate-spin" size={17} /> : <Store size={17} />}{loginLoading ? "Signing in…" : "Sign in to store"}</button>
          </form>
          <div className="mt-6 border-t border-divider pt-5 text-center">
            <p className="text-sm text-muted">New to OMINO?</p>
            <Link href="/register" className="mt-2 block rounded-xl border border-iris bg-white px-4 py-3 text-sm font-bold text-iris hover:bg-lavender">
              Register your store
            </Link>
          </div>

        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen pb-[calc(6rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-30 border-b border-divider bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="partner-icon" aria-hidden="true" />
            <div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[0.16em] text-iris">OMINO MERCHANT</p><h1 className="truncate text-sm font-extrabold">{merchant?.name ?? "Store dashboard"}</h1></div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void enableAlerts()} aria-label="Order alerts" aria-pressed={alertsEnabled} className={`flex h-10 items-center justify-center gap-2 rounded-xl border px-3 text-[11px] font-extrabold ${alertsEnabled ? "border-[#86d8b9] bg-lavender text-iris" : "border-divider bg-white text-iris"}`}>
              {alertsEnabled ? <BellRing size={16} /> : <Bell size={16} />}
              <span className="hidden sm:inline">{alertsEnabled ? "Alerts on" : "Enable alerts"}</span>
            </button>
            <button type="button" onClick={() => void loadOrders()} disabled={loading} aria-label="Refresh orders" className="flex h-10 w-10 items-center justify-center rounded-xl border border-divider text-iris"><RefreshCw size={17} className={loading ? "animate-spin" : ""} /></button>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-3xl space-y-4 px-4 py-5">
        {error && <div role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">{error}</div>}
        {tab === "orders" ? (
          <>
            <div className="flex items-end justify-between gap-3"><div><h2 className="text-xl font-black tracking-tight">Orders</h2><p className="mt-1 text-xs text-muted">Prepare your store items and mark your portion ready.</p>{alertsEnabled && <p className="mt-1 text-[10px] font-semibold text-iris">New-order alerts are active · checking every 8 seconds</p>}</div>{lastUpdated && <p className="text-[10px] text-muted">Updated {lastUpdated.toLocaleTimeString()}</p>}</div>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" aria-pressed={filter === "pending"} onClick={() => setFilter("pending")} className={`rounded-2xl border p-4 text-left ${filter === "pending" ? "border-iris bg-lavender" : "border-divider bg-white"}`}><p className="text-[10px] font-black uppercase tracking-wide text-muted">Pending</p><p className="mt-1 text-2xl font-black tabular-nums">{pendingOrders.length}</p></button>
              <button type="button" aria-pressed={filter === "completed"} onClick={() => setFilter("completed")} className={`rounded-2xl border p-4 text-left ${filter === "completed" ? "border-iris bg-lavender" : "border-divider bg-white"}`}><p className="text-[10px] font-black uppercase tracking-wide text-muted">Completed</p><p className="mt-1 text-2xl font-black tabular-nums">{completedOrders.length}</p></button>
            </div>
            <section aria-label="Search and filter orders" className="space-y-3 rounded-2xl border border-divider bg-white p-3">
              <label className="flex items-center gap-2 rounded-xl border border-divider px-3 py-2.5 focus-within:border-iris">
                <Search size={17} className="shrink-0 text-muted" />
                <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search order, customer, phone or product" aria-label="Search orders" className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted" />
                {searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear search" className="rounded-lg p-1 text-muted"><X size={15} /></button>}
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0 space-y-1"><span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-muted"><CalendarDays size={12} /> From</span><input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} aria-label="Orders from date" className="w-full min-w-0 rounded-xl border border-divider px-2 py-2 text-xs text-[#34415a] outline-none focus:border-iris" /></label>
                <label className="min-w-0 space-y-1"><span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-muted"><CalendarDays size={12} /> To</span><input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} aria-label="Orders to date" className="w-full min-w-0 rounded-xl border border-divider px-2 py-2 text-xs text-[#34415a] outline-none focus:border-iris" /></label>
              </div>
              {hasOrderFilters && <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-semibold text-muted">{visibleOrders.length} matching {visibleOrders.length === 1 ? "order" : "orders"}</p><button type="button" onClick={clearOrderFilters} className="text-[10px] font-extrabold text-iris">Clear filters</button></div>}
            </section>
            {loading && orders.length === 0 ? <div className="h-36 animate-pulse rounded-2xl bg-zinc-200" /> : visibleOrders.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#dce2ed] bg-white px-6 py-12 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-lavender text-iris">{filter === "pending" ? <Clock3 size={23} /> : <CheckCircle2 size={23} />}</div><h3 className="mt-3 text-sm font-extrabold">{hasOrderFilters ? "No matching orders" : filter === "pending" ? "No pending orders" : "No completed orders yet"}</h3><p className="mt-1 text-xs text-muted">{hasOrderFilters ? "Try another search or date range." : filter === "pending" ? "New orders for your store will appear here." : "Orders you mark ready will appear here."}</p></div>
            ) : (
              <div className="space-y-3">
                {visibleOrders.map((order) => (
                  <article key={order.id} className="space-y-4 rounded-2xl border border-divider bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div><p className="text-[10px] font-black uppercase tracking-wide text-muted">Order #{order.id.slice(0, 8)}</p><p className="mt-1 text-sm font-extrabold">{new Date(order.createdAt).toLocaleString()}</p></div>
                      <div className="flex flex-col items-end gap-1">
                        {newOrderIds.includes(order.id) && <span className="rounded-full bg-iris px-2.5 py-1 text-[9px] font-black uppercase text-white">New</span>}
                        <span className={`rounded-full px-3 py-1 text-[10px] font-black uppercase ${order.status === "completed" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{order.status === "completed" ? "Ready for pickup" : "Pending"}</span>
                      </div>
                    </div>
                    <div className="rounded-xl bg-canvas p-3">
                      {order.items.map((item) => <div key={item.productId} className="flex items-center justify-between gap-3 py-1.5 text-xs"><div className="min-w-0"><p className="truncate font-bold text-[#071438]">{item.emoji} {item.name}</p><p className="mt-0.5 text-[10px] text-muted">{item.unit} · Qty {item.quantity}</p></div><p className="shrink-0 font-extrabold tabular-nums">{formatInr(item.pricePaise * item.quantity)}</p></div>)}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-divider p-3"><p className="text-[10px] font-bold uppercase text-muted">Your portion</p><p className="mt-1 text-sm font-black tabular-nums">{formatInr(order.merchantSubtotalPaise)}</p></div>
                      <div className="rounded-xl border border-divider p-3"><p className="text-[10px] font-bold uppercase text-muted">Payment</p><p className="mt-1 text-sm font-black uppercase">{order.paymentMethod}</p></div>
                    </div>
                    <div className="space-y-1.5 text-xs text-[#526078]">
                      <p className="flex items-center gap-2 font-bold"><UserRound size={14} className="text-iris" />{order.customerName || "OMINO customer"}</p>
                      {order.customerPhone && <a href={`tel:${order.customerPhone}`} className="flex items-center gap-2 font-semibold text-iris"><Phone size={14} />{order.customerPhone}</a>}
                      {order.address && <p className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 shrink-0 text-iris" /><span>{order.address.label}: {order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ""}{order.address.landmark ? `, ${order.address.landmark}` : ""}, {order.address.city} - {order.address.pincode}</span></p>}
                    </div>
                    {order.status === "pending" ? <button type="button" disabled={completingId !== null} onClick={() => void completeOrder(order.id)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-iris px-4 py-3 text-xs font-extrabold text-white">{completingId === order.id ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} {completingId === order.id ? "Updating…" : "Mark my portion completed"}</button> : <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-3 text-xs font-bold text-emerald-800"><CheckCircle2 size={16} />Your portion is ready for rider pickup{order.completedAt ? ` · ${new Date(order.completedAt).toLocaleTimeString()}` : ""}</div>}
                  </article>
                ))}
              </div>
            )}
          </>
        ) : (
          <section className="space-y-4">
            <div><h2 className="text-xl font-black tracking-tight">Account</h2><p className="mt-1 text-xs text-muted">Your merchant account details.</p></div>
            <div className="flex items-center gap-3 rounded-2xl border border-divider bg-white p-4"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-lavender text-iris"><Store size={23} /></div><div><p className="text-sm font-extrabold">{merchant?.name ?? "Merchant"}</p><p className="text-xs text-muted">{merchant?.email}</p></div></div>
            <div className="rounded-2xl border border-divider bg-white p-4">
              <p className="text-sm font-extrabold">Background notifications</p>
              <p className="mt-1 text-xs text-muted">Get new-order alerts even when the merchant portal is closed.</p>
              <button type="button" disabled={pushBusy || !token} onClick={() => void togglePushNotifications()} className="mt-3 rounded-xl bg-iris px-4 py-2 text-xs font-extrabold text-white">{pushBusy ? "Updating…" : pushEnabled ? "Disable push notifications" : "Enable push notifications"}</button>
            </div>
            <div className="space-y-3 rounded-2xl border border-divider bg-white p-4 text-sm">
              <div><p className="text-[10px] font-black uppercase text-muted">Store name</p><p className="mt-1 font-bold">{merchant?.name || "—"}</p></div>
              <div><p className="text-[10px] font-black uppercase text-muted">Login email</p><p className="mt-1 font-bold">{merchant?.email || "—"}</p></div>
              <div><p className="text-[10px] font-black uppercase text-muted">Contact phone</p><p className="mt-1 font-bold">{merchant?.phone || "Not provided"}</p></div>
              <div><p className="text-[10px] font-black uppercase text-muted">Store address</p><p className="mt-1 font-bold">{merchant?.address || "Not provided"}</p></div>
            </div>
            <button type="button" onClick={() => void signOut()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-100 bg-white px-4 py-3 text-xs font-extrabold text-red-700"><LogOut size={16} /> Sign out</button>
          </section>
        )}
      </section>

      <nav aria-label="Merchant navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-divider bg-white/95 shadow-[0_-8px_24px_rgba(20,24,31,0.06)] backdrop-blur">
        <div className="mx-auto grid max-w-3xl grid-cols-2 px-3 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2">
          <button type="button" aria-current={tab === "orders" ? "page" : undefined} onClick={() => setTab("orders")} className={`relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-extrabold ${tab === "orders" ? "bg-lavender text-iris" : "text-muted"}`}><Package size={20} /><span>Orders</span>{newOrderCount > 0 && <span className="absolute right-[calc(50%-28px)] top-1 min-w-5 rounded-full bg-red-700 px-1.5 py-0.5 text-[9px] font-black leading-none text-white">{newOrderCount > 9 ? "9+" : newOrderCount}</span>}</button>
          <button type="button" aria-current={tab === "account" ? "page" : undefined} onClick={() => setTab("account")} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-extrabold ${tab === "account" ? "bg-lavender text-iris" : "text-muted"}`}><UserRound size={20} /><span>Account</span></button>
        </div>
      </nav>
      {toast && <div role="status" className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#17152B] px-4 py-3 text-xs font-bold text-white shadow-xl">{toast}</div>}
    </main>
  );
}
