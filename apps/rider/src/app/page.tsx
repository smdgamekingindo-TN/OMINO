"use client";

import Link from "next/link";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DeliveryOverview } from "../../../web/src/components/GoogleDeliveryMap";
import { formatInr, type AdminOrder } from "@omino/shared";
import { API_URL } from "@/lib/api";
import { enableWebPush, disableWebPush } from "@/lib/push";
import {
  notifyBrowser,
  playChime,
  requestNotificationPermission,
} from "@/lib/sound";

export default function RiderPanelPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [savedToken, setSavedToken] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const [availabilityUpdating, setAvailabilityUpdating] = useState(false);
  const [codes,setCodes]=useState<Record<string,string>>({});
  const [confirmed,setConfirmed]=useState<Record<string,number>>({});
  const [gpsActive, setGpsActive] = useState(false);
  const [lastGps, setLastGps] = useState<{ lat: number; lng: number } | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [riderTab, setRiderTab] = useState<"orders" | "account">("orders");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (!savedToken || !("serviceWorker" in navigator)) {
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
  }, [savedToken]);
  const prevActiveCountRef = useRef<number | null>(null);
  const ordersRefreshInFlightRef = useRef(false);
  const activeRiderTokenRef = useRef<string | null>(null);

  async function togglePushNotifications() {
    if (!savedToken || pushBusy) return;
    setPushBusy(true);
    try {
      if (pushEnabled) {
        await disableWebPush(savedToken, "rider");
        setPushEnabled(false);
        notify("Background notifications disabled.");
      } else {
        await enableWebPush(savedToken, "rider");
        setPushEnabled(true);
        notify("Background notifications enabled.");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update notification settings.");
    } finally {
      setPushBusy(false);
    }
  }

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  const loadOrders = useCallback(async (tokenOverride?: string) => {
    const token = tokenOverride ?? savedToken;
    if (!token || ordersRefreshInFlightRef.current) return;
    ordersRefreshInFlightRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/rider/orders`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 401) {
        activeRiderTokenRef.current = null;
        try { window.localStorage.removeItem("omino_rider_token"); window.sessionStorage.removeItem("omino_rider_token"); } catch {}
        setSavedToken(null);
        setGpsActive(false);
        notify("Your rider session expired. Please sign in again.");
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Failed to load deliveries");
      // Use the in-memory session as the authority so private-mode storage
      // failures do not prevent a valid rider session from loading.
      if (activeRiderTokenRef.current !== token) return;
      const nextOrders: AdminOrder[] = json.orders ?? [];
      if (typeof json.isOnline === "boolean") setOnline(json.isOnline);
      const activeCount = nextOrders.filter(
        (o) => o.status !== "delivered" && o.status !== "cancelled",
      ).length;
      if (
        prevActiveCountRef.current !== null &&
        activeCount > prevActiveCountRef.current
      ) {
        playChime("order");
        notifyBrowser("New OMINO Delivery!", "A new crate is ready for pickup.");
      }
      prevActiveCountRef.current = activeCount;
      setOrders(nextOrders);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error loading orders");
    } finally {
      ordersRefreshInFlightRef.current = false;
      setLoading(false);
    }
  }, [savedToken]);

  useEffect(() => {
    let k: string | null = null;
    try { k = window.localStorage.getItem("omino_rider_token"); } catch {}
    if (!k) {
      try { k = window.sessionStorage.getItem("omino_rider_token"); } catch {}
    }
    if (k) {
      try { window.localStorage.setItem("omino_rider_token", k); } catch {}
      activeRiderTokenRef.current = k;
      setSavedToken(k);
      loadOrders(k);
    }
  }, [loadOrders]);

  useEffect(() => {
    if (!savedToken) return;
    const timer = setInterval(() => loadOrders(), 5000);
    return () => clearInterval(timer);
  }, [savedToken, online, loadOrders]);

  async function toggleRiderAvailability() {
    if (!savedToken || availabilityUpdating) return;
    setAvailabilityUpdating(true);
    const nextOnline = !online;
    try {
      const response = await fetch(`${API_URL}/rider/availability`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${savedToken}` },
        body: JSON.stringify({ isOnline: nextOnline }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Could not update availability");
      setOnline(result.isOnline);
      notify(result.isOnline ? "You are now online and can receive deliveries" : "You are now offline");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update availability");
    } finally {
      setAvailabilityUpdating(false);
    }
  }

  async function signIn() {
    if (!email.trim() || !password) {
      setError("Enter your rider email and password.");
      return;
    }
    setLoginLoading(true); setError(null);
    try {
      const res = await fetch(`${API_URL}/rider/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), password }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.token) throw new Error(json.error ?? "Invalid email or password");
      try { window.localStorage.setItem("omino_rider_token", json.token); } catch {
        // Keep the authenticated session in memory when browser storage is unavailable.
      }
      activeRiderTokenRef.current = json.token; setSavedToken(json.token); setOnline(Boolean(json.rider?.isOnline));
      void requestNotificationPermission().catch(() => {}); await loadOrders(json.token);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to sign in"); }
    finally { setLoginLoading(false); }
  }

  const pushGps = useCallback(
    async (orderId: string, lat: number, lng: number) => {
      if (!savedToken) return;
      try {
        const res = await fetch(`${API_URL}/rider/orders/${orderId}/location`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${savedToken}`,
          },
          body: JSON.stringify({ lat, lng }),
        });
        if(!res.ok)throw new Error();
        setLastGps({lat,lng});
        setConfirmed(v=>({...v,[orderId]:Date.now()}));
      } catch {
        setConfirmed(v=>({...v,[orderId]:0}));
        notify("GPS upload failed. Check your connection.");
      }
    },
    [savedToken, notify],
  );

  async function updateStatus(orderId: string, status: string, cashCollected = false) {
    if (!savedToken) return;
    try {
      const res = await fetch(`${API_URL}/rider/orders/${orderId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${savedToken}`,
        },
        body: JSON.stringify({ status, otp:codes[orderId], ...(cashCollected ? { cashCollected: true } : {}) }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error ?? "Could not update delivery status");
      if(status==="out_for_delivery")setGpsActive(true);
      notify(`Order #${orderId.slice(0, 8)} → ${status.replaceAll("_", " ")}`);
      await loadOrders();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update delivery status");
    }
  }

  const activeDeliveries = useMemo(
    () =>
      orders.filter(
        (o) => o.status !== "delivered" && o.status !== "cancelled",
      ),
    [orders],
  );
  const activeDeliveryIds = useMemo(
    () => activeDeliveries.filter((order) => order.status === "out_for_delivery").map((order) => order.id).join(","),
    [activeDeliveries],
  );
  const completedCount = orders.filter((o) => o.status === "delivered").length;
  const earningsPaise = completedCount * 4000;

  useEffect(() => {
    if (!gpsActive || !savedToken || !activeDeliveryIds) {setConfirmed({});setLastGps(null);return;}
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsActive(false);
      notify("GPS is not supported by this browser.");
      return;
    }
    if (!window.isSecureContext) {
      setGpsActive(false);
      notify("GPS requires HTTPS (or localhost). Open the secure Rider app URL.");
      return;
    }
    const orderIds = activeDeliveryIds.split(",");
    let alive=true,last=0;
    function send(pos:GeolocationPosition){
      if(!alive||Date.now()-last<4000)return;
      last=Date.now();
      for(const id of orderIds)void pushGps(id,pos.coords.latitude,pos.coords.longitude);
    }
    const tick=setInterval(()=>navigator.geolocation.getCurrentPosition(send,()=>{}, {maximumAge:5000,timeout:12000,enableHighAccuracy:true}),25000);
    const watchId = navigator.geolocation.watchPosition(send,
      (error) => {
        setGpsActive(false);
        notify(error.code === error.PERMISSION_DENIED
          ? "Location permission denied. Allow location access and try again."
          : error.code === error.TIMEOUT
            ? "GPS timed out. Check location services and try again."
            : "Could not read your location. Check device location services.");
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
    return () => {alive=false;clearInterval(tick);navigator.geolocation.clearWatch(watchId)};
  }, [gpsActive, savedToken, activeDeliveryIds, pushGps, notify]);

  if (!savedToken) {
    return (
      <div className="partner-auth flex min-h-screen items-center justify-center bg-canvas p-4">
        <div className="omino-fade-up partner-panel w-full max-w-md rounded-3xl border border-divider bg-white p-5 shadow-xl sm:p-7">
          <div className="flex items-center gap-3">
            <span className="partner-icon" aria-hidden="true" />
            <div>
              <p className="text-lg font-black tracking-tight">OMINO Rider</p>
              <p className="text-xs font-bold uppercase tracking-widest text-iris">Delivery partner</p>
            </div>
          </div>
          <h1 className="mt-7 text-3xl font-black tracking-tight">Sign in</h1>
          <p className="mt-2 text-sm text-muted">Use your approved rider account.</p>
          <form onSubmit={(e) => { e.preventDefault(); void signIn(); }} className="mt-4 space-y-3">
            <input required type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Rider email address" className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm text-ink focus:border-iris focus:outline-none" />
            <div className="relative flex gap-2">
              <input required type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="min-w-0 flex-1 rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm text-ink focus:border-iris focus:outline-none" />
              <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)} className="relative z-10 shrink-0 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-bold text-iris active:bg-lavender">{showPassword ? "Hide" : "Show"}</button>
            </div>
            <Link href="/forgot-password" className="block text-right text-sm font-bold text-iris hover:underline">Forgot password?</Link>
            {error && <p role="alert" className="text-xs font-semibold text-red-700">{error}</p>}
            <button type="submit" disabled={loginLoading} className="w-full rounded-xl bg-iris py-3 text-sm font-extrabold text-white disabled:cursor-wait">{loginLoading ? "Please wait..." : "Sign in"}</button>
          </form>
          <div className="mt-6 border-t border-divider pt-5 text-center">
            <p className="text-sm text-muted">New to OMINO?</p>
            <Link href="/register" className="mt-2 block rounded-xl border border-iris bg-white px-4 py-3 text-sm font-bold text-iris hover:bg-lavender">
              Register as a rider
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas pb-[calc(6rem+env(safe-area-inset-bottom))] text-ink">
      <header className="sticky top-0 z-30 border-b border-divider bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex items-center gap-2 text-sm font-black tracking-tight"><span className="partner-icon" aria-hidden="true" /> OMINO Rider</span>
            <button
              type="button"
              onClick={() => void toggleRiderAvailability()}
              disabled={availabilityUpdating}
              className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                online
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-zinc-200 text-zinc-600"
              }`}
            >
              {availabilityUpdating ? "Updating…" : online ? "● Online" : "○ Offline"}
            </button>
            {lastGps && (
              <span className="hidden rounded-full bg-zinc-100 px-2.5 py-1 text-[10px] font-bold text-muted sm:inline-block">
                📡 {lastGps.lat.toFixed(4)}, {lastGps.lng.toFixed(4)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (savedToken) {
                  void disableWebPush(savedToken, "rider").catch(() => {});
                  void fetch(`${API_URL}/rider/auth/logout`, {
                    method: "POST",
                    headers: { Authorization: `Bearer ${savedToken}` },
                  });
                }
                try { window.localStorage.removeItem("omino_rider_token"); window.sessionStorage.removeItem("omino_rider_token"); } catch {}
                activeRiderTokenRef.current = null;
                setGpsActive(false);
                setSavedToken(null);
              }}
              className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-bold"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="omino-page-enter mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-4 sm:py-5">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
          <div className="omino-interactive-card min-w-0 rounded-2xl border border-divider bg-white p-3 sm:p-3.5">
            <div className="text-[10px] font-bold uppercase text-muted">
              Active Tasks
            </div>
            <div className="text-xl font-black text-iris">
              {activeDeliveries.length}
            </div>
          </div>
          <div className="min-w-0 rounded-2xl border border-divider bg-white p-3 sm:p-3.5">
            <div className="text-[10px] font-bold uppercase text-muted">
              Completed
            </div>
            <div className="text-xl font-black text-ink">
              {completedCount}
            </div>
          </div>
          <div className="min-w-0 rounded-2xl border border-divider bg-white p-3 sm:p-3.5">
            <div className="text-[10px] font-bold uppercase text-muted">
              Payout
            </div>
            <div className="break-words text-lg font-black text-ink sm:text-xl">
              {formatInr(earningsPaise)}
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 p-3 text-xs font-bold text-red-700">
            {error}
          </div>
        )}

        {riderTab === "account" ? (
          <section className="space-y-3 rounded-2xl border border-divider bg-white p-4">
            <div>
              <h2 className="text-base font-extrabold text-ink">Rider account</h2>
              <section className="my-3 rounded-xl bg-canvas p-3 text-sm"><strong>Ratings & reviews · {orders.find(o=>o.riderStars)?.tracking?.rider.rating??"Not rated"}</strong>
              {orders.filter(o=>o.riderStars).map(o=><p key={o.id} className="mt-2 break-words">{o.riderStars}★ {o.riderReview}</p>)}</section>
              <p className="mt-1 text-xs text-muted">Manage availability and review delivery activity.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-canvas p-3"><p className="text-[10px] font-bold uppercase text-muted">Availability</p><p className="mt-1 text-sm font-extrabold">{online ? "Online" : "Offline"}</p></div>
              <div className="rounded-xl bg-canvas p-3"><p className="text-[10px] font-bold uppercase text-muted">GPS sharing</p><p className="mt-1 text-sm font-extrabold">{gpsActive ? "Active" : "Inactive"}</p></div>
              <div className="rounded-xl bg-canvas p-3"><p className="text-[10px] font-bold uppercase text-muted">Completed deliveries</p><p className="mt-1 text-sm font-extrabold">{completedCount}</p></div>
              <div className="rounded-xl bg-canvas p-3"><p className="text-[10px] font-bold uppercase text-muted">Estimated payout</p><p className="mt-1 text-sm font-extrabold">{formatInr(earningsPaise)}</p><p className="mt-1 text-[10px] text-muted">@ ₹40 per delivery</p></div>
            </div>
            <div className="rounded-xl border border-divider bg-canvas p-3">
              <p className="text-xs font-extrabold text-ink">Sound alerts</p>
              <p className="mt-1 text-[11px] text-muted">Tap once to test and allow delivery sounds while the Rider app is open.</p>
              <button type="button" onClick={() => { playChime("order"); notify("Sound alert test played."); }} className="mt-3 rounded-xl border border-divider bg-white px-4 py-2 text-xs font-extrabold text-iris">Test sound</button>
            </div>
            <div className="rounded-xl border border-divider bg-canvas p-3">
              <p className="text-xs font-extrabold text-ink">Background notifications</p>
              <p className="mt-1 text-[11px] text-muted">Receive delivery alerts even when this tab is closed.</p>
              <button type="button" disabled={pushBusy} onClick={() => void togglePushNotifications()} className="mt-3 rounded-xl bg-iris px-4 py-2 text-xs font-extrabold text-white">{pushBusy ? "Updating…" : pushEnabled ? "Disable push notifications" : "Enable push notifications"}</button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={availabilityUpdating} onClick={() => void toggleRiderAvailability()} className="rounded-xl border border-divider px-4 py-2 text-xs font-extrabold text-iris">{availabilityUpdating ? "Updating…" : online ? "Go offline" : "Go online"}</button>
              <button type="button" onClick={() => setGpsActive((value) => !value)} className="rounded-xl border border-divider px-4 py-2 text-xs font-extrabold text-iris">{gpsActive ? "Stop GPS sharing" : "Start GPS sharing"}</button>
            </div>
            <p className="text-[11px] leading-relaxed text-muted">Payout is only an estimate at ₹40 per delivered order. It is not a verified settlement report.</p>
            <button type="button" onClick={() => {
              if (savedToken) {
                void disableWebPush(savedToken, "rider").catch(() => {});
                void fetch(`${API_URL}/rider/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${savedToken}` } }).catch(() => {});
              }
              try { window.localStorage.removeItem("omino_rider_token"); window.sessionStorage.removeItem("omino_rider_token"); } catch {}
              activeRiderTokenRef.current = null;
              setSavedToken(null);
            }} className="w-full rounded-xl bg-[#17152B] px-4 py-3 text-xs font-extrabold text-white">Sign out</button>
          </section>
        ) : loading && orders.length === 0 ? (
          <div className="h-48 animate-pulse rounded-2xl bg-zinc-200" />
        ) : activeDeliveries.length === 0 ? (
          <div className="rounded-2xl border border-divider bg-white p-10 text-center">
            <span className="partner-icon" aria-hidden="true" />
            <p className="mt-2 text-sm font-bold text-ink">
              No active deliveries right now
            </p>
            <p className="mt-1 text-xs text-muted">
              New orders placed by customers will appear here automatically.
            </p>
          </div>
        ) : (
          activeDeliveries.map((order) => {
            const target=order.tracking?.customerCoords;
            const live=gpsActive&&Date.now()-(confirmed[order.id]??0)<90000;
            return (
              <div
                key={order.id}
                className="omino-interactive-card space-y-3 rounded-2xl border border-divider bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded-full bg-lavender px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-iris">
                      {order.status.replaceAll("_", " ")} ·{" "}
                      {order.etaMinutes}m ETA
                    </span>
                    <h2 className="mt-1.5 text-base font-extrabold text-ink">
                      #{order.id.slice(0, 8)} ·{" "}
                      {order.customerName || `+91 ${order.customerPhone}`}
                    </h2>
                    <p className="text-xs text-muted">
                      📍 {order.address.label}: {order.address.line1},{" "}
                      {[order.address.line2, order.address.landmark, order.address.city, order.address.pincode].filter(Boolean).join(", ")}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-black text-ink">
                      {formatInr(order.bill.grandTotalPaise)}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-muted">
                      {order.paymentMethod} · {order.paymentStatus}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-canvas p-2.5 text-xs text-muted">
                  {order.items.map((i) => (
                    <div key={i.productId}>
                      {i.emoji} {i.name} ({i.unit}) × {i.quantity}
                    </div>
                  ))}
                </div>

                {order.status==="out_for_delivery"&&<div className="my-3 grid gap-3">
                  {target&&<strong>{order.tracking?.customerLive?"Customer live location":"Saved delivery pin"}</strong>}
                  {target ? (live&&lastGps?<DeliveryOverview key={order.id} origin={lastGps} destination={target}/>:<p>Start GPS for in-app directions.</p>):<p className="text-xs">Address only · No GPS destination was shared.</p>}
                  <label className="text-sm font-bold">Delivery OTP
                    <input className="mt-1 w-full rounded-xl border p-3 tracking-widest" inputMode="numeric" placeholder="6 digits" value={codes[order.id]??""} onChange={e=>setCodes({...codes,[order.id]:e.target.value.replace(/\D/g,"").slice(0,6)})}/>
                  </label></div>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`tel:+91${order.customerPhone}`}
                      className="inline-flex items-center rounded-xl border border-field px-3 py-2 text-xs font-bold text-ink"
                    >
                      📞 Call
                    </a>
                    {order.status==="out_for_delivery" && <>
                    <button
                      type="button"
                      onClick={() => setGpsActive((v) => !v)}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                        gpsActive
                          ? "border-iris bg-lavender text-iris"
                          : "border-zinc-200 text-ink"
                      }`}
                    >
                      {live?"GPS live":gpsActive?"Connecting GPS…":"Start GPS"}
                    </button></>}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {order.status === "placed" && (
                      <span className="rounded-xl bg-zinc-100 px-4 py-2 text-xs font-bold text-zinc-600">
                        Waiting for merchant to prepare
                      </span>
                    )}
                    {order.status === "packing" && (
                      order.merchantReady === false ? (
                        <span className="rounded-xl bg-amber-50 px-4 py-2 text-xs font-bold text-amber-800">
                          Waiting for merchant items
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void updateStatus(order.id, "out_for_delivery")}
                          className="rounded-xl bg-iris px-4 py-2 text-xs font-extrabold text-white"
                        >
                          📦 Pick Up Crate
                        </button>
                      )
                    )}
                    {order.status === "out_for_delivery" && (
                      <button
                        type="button"
                        onClick={() => {
                          const amount = order.bill.grandTotalPaise;
                          const confirmed = order.paymentMethod !== "cod" || window.confirm(`Confirm you received ₹${(amount / 100).toFixed(2)} in cash from the customer? This records the full COD collection.`);
                          if (confirmed) void updateStatus(order.id, "delivered", order.paymentMethod === "cod");
                        }}
                        className="rounded-xl bg-iris px-4 py-2 text-xs font-extrabold text-white"
                      >
                        {order.paymentMethod === "cod" ? `💵 Collect ₹${(order.bill.grandTotalPaise / 100).toFixed(2)} & Deliver` : "✅ Mark Delivered"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </main>

      <nav aria-label="Rider navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-divider bg-white/95 shadow-[0_-8px_24px_rgba(20,24,31,0.06)] backdrop-blur">
        <div className="mx-auto grid max-w-3xl grid-cols-2 px-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2">
          <button type="button" aria-current={riderTab === "orders" ? "page" : undefined} onClick={() => setRiderTab("orders")} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-extrabold transition-colors ${riderTab === "orders" ? "bg-lavender text-iris" : "text-muted hover:bg-canvas"}`}>
            <span className="text-xl leading-none">📦</span>
            <span>Orders</span>
          </button>
          <button type="button" aria-current={riderTab === "account" ? "page" : undefined} onClick={() => setRiderTab("account")} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-extrabold transition-colors ${riderTab === "account" ? "bg-lavender text-iris" : "text-muted hover:bg-canvas"}`}>
            <span className="text-xl leading-none">👤</span>
            <span>Account</span>
          </button>
        </div>
      </nav>

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
