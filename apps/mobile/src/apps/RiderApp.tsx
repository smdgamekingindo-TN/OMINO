import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { palette, PartnerButton, PartnerLogin, PartnerNav } from "@/components/PartnerUI";
import { deliveryDirections, type LatLng } from "@omino/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import * as Location from "expo-location";
import { Alert, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { API_URL, mobileStorage } from "@/lib/api";
import { registerNativePush, unregisterNativePush } from "@/lib/native-push";

type RiderOrder = {
  id: string; status: string; merchantReady?: boolean; paymentMethod: string; paymentStatus?: string;
  etaMinutes?: number; bill: { grandTotalPaise: number };
  tracking?: { customerCoords?: LatLng | null };
  address: { label?: string; line1: string; line2?: string; landmark?: string; city: string; pincode: string };
  customerPhone?: string; customerName?: string | null;
  items?: { productId: string; name: string; emoji?: string; unit?: string; quantity: number }[];
};
type RiderRequest = {
  id: string; status: string; pincode: string; description: string;
  imageDataUrl?: string | null; addressLine?: string | null;
  customerPhone?: string | null; createdAt: string;
};
type RiderChatMessage = {
  id: string;
  message: string;
  senderRole: "customer" | "rider" | "admin";
  readAt?: string | null;
  createdAt: string;
};

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

export default function RiderApp() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [riderName, setRiderName] = useState("");
  const [orders, setOrders] = useState<RiderOrder[]>([]);
  const [requests, setRequests] = useState<RiderRequest[]>([]);
  const [activeTab, setActiveTab] = useState<"orders" | "requests" | "account">("orders");
  const [online, setOnline] = useState(false);
  const [updating, setUpdating] = useState(false);
  const availabilityVersion = useRef(0);
  const [busy, setBusy] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [error, setError] = useState("");
  const [gpsStatus, setGpsStatus] = useState("Waiting for an active delivery");
  const [lastLocationAt, setLastLocationAt] = useState<string | null>(null);
  const [chatRequestId, setChatRequestId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<RiderChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const chatPollInFlightRef = useRef<string | null>(null);
  const activeTokenRef = useRef<string | null>(null);
  const refreshesRef = useRef(new Map<string, Promise<void>>());

  const refreshWorkspace = useCallback((auth: string): Promise<void> => {
    const inFlight = refreshesRef.current.get(auth);
    if (inFlight) return inFlight;

    const refresh = (async () => {
      const version = availabilityVersion.current;
      const [orderResponse, requestResponse] = await Promise.all([
        fetch(`${API_URL}/rider/orders`, { headers: { Authorization: `Bearer ${auth}` } }),
        fetch(`${API_URL}/rider/requests`, { headers: { Authorization: `Bearer ${auth}` } }),
      ]);
      const [orderData, requestData] = await Promise.all([
        orderResponse.json().catch(() => ({})),
        requestResponse.json().catch(() => ({})),
      ]);
      if (!orderResponse.ok) throw new Error(orderData.error ?? "Unable to load assigned orders");
      if (!requestResponse.ok) throw new Error(requestData.error ?? "Unable to load custom requests");
      // Ignore responses from a session that has since signed out or changed.
      if (activeTokenRef.current !== auth) return;
      if (version === availabilityVersion.current && typeof orderData.isOnline === "boolean") {
        setOnline(orderData.isOnline);
      }
      setOrders(orderData.orders ?? []);
      setRequests(requestData.requests ?? []);
    })();

    refreshesRef.current.set(auth, refresh);
    void refresh.finally(() => {
      if (refreshesRef.current.get(auth) === refresh) refreshesRef.current.delete(auth);
    }).catch(() => undefined);
    return refresh;
  }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await mobileStorage.initialize();
        const saved = mobileStorage.getToken();
        if (saved) {
          activeTokenRef.current = saved;
          try { await refreshWorkspace(saved); if (active) { setToken(saved); setRiderName(mobileStorage.getRiderName() ?? "Rider"); void registerNativePush("rider", saved); } }
          catch { await mobileStorage.setToken(null); await mobileStorage.setRiderName(null); }
        }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Unable to restore secure session"); }
      finally { if (active) setAuthReady(true); }
    })();
    return () => { active = false; };
  }, [refreshWorkspace]);


  useEffect(() => {
    activeTokenRef.current = token;
    if (token) refreshWorkspace(token).catch(e => setError(e instanceof Error ? e.message : "Unable to refresh workspace"));
  }, [token, refreshWorkspace]);

  useEffect(() => {
    if (!token || !online) return;
    const timer = setInterval(() => refreshWorkspace(token).catch(e => setError(e instanceof Error ? e.message : "Refresh failed")), 5000);
    return () => clearInterval(timer);
  }, [token, online, refreshWorkspace]);

  const chatRequestIsActive = activeTab === "requests" && requests.some(item => item.id === chatRequestId && item.status === "accepted");
  useEffect(() => {
    if (!token || !chatRequestId || !chatRequestIsActive) return;
    let cancelled = false;
    const loadMessages = async () => {
      if (chatPollInFlightRef.current === chatRequestId) return;
      chatPollInFlightRef.current = chatRequestId;
      try {
        const response = await fetch(`${API_URL}/rider/requests/${chatRequestId}/messages`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "Unable to load request chat");
        if (cancelled || activeTokenRef.current !== token) return;
        const messages = (data.messages ?? []) as RiderChatMessage[];
        const readResponse = await fetch(`${API_URL}/rider/requests/${chatRequestId}/messages/read`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!readResponse.ok) {
          const readData = await readResponse.json().catch(() => ({}));
          throw new Error(readData.error ?? "Unable to mark messages as read");
        }
        if (!cancelled && activeTokenRef.current === token) setChatMessages(messages);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Unable to refresh request chat");
      } finally {
        if (chatPollInFlightRef.current === chatRequestId) chatPollInFlightRef.current = null;
      }
    };
    void loadMessages();
    const timer = setInterval(() => void loadMessages(), 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      if (chatPollInFlightRef.current === chatRequestId) chatPollInFlightRef.current = null;
    };
  }, [token, chatRequestId, chatRequestIsActive]);

  async function sendChatMessage() {
    const message = chatDraft.trim();
    if (!token || !chatRequestId || !message || chatSending) return;
    setChatSending(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/rider/requests/${chatRequestId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Unable to send message");
      if (activeTokenRef.current === token) {
        setChatDraft("");
        setChatMessages((current) => [...current, data.message as RiderChatMessage]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to send message");
    } finally {
      setChatSending(false);
    }
  }

  async function signIn() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_URL}/rider/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), password }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.token) throw new Error(data.error ?? "Invalid email or password");
      activeTokenRef.current = data.token;
      await refreshWorkspace(data.token);
      await mobileStorage.setToken(data.token);
      await mobileStorage.setRiderName(data.rider?.name ?? "Rider");
      setPassword(""); setToken(data.token); setRiderName(data.rider?.name ?? "Rider");
      void registerNativePush("rider", data.token);
    } catch (e) { setError(e instanceof Error ? e.message : "Sign in failed"); }
    finally { setBusy(false); }
  }

  async function confirmPickup(order: RiderOrder) {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted" || !(await Location.hasServicesEnabledAsync())) {
        Alert.alert("Location required", "Enable location permission and GPS before confirming pickup so the customer can track delivery.");
        return;
      }
      Alert.alert("Confirm order pickup", "Confirm you have collected the order. Live location sharing will start while the delivery is active.", [
        { text: "Cancel", style: "cancel" },
        { text: "Confirm pickup", onPress: () => { void updateStatus(order, "out_for_delivery"); } },
      ]);
    } catch { Alert.alert("Location unavailable", "Check device location settings and try again."); }
  }

  async function updateStatus(order: RiderOrder, status: "out_for_delivery" | "delivered") {
    const perform = async () => {
      setBusy(true); setError("");
      try {
        const response = await fetch(`${API_URL}/rider/orders/${order.id}/status`, {
          method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ status, ...(status === "delivered" && order.paymentMethod === "cod" ? { cashCollected: true } : {}) }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "Unable to update order");
        await refreshWorkspace(token!);
      } catch (e) { setError(e instanceof Error ? e.message : "Order update failed"); }
      finally { setBusy(false); }
    };
    if (status === "delivered" && order.paymentMethod === "cod") {
      Alert.alert("Confirm cash collection", `Confirm you collected the full ${money(order.bill.grandTotalPaise)} from the customer.`, [{ text: "Cancel", style: "cancel" }, { text: "Cash received", onPress: () => { void perform(); } }]);
    } else await perform();
  }

  async function updateRequest(request: RiderRequest, action: "accept" | "complete") {
    if (!token) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API_URL}/rider/requests/${request.id}/${action}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        ...(action === "accept" ? { body: JSON.stringify({}) } : {}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? `Unable to ${action} request`);
      await refreshWorkspace(token);
    } catch (e) { setError(e instanceof Error ? e.message : "Request update failed"); }
    finally { setBusy(false); }
  }

  async function toggleAvailability() {
    if (!token || updating) return;
    setUpdating(true);
    setError("");
    try {
      const response = await fetch(`${API_URL}/rider/availability`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ isOnline: !online }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.isOnline !== "boolean") throw new Error(data.error ?? "Unable to update availability");
      if (activeTokenRef.current !== token) return;
      availabilityVersion.current++;
      setOnline(data.isOnline);
    } catch (e) {
      if (activeTokenRef.current === token) setError(e instanceof Error ? e.message : "Unable to update availability");
    } finally { setUpdating(false); }
  }

  async function signOut() {
    activeTokenRef.current = null;
    if (token) { await unregisterNativePush("rider", token); await fetch(`${API_URL}/rider/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined); }
    await mobileStorage.setToken(null);
    await mobileStorage.setRiderName(null);
    setActiveTab("orders"); setOnline(false); setLastLocationAt(""); setToken(null); setOrders([]); setRequests([]); setRiderName("");
    setChatRequestId(null); setChatMessages([]); setChatDraft("");
  }

  const activeOrders = orders.filter(order => order.status !== "delivered" && order.status !== "cancelled");
  const completedCount = orders.filter(order => order.status === "delivered").length;
  const activeDeliveryIds = activeOrders
    .filter(order => order.status === "out_for_delivery")
    .map(order => order.id)
    .join(",");

  const gpsPaused = !token ? "Sign in to enable delivery location sharing"
    : !activeDeliveryIds ? "Waiting for an active delivery"
    : Platform.OS === "web" ? "Live GPS tracking is available in the Android and iOS app"
    : null;

  useEffect(() => {
    if (gpsPaused || !token) return;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;
    let receivedFix = false;

    async function startLocationSharing() {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (permission.status !== "granted") {
        setGpsStatus("Location permission denied — enable it in device settings");
        return;
      }
      setGpsStatus("Starting location sharing…");

      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 10000,
          distanceInterval: 25,
        },
        async position => {
          if (cancelled) return;
          receivedFix = true;
          const coordinates = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
          try {
            const deliveryIds = activeDeliveryIds.split(",");
            const responses = await Promise.all(deliveryIds.map(orderId =>
              fetch(`${API_URL}/rider/orders/${orderId}/location`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(coordinates),
              }),
            ));
            const failed = responses.find(response => !response.ok);
            if (failed) {
              const data = await failed.json().catch(() => ({}));
              throw new Error(data.error ?? "Unable to share rider location");
            }
            if (!cancelled) {
              setLastLocationAt(new Date(position.timestamp).toLocaleTimeString());
              setGpsStatus("Sharing live location with the customer");
            }
          } catch (e) {
            if (!cancelled) {
              setGpsStatus(e instanceof Error ? e.message : "Location update failed");
            }
          }
        },
      );
      if (cancelled) subscription.remove();
      else if (!receivedFix) setGpsStatus("GPS active — waiting for first location fix");
    }

    void startLocationSharing().catch(e => {
      if (!cancelled) setGpsStatus(e instanceof Error ? e.message : "Unable to start GPS tracking");
    });

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [token, gpsPaused, activeDeliveryIds]);

  if (!authReady || !token) return (
    <PartnerLogin role="rider" ready={authReady} busy={busy} error={error}
      email={email} setEmail={setEmail} password={password} setPassword={setPassword} signIn={signIn} />
  );

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      <View style={styles.header}>
          <Text style={styles.brand}>OMINO <Text style={styles.accent}>RIDER</Text></Text>
          <PartnerButton secondary={online} disabled={updating} onPress={toggleAvailability}
            label={updating ? "Updating…" : online ? "● Online" : "Offline · Go online"} />
        </View>
      <ScrollView key={activeTab} automaticallyAdjustKeyboardInsets contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.stats}>
          {[["Active tasks", String(activeOrders.length)], ["Completed", String(completedCount)], ["Est. payout", money(completedCount * 4000)]].map(([label, value]) => <View key={label} style={styles.stat}><Text style={styles.statLabel}>{label}</Text><Text style={styles.statValue}>{value}</Text></View>)}
        </View>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <View style={styles.gpsPanel}>
          <Text style={styles.gpsText}>{gpsPaused ?? gpsStatus}</Text>
          {!gpsPaused && !!lastLocationAt && <Text style={styles.gpsTime}>Last location update: {lastLocationAt}</Text>}
        </View>
        {activeTab === "account" ? (
          <View style={styles.order}>
            <Text style={styles.heading}>Rider account</Text>
            <Text style={styles.address}>{riderName}</Text>
            <Text style={styles.address}>Availability · {online ? "Online" : "Offline"}</Text>
            <Text style={styles.address}>GPS · {gpsPaused ?? gpsStatus}</Text>
            <Text style={styles.address}>Estimated payout · {money(completedCount * 4000)}</Text>
            <Text style={styles.muted}>Estimate at ₹40 per delivered order; not a verified settlement.</Text>
            <Text style={styles.address}>Active deliveries · {activeOrders.length}</Text>
            <Text style={styles.address}>Completed deliveries · {orders.filter(order => order.status === "delivered").length}</Text>
            <PartnerButton secondary label="Sign out" onPress={signOut} />
          </View>
        ) : (
          <View style={styles.toolbar}>
            <Text style={styles.heading}>{activeTab === "orders" ? "Deliveries" : "Requests"}</Text>
            <PartnerButton secondary label="Refresh" onPress={() => {
              setError("");
              refreshWorkspace(token).catch(e => setError(e.message));
            }} />
          </View>
        )}
        {activeTab === "account" ? null : activeTab === "requests" ? (
          requests.length === 0 ? <Text style={styles.empty}>No custom requests right now.</Text> :
          requests.map(request => (
            <View key={request.id} style={styles.order}>
              <Text style={styles.requestBadge}>⚡ {request.status.toUpperCase()} · PIN {request.pincode}</Text>
              <Text style={styles.address}>{request.description}</Text>
              {request.imageDataUrl ? <Image source={{ uri: request.imageDataUrl }} style={styles.requestImage} resizeMode="contain" /> : null}
              {!!request.addressLine && <Text style={styles.muted}>📍 {request.addressLine}</Text>}
              {!!request.customerPhone && <Pressable accessibilityRole="button" onPress={() => Linking.openURL(`tel:${request.customerPhone}`)}><Text style={styles.link}>📞 {request.customerPhone}</Text></Pressable>}
              <Text style={styles.muted}>{new Date(request.createdAt).toLocaleString()}</Text>
              <View style={styles.requestActions}>
                {request.status === "dispatched" && <PartnerButton disabled={busy || !online} onPress={() => updateRequest(request, "accept")} label={online ? "Accept request" : "Go online to accept"} />}
                {request.status === "accepted" && <Pressable accessibilityRole="button" onPress={() => {
                  setChatMessages([]);
                  setChatDraft("");
                  setChatRequestId(current => current === request.id ? null : request.id);
                }} style={styles.secondary}><Text style={styles.secondaryText}>{chatRequestId === request.id ? "Close chat" : "Chat with customer"}</Text></Pressable>}
                {request.status === "accepted" && <PartnerButton disabled={busy} onPress={() => updateRequest(request, "complete")} label="Mark completed" />}
              </View>
              {chatRequestId === request.id && request.status === "accepted" && (
                <View style={styles.chatPanel}>
                  <Text style={styles.chatHeading}>Customer chat</Text>
                  <ScrollView style={styles.chatMessages} nestedScrollEnabled>
                    {chatMessages.length === 0 ? <Text style={styles.muted}>No messages yet. Send an update to the customer.</Text> : chatMessages.map(item => (
                      <View key={item.id} style={[styles.chatBubble, item.senderRole === "rider" ? styles.chatBubbleOwn : styles.chatBubbleOther]}>
                        <Text style={styles.chatSender}>{item.senderRole === "rider" ? "You" : item.senderRole === "admin" ? "OMINO support" : "Customer"}</Text>
                        <Text style={styles.chatMessage}>{item.message}</Text>
                        <Text style={styles.chatTime}>{new Date(item.createdAt).toLocaleTimeString()}</Text>
                      </View>
                    ))}
                  </ScrollView>
                  <View style={styles.chatComposer}>
                    <TextInput value={chatDraft} onChangeText={setChatDraft} placeholder="Message the customer…" placeholderTextColor={palette.muted} style={[styles.input, styles.chatInput]} multiline maxLength={1000} />
                    <PartnerButton disabled={chatSending || !chatDraft.trim()} onPress={sendChatMessage} label={chatSending ? "Sending…" : "Send"} />
                  </View>
                </View>
              )}
            </View>
          ))
        ) : activeOrders.length === 0 ? <Text style={styles.empty}>No active deliveries right now.</Text> :
          activeOrders.map(order => (
            <View key={order.id} style={styles.order}>
              <Text style={styles.orderTitle}>Order #{order.id.slice(0, 8)} · {order.customerName ?? "OMINO customer"}</Text>
              <Text style={styles.muted}>{order.status.replaceAll("_", " ").toUpperCase()} · {order.paymentMethod.toUpperCase()} · {order.paymentStatus ?? "payment status unavailable"}</Text>
              <Text style={styles.address}>{order.address.label ? `${order.address.label}: ` : ""}{[order.address.line1, order.address.line2, order.address.landmark, order.address.city, order.address.pincode].filter(Boolean).join(", ")}</Text>
              {(order.items ?? []).map(item => <Text key={item.productId} style={styles.muted}>{item.emoji ?? "•"} {item.name} ({item.unit ?? "unit"}) × {item.quantity}</Text>)}
              {!!order.customerPhone && <Pressable accessibilityRole="button" onPress={() => Linking.openURL(`tel:${order.customerPhone}`)}><Text style={styles.link}>📞 Call customer · {order.customerPhone}</Text></Pressable>}
              <Pressable accessibilityRole="button" onPress={() => {
                Linking.openURL(deliveryDirections(order.address, order.tracking?.customerCoords))
                  .catch(() => Alert.alert("Could not open Maps", "Open your maps app and enter the delivery address."));
              }}>
                <Text style={styles.link}>🗺️ Navigate to customer</Text>
              </Pressable>
              <Text style={styles.amount}>{money(order.bill.grandTotalPaise)}</Text>
              {(order.status === "placed" || (order.status === "packing" && order.merchantReady === false)) &&
                <Text style={styles.gpsText}>Waiting for merchant items</Text>}
              {order.status === "packing" && order.merchantReady !== false && <PartnerButton disabled={busy || !online} onPress={() => void confirmPickup(order)} label={online ? "Confirm order pickup" : "Go online to confirm pickup"} />}
              {order.status === "out_for_delivery" && <Text style={styles.gpsText}>Picked up · On the way to customer</Text>}
              {order.status === "out_for_delivery" && <PartnerButton disabled={busy} onPress={() => updateStatus(order, "delivered")} label={order.paymentMethod === "cod" ? `Collect ${money(order.bill.grandTotalPaise)} & deliver` : "Confirm delivery"} />}
            </View>
          ))
        }
      </ScrollView>
      <PartnerNav current={activeTab} onSelect={setActiveTab} items={[
        { id: "orders", label: `Deliveries (${activeOrders.length})` },
        { id: "requests", label: `Requests (${requests.filter(r => !["completed", "cancelled"].includes(r.status)).length})` },
        { id: "account", label: "Account" },
      ]} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.canvas },
  content: { flexGrow: 1, padding: 16, paddingBottom: 48, gap: 14 },
  brand: { backgroundColor: "#07391C", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, color: "#FFFFFF", fontSize: 15, fontWeight: "900", letterSpacing: 0.5, overflow: "hidden" },
  accent: { color: "#A5D96B" },
  heading: { color: palette.ink, fontSize: 19, fontWeight: "800" },
  input: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: palette.field, borderRadius: 12, padding: 13, color: palette.ink },
  header: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, padding: 12, backgroundColor: "#FFFFFF", borderBottomWidth: 1, borderBottomColor: palette.divider },
  stats: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, minWidth: 0, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: palette.divider, borderRadius: 14, padding: 10, gap: 5 },
  statLabel: { color: palette.muted, fontSize: 11, fontWeight: "700" },
  statValue: { color: palette.iris, fontSize: 19, fontWeight: "900" },
  toolbar: { flexWrap: "wrap", flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  gpsPanel: { backgroundColor: palette.lavender, borderColor: "#C9E2C4", borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  gpsText: { color: palette.iris, fontSize: 14, fontWeight: "800" },
  gpsTime: { color: palette.muted, fontSize: 11 },
  link: { padding: 13, minHeight: 48, backgroundColor: palette.lavender, borderRadius: 12, overflow: "hidden", textAlign: "center", color: palette.iris, fontWeight: "800", fontSize: 14 },
  muted: { color: palette.muted, fontSize: 14, marginTop: 4 },
  order: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: palette.divider, borderRadius: 16, padding: 16, gap: 8 },
  orderTitle: { color: palette.ink, fontSize: 17, fontWeight: "800" },
  address: { color: "#52525B", lineHeight: 20 },
  amount: { color: palette.iris, fontSize: 20, fontWeight: "900" },
  empty: { color: "#52525B", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: palette.divider, padding: 20, borderRadius: 16, textAlign: "center" },
  requestBadge: { color: palette.iris, fontWeight: "900", fontSize: 11 },
  requestImage: { width: "100%", height: 180, borderRadius: 12, backgroundColor: palette.canvas },
  requestActions: { gap: 8 },
  chatPanel: { backgroundColor: palette.canvas, borderRadius: 12, padding: 12, gap: 10, borderWidth: 1, borderColor: palette.divider },
  chatHeading: { color: palette.ink, fontWeight: "900", fontSize: 14 },
  chatMessages: { maxHeight: 240 },
  chatBubble: { borderRadius: 10, padding: 10, marginBottom: 8, maxWidth: "92%" },
  chatBubbleOwn: { backgroundColor: palette.lavender, alignSelf: "flex-end" },
  chatBubbleOther: { backgroundColor: "#FFFFFF", alignSelf: "flex-start", borderWidth: 1, borderColor: palette.divider },
  chatSender: { color: palette.iris, fontSize: 10, fontWeight: "900", marginBottom: 3 },
  chatMessage: { color: palette.ink, fontSize: 13, lineHeight: 18 },
  chatTime: { color: palette.muted, fontSize: 12, marginTop: 4, textAlign: "right" },
  chatComposer: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  chatInput: { flex: 1, minHeight: 48, maxHeight: 100, textAlignVertical: "top" },
  secondary: { minHeight: 48, borderWidth: 1, borderColor: palette.field, padding: 13, borderRadius: 12, alignItems: "center", backgroundColor: "#FFFFFF" },
  secondaryText: { color: palette.ink, fontWeight: "800" },
  error: { color: "#B42318", backgroundColor: "#FEECEB", padding: 12, borderRadius: 10 },
});
