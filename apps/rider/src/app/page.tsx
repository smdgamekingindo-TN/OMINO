"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatInr, type AdminOrder, type CustomRequest, type CustomRequestMessage, type Product } from "@omino/shared";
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
  const [gpsActive, setGpsActive] = useState(false);
  const [lastGps, setLastGps] = useState<{ lat: number; lng: number } | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [customRequests, setCustomRequests] = useState<CustomRequest[]>([]);
  const [chatRequest, setChatRequest] = useState<CustomRequest | null>(null);
  const [chatMessages, setChatMessages] = useState<CustomRequestMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [mediaUploading, setMediaUploading] = useState(false);
  const [chatMediaUrls, setChatMediaUrls] = useState<Record<string, string>>({});
  const chatMediaUrlsRef = useRef<Record<string, string>>({});
  const [productFinderOpen, setProductFinderOpen] = useState(false);
  const [productQuery, setProductQuery] = useState("");
  const [chatProducts, setChatProducts] = useState<Product[]>([]);
  const [productSearchLoading, setProductSearchLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const recordingStartedAtRef = useRef<number>(0);
  const recordingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [unreadByRequest, setUnreadByRequest] = useState<Record<string, number>>({});
  const seenMessageIdsRef = useRef<Record<string, string>>({});
  const unreadPollInFlightRef = useRef(false);
  const chatPollInFlightRef = useRef<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastChatMessageIdRef = useRef<string | null>(null);
  const applyChatMessages = (messages: CustomRequestMessage[]) => {
    const latest = messages[messages.length - 1];
    if (lastChatMessageIdRef.current && latest && latest.id !== lastChatMessageIdRef.current && latest.senderRole === "customer") {
      playChime("alert");
      notify("New message from customer");
    }
    if (latest) lastChatMessageIdRef.current = latest.id;
    setChatMessages(messages);
  };
  const openChat = (request: CustomRequest) => {
    setChatMessages([]);
    lastChatMessageIdRef.current = null;
    setUnreadByRequest((current) => ({ ...current, [request.id]: 0 }));
    setChatDraft("");
    setChatRequest(request);
  };
  const closeChat = () => {
    setChatRequest(null);
    setChatMessages([]);
    lastChatMessageIdRef.current = null;
    setChatDraft("");
  };
  const [riderTab, setRiderTab] = useState<"orders" | "requests" | "account">("orders");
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
      const [res, reqRes] = await Promise.all([
        fetch(`${API_URL}/rider/orders`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_URL}/rider/requests`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      if (res.status === 401 || reqRes.status === 401) {
        activeRiderTokenRef.current = null;
        try { window.localStorage.removeItem("omino_rider_token"); window.sessionStorage.removeItem("omino_rider_token"); } catch {}
        setSavedToken(null);
        setGpsActive(false);
        notify("Your rider session expired. Please sign in again.");
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Failed to load deliveries");
      if (!reqRes.ok) {
        const requestError = await reqRes.json().catch(() => ({}));
        throw new Error(requestError.error ?? "Failed to load custom requests");
      }
      // Use the in-memory session as the authority so private-mode storage
      // failures do not prevent a valid rider session from loading.
      if (activeRiderTokenRef.current !== token) return;
      const nextOrders: AdminOrder[] = json.orders ?? [];
      if (typeof json.isOnline === "boolean") setOnline(json.isOnline);
      {
        const reqJson = await reqRes.json().catch(() => ({}));
        const nextRequests: CustomRequest[] = reqJson.requests ?? [];
        setCustomRequests(nextRequests);
        setChatRequest((current) => {
          if (!current) return null;
          return nextRequests.find((request) => request.id === current.id && request.status === "accepted") ?? null;
        });
      }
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

  useEffect(() => {
    if (!savedToken) return;
    let cancelled = false;
    const pollUnread = async () => {
      if (unreadPollInFlightRef.current) return;
      unreadPollInFlightRef.current = true;
      try {
      const activeRequests = customRequests.filter((request) => request.status === "accepted");
      await Promise.all(activeRequests.map(async (request) => {
        try {
          const response = await fetch(`${API_URL}/rider/requests/${request.id}/messages`, {
            headers: { Authorization: `Bearer ${savedToken}` },
          });
          const json = await response.json().catch(() => ({}));
          if (cancelled || !response.ok) return;
          const messages: CustomRequestMessage[] = json.messages ?? [];
          const latest = messages[messages.length - 1];
          if (!latest) return;
          const previousId = seenMessageIdsRef.current[request.id];
          seenMessageIdsRef.current[request.id] = latest.id;
          const previousIndex = previousId
            ? messages.findIndex((message) => message.id === previousId)
            : -1;
          const incomingMessages = messages.filter((message) => message.senderRole === "customer");
          const unreadCount = incomingMessages.filter((message) => !message.readAt).length;
          const newCustomerMessages = previousId && previousIndex >= 0
            ? messages.slice(previousIndex + 1).filter((message) => message.senderRole === "customer").length
            : 0;
          const chatIsOpen = chatRequest?.id === request.id;
          setUnreadByRequest((current) => ({ ...current, [request.id]: chatIsOpen ? 0 : unreadCount }));
          if (newCustomerMessages > 0 && !chatIsOpen) {
            const latestIncoming = messages.slice(previousIndex + 1).filter((message) => message.senderRole === "customer").at(-1);
            playChime("alert");
            notifyBrowser("New message from OMINO customer", latestIncoming?.message.slice(0, 120) ?? "You have a new custom request message.");
            notify(`New customer message · ${request.id.slice(0, 8)}`);
          }
        } catch {
          // Retry on the next unread check.
        }
      }));
      } finally {
        unreadPollInFlightRef.current = false;
      }
    };
    void pollUnread();
    const timer = setInterval(() => void pollUnread(), 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [savedToken, online, customRequests, chatRequest]);

  useEffect(() => {
    if (!savedToken || !chatRequest) return;
    let cancelled = false;
    const missingMedia = chatMessages.filter((message) => message.mediaUrl && !chatMediaUrlsRef.current[message.id]);
    void Promise.all(missingMedia.map(async (message) => {
      try {
        const response = await fetch(message.mediaUrl!, { headers: { Authorization: `Bearer ${savedToken}` } });
        if (!response.ok) throw new Error("Media unavailable");
        const objectUrl = URL.createObjectURL(await response.blob());
        if (cancelled) { URL.revokeObjectURL(objectUrl); return null; }
        chatMediaUrlsRef.current[message.id] = objectUrl;
        return [message.id, objectUrl] as const;
      } catch {
        return null;
      }
    })).then((loaded) => {
      if (cancelled) return;
      const entries = loaded.filter((item): item is readonly [string, string] => item !== null);
      if (entries.length) setChatMediaUrls((current) => ({ ...current, ...Object.fromEntries(entries) }));
    });
    return () => { cancelled = true; };
  }, [savedToken, chatRequest, chatMessages]);

  useEffect(() => () => {
    if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
    recordingTimeoutRef.current = null;
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.stop();
    }
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    Object.values(chatMediaUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
    chatMediaUrlsRef.current = {};
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  useEffect(() => {
    if (!savedToken || !chatRequest) return;
    let cancelled = false;
    const loadMessages = async () => {
      if (chatPollInFlightRef.current === chatRequest.id) return;
      chatPollInFlightRef.current = chatRequest.id;
      try {
        const response = await fetch(`${API_URL}/rider/requests/${chatRequest.id}/messages`, {
          headers: { Authorization: `Bearer ${savedToken}` },
        });
        const json = await response.json().catch(() => ({}));
        if (!cancelled && response.ok) {
          await fetch(`${API_URL}/rider/requests/${chatRequest.id}/messages/read`, {
            method: "POST",
            headers: { Authorization: `Bearer ${savedToken}` },
          });
          if (!cancelled) applyChatMessages(json.messages ?? []);
        }
      } catch { /* retry on next poll */ }
      finally { if (chatPollInFlightRef.current === chatRequest.id) chatPollInFlightRef.current = null; }
    };
    void loadMessages();
    const timer = setInterval(() => void loadMessages(), 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [savedToken, chatRequest]);

  async function sendChatMessage(e: React.FormEvent) {
    e.preventDefault();
    const message = chatDraft.trim();
    if (!savedToken || !chatRequest || !message || chatSending) return;
    setChatSending(true);
    try {
      const response = await fetch(`${API_URL}/rider/requests/${chatRequest.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${savedToken}` },
        body: JSON.stringify({ message }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error ?? "Could not send message");
      setChatDraft("");
      const latest = await fetch(`${API_URL}/rider/requests/${chatRequest.id}/messages`, {
        headers: { Authorization: `Bearer ${savedToken}` },
      });
      const data = await latest.json().catch(() => ({}));
      if (latest.ok) applyChatMessages(data.messages ?? []);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not send message");
    } finally {
      setChatSending(false);
    }
  }

  async function sendChatMedia(file: Blob, filename: string, durationSeconds = 0) {
    if (!savedToken || !chatRequest || mediaUploading) return;
    setMediaUploading(true);
    try {
      const form = new FormData();
      form.append("file", file, filename);
      if (durationSeconds > 0) form.append("durationSeconds", String(durationSeconds));
      const response = await fetch(`${API_URL}/rider/requests/${chatRequest.id}/messages/media`, {
        method: "POST",
        headers: { Authorization: `Bearer ${savedToken}` },
        body: form,
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error ?? "Could not upload media");
      const latest = await fetch(`${API_URL}/rider/requests/${chatRequest.id}/messages`, {
        headers: { Authorization: `Bearer ${savedToken}` },
      });
      const data = await latest.json().catch(() => ({}));
      if (latest.ok) applyChatMessages(data.messages ?? []);
      notify(file.type.startsWith("audio/") ? "Voice message sent" : "Photo sent");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not upload media");
    } finally {
      setMediaUploading(false);
    }
  }

  async function searchChatProducts() {
    const query = productQuery.trim();
    if (!query || productSearchLoading) return;
    setProductSearchLoading(true);
    try {
      const response = await fetch(`${API_URL}/search?q=${encodeURIComponent(query)}`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Could not search products");
      setChatProducts((result.products ?? []).slice(0, 8));
    } catch (err) {
      notify(err instanceof Error ? err.message : "Product search failed");
    } finally {
      setProductSearchLoading(false);
    }
  }

  async function sendProductSuggestion(product: Product) {
    if (!savedToken || !chatRequest || chatSending) return;
    const mrp = product.mrpPaise > product.pricePaise ? ` (MRP ${formatInr(product.mrpPaise)})` : "";
    const message = `🛍️ OMINO product suggestion\\n${product.emoji} ${product.name} · ${product.brand}\\nPack: ${product.unit}\\nPrice: ${formatInr(product.pricePaise)}${mrp}\\nPlease confirm if you want this item.`;
    setChatSending(true);
    try {
      const response = await fetch(`${API_URL}/rider/requests/${chatRequest.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${savedToken}` },
        body: JSON.stringify({ message }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Could not send product suggestion");
      const latest = await fetch(`${API_URL}/rider/requests/${chatRequest.id}/messages`, {
        headers: { Authorization: `Bearer ${savedToken}` },
      });
      const data = await latest.json().catch(() => ({}));
      if (latest.ok) applyChatMessages(data.messages ?? []);
      notify("Product and price sent to customer");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not send product suggestion");
    } finally {
      setChatSending(false);
    }
  }

  async function toggleVoiceRecording() {
    if (recording) {
      if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
      recordingTimeoutRef.current = null;
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      notify("Voice recording is not supported by this browser");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: BlobPart[] = [];
      recordingStartedAtRef.current = Date.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => notify("Voice recording failed. Try again.");
      recorder.onstop = () => {
        if (recordingTimeoutRef.current) clearTimeout(recordingTimeoutRef.current);
        recordingTimeoutRef.current = null;
        const duration = Math.min(120, Math.max(1, Math.round((Date.now() - recordingStartedAtRef.current) / 1000)));
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        stream.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;
        mediaRecorderRef.current = null;
        if (blob.size > 0) void sendChatMedia(blob, "voice-message.webm", duration);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      recordingTimeoutRef.current = setTimeout(() => {
        if (recorder.state === "recording") {
          recorder.stop();
          setRecording(false);
          notify("Voice message reached the 120-second limit and was sent");
        }
      }, 120_000);
      setRecording(true);
    } catch {
      notify("Microphone permission is required to record a voice message");
    }
  }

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
      notify(result.isOnline ? "You are now online and can receive custom requests" : "You are now offline");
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
        if (res.ok) setLastGps({ lat, lng });
      } catch {
        // GPS updates are best-effort; network failures must not escape the geolocation callback.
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
        body: JSON.stringify({ status, ...(cashCollected ? { cashCollected: true } : {}) }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error ?? "Could not update delivery status");
      notify(`Order #${orderId.slice(0, 8)} → ${status.replaceAll("_", " ")}`);
      await loadOrders();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update delivery status");
    }
  }

  async function updateCustomRequest(requestId: string, action: "accept" | "complete") {
    if (!savedToken) return;
    try {
      const response = await fetch(`${API_URL}/rider/requests/${requestId}/${action}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${savedToken}` },
        ...(action === "accept" ? { body: JSON.stringify({}) , headers: { "Content-Type": "application/json", Authorization: `Bearer ${savedToken}` } } : {}),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? `Could not ${action} custom request`);
      notify(action === "accept" ? "Accepted custom request!" : "Marked custom request completed!");
      await loadOrders();
    } catch (err) {
      notify(err instanceof Error ? err.message : `Could not ${action} custom request`);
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
    if (!gpsActive || !savedToken || !activeDeliveryIds) return;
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
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        void Promise.all(orderIds.map((orderId) => pushGps(orderId, latitude, longitude))).catch(() => {});
      },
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
    return () => navigator.geolocation.clearWatch(watchId);
  }, [gpsActive, savedToken, activeDeliveryIds, pushGps, notify]);

  if (!savedToken) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F6FC] p-4">
        <div className="omino-fade-up w-full max-w-md rounded-3xl border border-[#E8E5F2] bg-white p-5 shadow-xl sm:p-7">
          <div className="flex items-center justify-between">
            <span className="rounded-lg bg-[#6554D9] px-2.5 py-1 text-base font-black text-white">
              🛵 OMINO RIDER
            </span>
            <span className="rounded-full bg-[#EFEDFF] px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#6554D9]">
              Delivery App
            </span>
          </div>
          <h1 className="mt-5 text-2xl font-extrabold tracking-tight text-[#14181F]">Delivery Partner Login</h1>
          <p className="mt-1 text-xs text-[#706D83]">Sign in using the email and password provided by your OMINO administrator.</p>
          <form onSubmit={(e) => { e.preventDefault(); void signIn(); }} className="mt-4 space-y-3">
            <input required type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Rider email address" className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm text-[#14181F] focus:border-[#6554D9] focus:outline-none" />
            <div className="relative flex gap-2">
              <input required type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="min-w-0 flex-1 rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm text-[#14181F] focus:border-[#6554D9] focus:outline-none" />
              <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)} className="relative z-10 shrink-0 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-bold text-[#6554D9] active:bg-[#EFEDFF]">{showPassword ? "Hide" : "Show"}</button>
            </div>
            {error && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}
            <button type="submit" disabled={loginLoading} className="w-full rounded-xl bg-[#6554D9] py-3 text-sm font-extrabold text-white disabled:cursor-wait disabled:opacity-50">{loginLoading ? "Please wait..." : "Sign in"}</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F6FC] pb-24 text-[#14181F]">
      <header className="sticky top-0 z-30 border-b border-[#E8E5F2] bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="rounded-xl bg-[#17152B] px-3 py-1.5 text-sm font-black tracking-tight text-white">
              🛵 OMINO RIDER
            </span>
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
              <span className="hidden rounded-full bg-zinc-100 px-2.5 py-1 text-[10px] font-bold text-[#706D83] sm:inline-block">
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
          <div className="omino-interactive-card min-w-0 rounded-2xl border border-[#E8E5F2] bg-white p-3 sm:p-3.5">
            <div className="text-[10px] font-bold uppercase text-[#706D83]">
              Active Tasks
            </div>
            <div className="text-xl font-black text-[#6554D9]">
              {activeDeliveries.length}
            </div>
          </div>
          <div className="min-w-0 rounded-2xl border border-[#E8E5F2] bg-white p-3 sm:p-3.5">
            <div className="text-[10px] font-bold uppercase text-[#706D83]">
              Completed
            </div>
            <div className="text-xl font-black text-[#14181F]">
              {completedCount}
            </div>
          </div>
          <div className="min-w-0 rounded-2xl border border-[#E8E5F2] bg-white p-3 sm:p-3.5">
            <div className="text-[10px] font-bold uppercase text-[#706D83]">
              Payout
            </div>
            <div className="break-words text-lg font-black text-[#14181F] sm:text-xl">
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
          <section className="space-y-3 rounded-2xl border border-[#E8E5F2] bg-white p-4">
            <div>
              <h2 className="text-base font-extrabold text-[#14181F]">Rider account</h2>
              <p className="mt-1 text-xs text-[#706D83]">Manage availability and review delivery activity.</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-[#F7F6FC] p-3"><p className="text-[10px] font-bold uppercase text-[#706D83]">Availability</p><p className="mt-1 text-sm font-extrabold">{online ? "Online" : "Offline"}</p></div>
              <div className="rounded-xl bg-[#F7F6FC] p-3"><p className="text-[10px] font-bold uppercase text-[#706D83]">GPS sharing</p><p className="mt-1 text-sm font-extrabold">{gpsActive ? "Active" : "Inactive"}</p></div>
              <div className="rounded-xl bg-[#F7F6FC] p-3"><p className="text-[10px] font-bold uppercase text-[#706D83]">Completed deliveries</p><p className="mt-1 text-sm font-extrabold">{completedCount}</p></div>
              <div className="rounded-xl bg-[#F7F6FC] p-3"><p className="text-[10px] font-bold uppercase text-[#706D83]">Estimated payout</p><p className="mt-1 text-sm font-extrabold">{formatInr(earningsPaise)}</p><p className="mt-1 text-[10px] text-[#706D83]">@ ₹40 per delivery</p></div>
            </div>
            <div className="rounded-xl border border-[#E8E5F2] bg-[#F7F6FC] p-3">
              <p className="text-xs font-extrabold text-[#14181F]">Sound alerts</p>
              <p className="mt-1 text-[11px] text-[#706D83]">Tap once to test and allow delivery/chat sounds while the Rider app is open.</p>
              <button type="button" onClick={() => { playChime("order"); notify("Sound alert test played."); }} className="mt-3 rounded-xl border border-[#E8E5F2] bg-white px-4 py-2 text-xs font-extrabold text-[#6554D9]">Test sound</button>
            </div>
            <div className="rounded-xl border border-[#E8E5F2] bg-[#F7F6FC] p-3">
              <p className="text-xs font-extrabold text-[#14181F]">Background notifications</p>
              <p className="mt-1 text-[11px] text-[#706D83]">Receive delivery and customer chat alerts even when this tab is closed.</p>
              <button type="button" disabled={pushBusy} onClick={() => void togglePushNotifications()} className="mt-3 rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50">{pushBusy ? "Updating…" : pushEnabled ? "Disable push notifications" : "Enable push notifications"}</button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={availabilityUpdating} onClick={() => void toggleRiderAvailability()} className="rounded-xl border border-[#E8E5F2] px-4 py-2 text-xs font-extrabold text-[#6554D9] disabled:opacity-50">{availabilityUpdating ? "Updating…" : online ? "Go offline" : "Go online"}</button>
              <button type="button" onClick={() => setGpsActive((value) => !value)} className="rounded-xl border border-[#E8E5F2] px-4 py-2 text-xs font-extrabold text-[#6554D9]">{gpsActive ? "Stop GPS sharing" : "Start GPS sharing"}</button>
            </div>
            <p className="text-[11px] leading-relaxed text-[#706D83]">Payout is only an estimate at ₹40 per delivered order. It is not a verified settlement report.</p>
            <button type="button" onClick={() => {
              if (savedToken) {
                void disableWebPush(savedToken, "rider").catch(() => {});
                void fetch(`${API_URL}/rider/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${savedToken}` } }).catch(() => {});
              }
              try { window.localStorage.removeItem("omino_rider_token"); window.sessionStorage.removeItem("omino_rider_token"); } catch {}
              activeRiderTokenRef.current = null;
              setSavedToken(null);
              closeChat();
            }} className="w-full rounded-xl bg-[#17152B] px-4 py-3 text-xs font-extrabold text-white">Sign out</button>
          </section>
        ) : riderTab === "requests" ? (
          customRequests.length === 0 ? (
            <div className="rounded-2xl border border-[#E8E5F2] bg-white p-10 text-center">
              <div className="text-4xl">⚡</div>
              <p className="mt-2 text-sm font-bold text-[#14181F]">
                No custom requests right now
              </p>
              <p className="mt-1 text-xs text-[#706D83]">
                When nearby customers submit a custom text/photo request, it will appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {customRequests.map((req) => (
                <div
                  key={req.id}
                  className="space-y-2.5 rounded-2xl border border-[#F8CB46] bg-white p-4 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#FEF7E0] px-2.5 py-0.5 text-[10px] font-black uppercase text-[#14181F]">
                      ⚡ {req.status} · Pincode {req.pincode}
                    </span>
                    <span className="text-[11px] font-bold text-[#706D83]">
                      {new Date(req.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#14181F]">
                    {req.description}
                  </p>
                  {req.imageDataUrl && (
                    <img
                      src={req.imageDataUrl}
                      alt="Customer attachment"
                      className="max-h-48 rounded-xl border border-zinc-200 object-contain"
                    />
                  )}
                  <div className="text-xs text-[#706D83]">
                    {req.addressLine && <span>📍 {req.addressLine} · </span>}
                    {req.customerPhone && <span>📞 {req.customerPhone}</span>}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {req.status === "accepted" && req.assignedRiderPhone && (
                      <button type="button" onClick={() => openChat(req)}
                        className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white">
                        💬 Chat with customer{(unreadByRequest[req.id] ?? 0) > 0 ? ` · ${unreadByRequest[req.id]} new` : ""}
                      </button>
                    )}

                    {req.status === "dispatched" && (
                      <button
                        type="button"
                        disabled={!online}
                        onClick={() => void updateCustomRequest(req.id, "accept")}
                        className="rounded-xl bg-[#F8CB46] px-4 py-2 text-xs font-black text-[#14181F] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {online ? "✅ Accept Request" : "Go online to accept"}
                      </button>
                    )}
                    {req.status === "accepted" && (
                      <button
                        type="button"
                        onClick={() => void updateCustomRequest(req.id, "complete")}
                        className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white"
                      >
                        🎉 Mark Completed
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : loading && orders.length === 0 ? (
          <div className="h-48 animate-pulse rounded-2xl bg-zinc-200" />
        ) : activeDeliveries.length === 0 ? (
          <div className="rounded-2xl border border-[#E8E5F2] bg-white p-10 text-center">
            <div className="text-4xl">🛵</div>
            <p className="mt-2 text-sm font-bold text-[#14181F]">
              No active deliveries right now
            </p>
            <p className="mt-1 text-xs text-[#706D83]">
              New orders placed by customers will appear here automatically.
            </p>
          </div>
        ) : (
          activeDeliveries.map((order) => {
            const c = order.tracking?.customerCoords;
            const navUrl = c
              ? `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`
              : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                  `${order.address.line1}, ${order.address.landmark ? `${order.address.landmark}, ` : ""}${order.address.city} ${order.address.pincode}`,
                )}`;
            return (
              <div
                key={order.id}
                className="omino-interactive-card space-y-3 rounded-2xl border border-[#BCEAD0] bg-white p-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded-full bg-[#EFEDFF] px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#6554D9]">
                      {order.status.replaceAll("_", " ")} ·{" "}
                      {order.etaMinutes}m ETA
                    </span>
                    <h2 className="mt-1.5 text-base font-extrabold text-[#14181F]">
                      #{order.id.slice(0, 8)} ·{" "}
                      {order.customerName || `+91 ${order.customerPhone}`}
                    </h2>
                    <p className="text-xs text-[#706D83]">
                      📍 {order.address.label}: {order.address.line1},{" "}
                      {order.address.pincode}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-black text-[#14181F]">
                      {formatInr(order.bill.grandTotalPaise)}
                    </div>
                    <div className="text-[10px] font-bold uppercase text-[#706D83]">
                      {order.paymentMethod} · {order.paymentStatus}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#F7F6FC] p-2.5 text-xs text-[#706D83]">
                  {order.items.map((i) => (
                    <div key={i.productId}>
                      {i.emoji} {i.name} ({i.unit}) × {i.quantity}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-2">
                    <a
                      href={`tel:+91${order.customerPhone}`}
                      className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-[#14181F]"
                    >
                      📞 Call
                    </a>
                    <a
                      href={navUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-zinc-200 px-3 py-2 text-xs font-bold text-[#14181F]"
                    >
                      🗺️ Navigate
                    </a>
                    <button
                      type="button"
                      onClick={() => setGpsActive((v) => !v)}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                        gpsActive
                          ? "border-[#6554D9] bg-[#EFEDFF] text-[#6554D9]"
                          : "border-zinc-200 text-[#14181F]"
                      }`}
                    >
                      {gpsActive ? "📡 GPS Live" : "📡 Start GPS"}
                    </button>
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
                          className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-extrabold text-white"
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
                        className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white"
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

      <nav aria-label="Rider navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E8E5F2] bg-white/95 shadow-[0_-8px_24px_rgba(20,24,31,0.06)] backdrop-blur">
        <div className="mx-auto grid max-w-3xl grid-cols-3 px-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2">
          <button type="button" aria-current={riderTab === "orders" ? "page" : undefined} onClick={() => setRiderTab("orders")} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-extrabold transition-colors ${riderTab === "orders" ? "bg-[#EFEDFF] text-[#6554D9]" : "text-[#706D83] hover:bg-[#F7F6FC]"}`}>
            <span className="text-xl leading-none">📦</span>
            <span>Orders</span>
          </button>
          <button type="button" aria-current={riderTab === "requests" ? "page" : undefined} onClick={() => setRiderTab("requests")} className={`relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-extrabold transition-colors ${riderTab === "requests" ? "bg-[#EFEDFF] text-[#6554D9]" : "text-[#706D83] hover:bg-[#F7F6FC]"}`}>
            <span className="text-xl leading-none">💬</span>
            <span>Custom Requests</span>
            {customRequests.filter((request) => request.status !== "completed" && request.status !== "cancelled").length > 0 && <span className="absolute right-5 top-1 h-2 w-2 rounded-full bg-[#F8CB46]" />}
          </button>
          <button type="button" aria-current={riderTab === "account" ? "page" : undefined} onClick={() => setRiderTab("account")} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-extrabold transition-colors ${riderTab === "account" ? "bg-[#EFEDFF] text-[#6554D9]" : "text-[#706D83] hover:bg-[#F7F6FC]"}`}>
            <span className="text-xl leading-none">👤</span>
            <span>Account</span>
          </button>
        </div>
      </nav>

      {chatRequest && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
          <section className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
            <header className="flex items-center justify-between border-b border-[#E8E5F2] p-4">
              <div><h2 className="font-extrabold text-[#19172B]">Customer chat</h2><p className="text-[11px] text-[#706D83]">Custom request · {chatRequest.id.slice(0,8)}</p></div>
              <button type="button" onClick={closeChat} className="rounded-lg px-3 py-2 text-sm font-bold text-[#706D83]">✕</button>
            </header>
            <div className="min-h-64 flex-1 space-y-2 overflow-y-auto bg-[#F7F6FC] p-4">
              {chatMessages.length === 0 ? <p className="py-10 text-center text-xs text-[#706D83]">No messages yet. Message the customer with an update.</p> :
                chatMessages.map((msg) => <div key={msg.id} className={msg.senderRole === "rider" ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-[#6554D9] p-3 text-white" : "mr-auto max-w-[85%] rounded-2xl rounded-bl-sm border border-[#E8E5F2] bg-white p-3 text-[#19172B]"}>
                  {msg.mediaType === "image" && msg.mediaUrl ? <a href={chatMediaUrls[msg.id] ?? undefined} target="_blank" rel="noreferrer"><img src={chatMediaUrls[msg.id] ?? ""} alt="Chat attachment" className="mb-2 max-h-64 max-w-full rounded-xl object-contain" /></a> : null}
                  {msg.mediaType === "audio" && msg.mediaUrl ? <audio controls preload="metadata" src={chatMediaUrls[msg.id]} className="mb-2 max-w-full" /> : null}
                  {msg.message ? <p className="whitespace-pre-wrap text-sm">{msg.message}</p> : null}
                  <p className="mt-1 text-right text-[9px] opacity-70">{new Date(msg.createdAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}{msg.senderRole === "rider" ? <span className="ml-2">{msg.readAt ? "✓✓ Read" : "✓ Sent"}</span> : null}</p>
                </div>)}
              <div ref={chatEndRef} />
            </div>
            <div className="border-t border-[#E8E5F2] px-3 pt-3">
              <button type="button" onClick={() => setProductFinderOpen((open) => !open)} className="text-xs font-extrabold text-[#6554D9]">
                {productFinderOpen ? "− Hide product suggestions" : "+ Share a product and price"}
              </button>
              {productFinderOpen && <div className="mt-2 space-y-2">
                <form onSubmit={(event) => { event.preventDefault(); void searchChatProducts(); }} className="flex gap-2">
                  <input value={productQuery} onChange={(event) => setProductQuery(event.target.value)} placeholder="Search OMINO products…" className="min-w-0 flex-1 rounded-xl border border-[#E8E5F2] px-3 py-2 text-xs outline-none focus:border-[#6554D9]" />
                  <button type="submit" disabled={!productQuery.trim() || productSearchLoading} className="rounded-xl bg-[#EFEDFF] px-3 py-2 text-xs font-extrabold text-[#6554D9] disabled:opacity-50">{productSearchLoading ? "…" : "Search"}</button>
                </form>
                {chatProducts.length > 0 && <div className="max-h-48 space-y-2 overflow-y-auto">
                  {chatProducts.map((product) => <div key={product.id} className="flex items-center gap-2 rounded-xl border border-[#E8E5F2] p-2">
                    <img src={product.imageUrl?.startsWith("http") ? product.imageUrl : `${API_URL}${product.imageUrl ?? ""}`} alt="" className="h-12 w-12 rounded-lg bg-[#F7F6FC] object-contain" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-extrabold text-[#19172B]">{product.emoji} {product.name}</p>
                      <p className="truncate text-[10px] text-[#706D83]">{product.brand} · {product.unit}</p>
                      <p className="text-xs font-black text-[#0C831F]">{formatInr(product.pricePaise)} {product.mrpPaise > product.pricePaise && <span className="ml-1 font-normal text-[#8A879A] line-through">{formatInr(product.mrpPaise)}</span>}</p>
                    </div>
                    <button type="button" onClick={() => void sendProductSuggestion(product)} disabled={chatSending} className="rounded-lg bg-[#6554D9] px-2.5 py-2 text-[10px] font-extrabold text-white disabled:opacity-50">Send</button>
                  </div>)}
                </div>}
                {!productSearchLoading && productQuery.trim() && chatProducts.length === 0 && <p className="text-[10px] text-[#706D83]">No matching products yet. Try another name.</p>}
              </div>}
            </div>
            <form onSubmit={sendChatMessage} className="flex items-center gap-2 border-t border-[#E8E5F2] p-3">
              <input value={chatDraft} onChange={(e) => setChatDraft(e.target.value)} maxLength={2000} placeholder="Message customer…" className="min-w-0 flex-1 rounded-xl border border-[#E8E5F2] px-3 py-2 text-sm outline-none focus:border-[#6554D9]" />
              <button type="button" onClick={() => photoInputRef.current?.click()} disabled={mediaUploading || recording} aria-label="Attach photo" title="Attach photo" className="rounded-xl border border-[#E8E5F2] px-3 py-2 text-lg disabled:opacity-50">📷</button>
              <button type="button" onClick={() => void toggleVoiceRecording()} disabled={mediaUploading} aria-label={recording ? "Stop recording" : "Record voice message"} title={recording ? "Stop and send recording" : "Record voice message"} className={`rounded-xl px-3 py-2 text-lg disabled:opacity-50 ${recording ? "bg-red-100 text-red-700" : "border border-[#E8E5F2]"}`}>{recording ? "⏹" : "🎙️"}</button>
              <button disabled={!chatDraft.trim() || chatSending || mediaUploading || recording} className="rounded-xl bg-[#6554D9] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50">{chatSending ? "Sending…" : "Send"}</button>
              <input ref={photoInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void sendChatMedia(file, file.name); event.currentTarget.value = ""; }} />
            </form>
            {(recording || mediaUploading) && <p className="border-t border-[#E8E5F2] px-4 pb-3 text-[11px] font-semibold text-[#6554D9]">{recording ? "● Recording… tap stop to send" : "Uploading attachment…"}</p>}
          </section>
        </div>
      )}
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#14181F] px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
