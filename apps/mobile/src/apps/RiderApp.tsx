import { useCallback, useEffect, useRef, useState } from "react";
import * as Location from "expo-location";
import { ActivityIndicator, Alert, Image, Linking, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { API_URL, mobileStorage } from "@/lib/api";
import { registerNativePush, unregisterNativePush } from "@/lib/native-push";

type RiderOrder = {
  id: string; status: string; paymentMethod: string; paymentStatus?: string;
  etaMinutes?: number; bill: { grandTotalPaise: number };
  address: { label?: string; line1: string; city: string; pincode: string };
  customerPhone?: string; customerName?: string | null;
  items?: Array<{ productId: string; name: string; emoji?: string; unit?: string; quantity: number }>;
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
  const [showPassword, setShowPassword] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [riderName, setRiderName] = useState("");
  const [orders, setOrders] = useState<RiderOrder[]>([]);
  const [requests, setRequests] = useState<RiderRequest[]>([]);
  const [activeTab, setActiveTab] = useState<"orders" | "requests">("orders");
  const [online, setOnline] = useState(true);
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

  const chatRequestIsActive = requests.some(item => item.id === chatRequestId && item.status === "accepted");
  useEffect(() => {
    if (!token || !chatRequestId) {
      setChatMessages([]);
      setChatDraft("");
      return;
    }
    if (!chatRequestIsActive) {
      setChatRequestId(null);
      setChatMessages([]);
      return;
    }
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
      setToken(data.token); setRiderName(data.rider?.name ?? "Rider");
      void registerNativePush("rider", data.token);
    } catch (e) { setError(e instanceof Error ? e.message : "Sign in failed"); }
    finally { setBusy(false); }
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

  async function signOut() {
    activeTokenRef.current = null;
    if (token) { await unregisterNativePush("rider", token); await fetch(`${API_URL}/rider/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined); }
    await mobileStorage.setToken(null);
    await mobileStorage.setRiderName(null);
    setToken(null); setOrders([]); setRequests([]); setRiderName("");
    setChatRequestId(null); setChatMessages([]); setChatDraft("");
  }

  const activeOrders = orders.filter(order => order.status !== "delivered" && order.status !== "cancelled");
  const activeDeliveryIds = activeOrders
    .filter(order => order.status === "out_for_delivery")
    .map(order => order.id)
    .join(",");

  useEffect(() => {
    if (!token) {
      setGpsStatus("Sign in to enable delivery location sharing");
      return;
    }
    if (!online) {
      setGpsStatus("Location sharing paused while offline");
      return;
    }
    if (!activeDeliveryIds) {
      setGpsStatus("Waiting for an active delivery");
      return;
    }
    if (Platform.OS === "web") {
      setGpsStatus("Live GPS tracking is available in the Android and iOS app");
      return;
    }

    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;

    async function startLocationSharing() {
      setGpsStatus("Requesting location permission…");
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setGpsStatus("Location permission denied — enable it in device settings");
        return;
      }
      if (cancelled) return;

      subscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 10000,
          distanceInterval: 25,
        },
        async position => {
          if (cancelled) return;
          setLastLocationAt(new Date(position.timestamp).toLocaleTimeString());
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
            if (!cancelled) setGpsStatus("Sharing live location with the customer");
          } catch (e) {
            if (!cancelled) {
              setGpsStatus(e instanceof Error ? e.message : "Location update failed");
            }
          }
        },
      );
      if (cancelled) subscription.remove();
      else setGpsStatus("GPS active — waiting for first location fix");
    }

    void startLocationSharing().catch(e => {
      if (!cancelled) setGpsStatus(e instanceof Error ? e.message : "Unable to start GPS tracking");
    });

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [token, online, activeDeliveryIds]);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>OMINO <Text style={styles.accent}>RIDER</Text></Text>
        <Text style={styles.sub}>ArcOrganization · Delivery partner</Text>
        {!authReady ? (<View style={styles.panel}><ActivityIndicator color="#6554D9" /><Text style={styles.muted}>Restoring secure session…</Text></View>) : !token ? (
          <View style={styles.panel}>
            <Text style={styles.heading}>Rider sign in</Text>
            <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="Rider email address" placeholderTextColor="#A1A1AA" style={styles.input} />
            <View style={styles.passwordRow}><TextInput value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoCapitalize="none" autoCorrect={false} placeholder="Password" placeholderTextColor="#A1A1AA" style={[styles.input, styles.passwordInput]} /><Pressable accessibilityRole="button" onPress={() => setShowPassword(v => !v)} style={styles.visibilityButton}><Text style={styles.visibilityText}>{showPassword ? "Hide" : "Show"}</Text></Pressable></View>
            <Pressable disabled={busy || !email.trim() || !password} onPress={signIn} style={styles.primary}>{busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Sign in</Text>}</Pressable>
          </View>
        ) : (
          <>
            <View style={styles.toolbar}>
              <View><Text style={styles.heading}>Hello, {riderName}</Text><Text style={styles.muted}>Your delivery workspace</Text></View>
              <View style={styles.toolbarActions}>
                <Pressable onPress={() => setOnline(v => !v)}><Text style={[styles.link, { color: online ? "#6554D9" : "#706D83" }]}>{online ? "● Online" : "○ Offline"}</Text></Pressable>
                <Pressable onPress={() => refreshWorkspace(token).catch(e => setError(e.message))}><Text style={styles.link}>Refresh</Text></Pressable>
              </View>
            </View>
            <View style={styles.gpsPanel}>
              <Text style={styles.gpsText}>📍 {gpsStatus}</Text>
              {!!lastLocationAt && <Text style={styles.gpsTime}>Last location update: {lastLocationAt}</Text>}
            </View>
            <View style={styles.tabs}>
              <Pressable onPress={() => setActiveTab("orders")} style={[styles.tab, activeTab === "orders" && styles.tabActive]}><Text style={[styles.tabText, activeTab === "orders" && styles.tabTextActive]}>📦 Deliveries ({activeOrders.length})</Text></Pressable>
              <Pressable onPress={() => setActiveTab("requests")} style={[styles.tab, activeTab === "requests" && styles.tabActive]}><Text style={[styles.tabText, activeTab === "requests" && styles.tabTextActive]}>⚡ Requests ({requests.filter(r => r.status !== "completed").length})</Text></Pressable>
            </View>
            {activeTab === "requests" ? (
              requests.length === 0 ? <Text style={styles.empty}>No custom requests right now.</Text> :
              requests.map(request => (
                <View key={request.id} style={styles.order}>
                  <Text style={styles.requestBadge}>⚡ {request.status.toUpperCase()} · PIN {request.pincode}</Text>
                  <Text style={styles.address}>{request.description}</Text>
                  {request.imageDataUrl ? <Image source={{ uri: request.imageDataUrl }} style={styles.requestImage} resizeMode="contain" /> : null}
                  {!!request.addressLine && <Text style={styles.muted}>📍 {request.addressLine}</Text>}
                  {!!request.customerPhone && <Pressable onPress={() => Linking.openURL(`tel:${request.customerPhone}`)}><Text style={styles.link}>📞 {request.customerPhone}</Text></Pressable>}
                  <Text style={styles.muted}>{new Date(request.createdAt).toLocaleString()}</Text>
                  <View style={styles.requestActions}>
                    {request.status === "dispatched" && <Pressable disabled={busy} onPress={() => updateRequest(request, "accept")} style={styles.requestAccept}><Text style={styles.primaryText}>Accept request</Text></Pressable>}
                    {request.status === "accepted" && <Pressable onPress={() => setChatRequestId(current => current === request.id ? null : request.id)} style={styles.secondary}><Text style={styles.secondaryText}>{chatRequestId === request.id ? "Close chat" : "Chat with customer"}</Text></Pressable>}
                    {request.status !== "completed" && <Pressable disabled={busy} onPress={() => updateRequest(request, "complete")} style={styles.primary}><Text style={styles.primaryText}>Mark completed</Text></Pressable>}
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
                        <TextInput value={chatDraft} onChangeText={setChatDraft} placeholder="Message the customer…" placeholderTextColor="#A1A1AA" style={[styles.input, styles.chatInput]} multiline maxLength={1000} />
                        <Pressable disabled={chatSending || !chatDraft.trim()} onPress={sendChatMessage} style={[styles.chatSend, (chatSending || !chatDraft.trim()) && { opacity: 0.5 }]}>
                          <Text style={styles.primaryText}>{chatSending ? "…" : "Send"}</Text>
                        </Pressable>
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
                  <Text style={styles.address}>{order.address.label ? `${order.address.label}: ` : ""}{order.address.line1}, {order.address.city} - {order.address.pincode}</Text>
                  {(order.items ?? []).map(item => <Text key={item.productId} style={styles.muted}>{item.emoji ?? "•"} {item.name} ({item.unit ?? "unit"}) × {item.quantity}</Text>)}
                  {!!order.customerPhone && <Pressable onPress={() => Linking.openURL(`tel:${order.customerPhone}`)}><Text style={styles.link}>📞 Call customer · {order.customerPhone}</Text></Pressable>}
                  <Pressable onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${order.address.line1}, ${order.address.city}, ${order.address.pincode}`)}`)}><Text style={styles.link}>🗺️ Navigate to customer</Text></Pressable>
                  <Text style={styles.amount}>{money(order.bill.grandTotalPaise)}</Text>
                  {order.status === "packing" && <Pressable disabled={busy} onPress={() => updateStatus(order, "out_for_delivery")} style={styles.primary}><Text style={styles.primaryText}>📦 Pick up crate / Start delivery</Text></Pressable>}
                  {order.status === "out_for_delivery" && <Pressable disabled={busy} onPress={() => updateStatus(order, "delivered")} style={styles.primary}><Text style={styles.primaryText}>{order.paymentMethod === "cod" ? `Collect ${money(order.bill.grandTotalPaise)} & deliver` : "Confirm delivery"}</Text></Pressable>}
                </View>
              ))
            }
            <Pressable onPress={signOut} style={styles.secondary}><Text style={styles.secondaryText}>Sign out</Text></Pressable>
          </>
        )}
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Text style={styles.footer}>OMINO · ArcOrganization</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F7F6FC" },
  content: { flexGrow: 1, padding: 16, paddingBottom: 48, gap: 14 },
  brand: { alignSelf: "flex-start", backgroundColor: "#17152B", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6, color: "#FFFFFF", fontSize: 15, fontWeight: "900", letterSpacing: 0.5, overflow: "hidden" },
  accent: { color: "#B7ADFF" },
  sub: { color: "#706D83", fontSize: 12, marginTop: -8 },
  panel: { backgroundColor: "#FFFFFF", borderRadius: 16, borderWidth: 1, borderColor: "#E8E5F2", padding: 18, gap: 14, marginTop: 12 },
  heading: { color: "#14181F", fontSize: 19, fontWeight: "800" },
  input: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 12, padding: 13, color: "#14181F" },
  passwordRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  passwordInput: { flex: 1 },
  visibilityButton: { borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12 },
  visibilityText: { color: "#6554D9", fontWeight: "900" },
  primary: { backgroundColor: "#6554D9", borderRadius: 12, padding: 14, alignItems: "center", marginTop: 4 },
  primaryText: { color: "#FFFFFF", fontWeight: "900" },
  toolbar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  toolbarActions: { flexDirection: "row", gap: 12 },
  gpsPanel: { backgroundColor: "#EFEDFF", borderColor: "#D7D1FF", borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  gpsText: { color: "#5141C5", fontSize: 12, fontWeight: "800" },
  gpsTime: { color: "#706D83", fontSize: 11 },
  link: { color: "#6554D9", fontWeight: "800", fontSize: 12 },
  muted: { color: "#706D83", fontSize: 12, marginTop: 4 },
  order: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E8E5F2", borderRadius: 16, padding: 16, gap: 8 },
  orderTitle: { color: "#14181F", fontSize: 17, fontWeight: "800" },
  address: { color: "#52525B", lineHeight: 20 },
  amount: { color: "#6554D9", fontSize: 20, fontWeight: "900" },
  empty: { color: "#52525B", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E8E5F2", padding: 20, borderRadius: 16, textAlign: "center" },
  tabs: { flexDirection: "row", gap: 8 },
  tab: { flex: 1, padding: 11, borderRadius: 12, borderWidth: 1, borderColor: "#D4D4D8", alignItems: "center", backgroundColor: "#FFFFFF" },
  tabActive: { backgroundColor: "#EFEDFF", borderColor: "#6554D9" },
  tabText: { color: "#706D83", fontSize: 12, fontWeight: "800" },
  tabTextActive: { color: "#6554D9" },
  requestBadge: { color: "#6554D9", fontWeight: "900", fontSize: 11 },
  requestImage: { width: "100%", height: 180, borderRadius: 12, backgroundColor: "#F7F6FC" },
  requestActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  requestAccept: { backgroundColor: "#6554D9", borderRadius: 12, padding: 14, alignItems: "center" },
  chatPanel: { backgroundColor: "#F7F6FC", borderRadius: 12, padding: 12, gap: 10, borderWidth: 1, borderColor: "#E8E5F2" },
  chatHeading: { color: "#14181F", fontWeight: "900", fontSize: 14 },
  chatMessages: { maxHeight: 240 },
  chatBubble: { borderRadius: 10, padding: 10, marginBottom: 8, maxWidth: "92%" },
  chatBubbleOwn: { backgroundColor: "#EFEDFF", alignSelf: "flex-end" },
  chatBubbleOther: { backgroundColor: "#FFFFFF", alignSelf: "flex-start", borderWidth: 1, borderColor: "#E8E5F2" },
  chatSender: { color: "#6554D9", fontSize: 10, fontWeight: "900", marginBottom: 3 },
  chatMessage: { color: "#14181F", fontSize: 13, lineHeight: 18 },
  chatTime: { color: "#706D83", fontSize: 9, marginTop: 4, textAlign: "right" },
  chatComposer: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  chatInput: { flex: 1, minHeight: 42, maxHeight: 100, textAlignVertical: "top" },
  chatSend: { backgroundColor: "#6554D9", borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12, alignItems: "center" },
  secondary: { borderWidth: 1, borderColor: "#D4D4D8", padding: 13, borderRadius: 12, alignItems: "center", backgroundColor: "#FFFFFF" },
  secondaryText: { color: "#14181F", fontWeight: "800" },
  error: { color: "#B42318", backgroundColor: "#FEECEB", padding: 12, borderRadius: 10 },
  footer: { color: "#706D83", textAlign: "center", marginTop: 22, fontSize: 11 },
});
