import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { palette, PartnerButton, PartnerLogin, PartnerNav } from "@/components/PartnerUI";
import { type LatLng } from "@omino/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import * as Location from "expo-location";
import { Alert, TextInput, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { API_URL, mobileStorage } from "@/lib/api";
import { registerNativePush, unregisterNativePush } from "@/lib/native-push";

type RiderOrder = {
  riderStars?:number|null; riderReview?:string|null;
  id: string; status: string; merchantReady?: boolean; paymentMethod: string; paymentStatus?: string;
  etaMinutes?: number; bill: { grandTotalPaise: number };
  tracking?: { rider?:{rating:string}; riderCoords?:LatLng|null; customerCoords?: LatLng | null };
  address: { label?: string; line1: string; line2?: string; landmark?: string; city: string; pincode: string };
  customerPhone?: string; customerName?: string | null;
  items?: { productId: string; name: string; emoji?: string; unit?: string; quantity: number }[];
};

const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);

export default function RiderApp() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [riderName, setRiderName] = useState("");
  const [codes,setCodes]=useState<Record<string,string>>({});
  const [orders, setOrders] = useState<RiderOrder[]>([]);
  const [activeTab, setActiveTab] = useState<"orders" | "account">("orders");
  const [online, setOnline] = useState(false);
  const [updating, setUpdating] = useState(false);
  const availabilityVersion = useRef(0);
  const [busy, setBusy] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [error, setError] = useState("");
  const [gpsStatus, setGpsStatus] = useState("Waiting for an active delivery");
  const [lastLocationAt, setLastLocationAt] = useState<string | null>(null);
  const activeTokenRef = useRef<string | null>(null);
  const refreshesRef = useRef(new Map<string, Promise<void>>());

  const refreshWorkspace = useCallback((auth: string): Promise<void> => {
    const inFlight = refreshesRef.current.get(auth);
    if (inFlight) return inFlight;

    const refresh = (async () => {
      const version = availabilityVersion.current;
      const orderResponse = await fetch(`${API_URL}/rider/orders`, { headers: { Authorization: `Bearer ${auth}` } });
      const orderData = await orderResponse.json().catch(() => ({}));
      if (!orderResponse.ok) throw new Error(orderData.error ?? "Unable to load assigned orders");
      // Ignore responses from a session that has since signed out or changed.
      if (activeTokenRef.current !== auth) return;
      if (version === availabilityVersion.current && typeof orderData.isOnline === "boolean") {
        setOnline(orderData.isOnline);
      }
      setOrders(orderData.orders ?? []);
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
          body: JSON.stringify({ status,otp:codes[order.id], ...(status === "delivered" && order.paymentMethod === "cod" ? { cashCollected: true } : {}) }),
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
    setActiveTab("orders"); setOnline(false); setLastLocationAt(""); setToken(null); setOrders([]); setRiderName("");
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
          distanceInterval: 0,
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
            <Text style={styles.address}>Ratings &amp; reviews · {orders.find(o=>o.riderStars)?.tracking?.rider?.rating??"Not rated"}</Text>
            {orders.filter(o=>o.riderStars).map(o=><Text key={o.id} style={styles.address}>{o.riderStars}★ {o.riderReview}</Text>)}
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
            <Text style={styles.heading}>Deliveries</Text>
            <PartnerButton secondary label="Refresh" onPress={() => {
              setError("");
              refreshWorkspace(token).catch(e => setError(e.message));
            }} />
          </View>
        )}
        {activeTab === "account" ? null : activeOrders.length === 0 ? <Text style={styles.empty}>No active deliveries right now.</Text> :
          activeOrders.map(order => (
            <View key={order.id} style={styles.order}>
              <Text style={styles.orderTitle}>Order #{order.id.slice(0, 8)} · {order.customerName ?? "OMINO customer"}</Text>
              <Text style={styles.muted}>{order.status.replaceAll("_", " ").toUpperCase()} · {order.paymentMethod.toUpperCase()} · {order.paymentStatus ?? "payment status unavailable"}</Text>
              <Text style={styles.address}>{order.address.label ? `${order.address.label}: ` : ""}{[order.address.line1, order.address.line2, order.address.landmark, order.address.city, order.address.pincode].filter(Boolean).join(", ")}</Text>
              {(order.items ?? []).map(item => <Text key={item.productId} style={styles.muted}>{item.emoji ?? "•"} {item.name} ({item.unit ?? "unit"}) × {item.quantity}</Text>)}
              {!!order.customerPhone && <Pressable accessibilityRole="button" onPress={() => Linking.openURL(`tel:${order.customerPhone}`)}><Text style={styles.link}>📞 Call customer · {order.customerPhone}</Text></Pressable>}
              {order.status==="out_for_delivery"&&<>
                {order.tracking?.customerCoords && order.tracking.riderCoords?<RoadGuide start={order.tracking.riderCoords} end={order.tracking.customerCoords}/>:<Text style={styles.muted}>{order.tracking?.customerCoords?"Waiting for rider GPS":"Address only"}</Text>}
                <TextInput style={{padding:14,borderWidth:1,borderColor:"#bbd2c5",borderRadius:12}} placeholder="6-digit delivery OTP" keyboardType="number-pad" maxLength={6} value={codes[order.id]??""} onChangeText={v=>setCodes({...codes,[order.id]:v})}/>
              </>}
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














  secondary: { minHeight: 48, borderWidth: 1, borderColor: palette.field, padding: 13, borderRadius: 12, alignItems: "center", backgroundColor: "#FFFFFF" },
  secondaryText: { color: palette.ink, fontWeight: "800" },
  error: { color: "#B42318", backgroundColor: "#FEECEB", padding: 12, borderRadius: 10 },
});

function RoadGuide({start,end}:{start:LatLng;end:LatLng}){
  const [steps,setSteps]=useState("");
  return <View><PartnerButton label="Directions · Share GPS points with OSRM" onPress={async()=>{
    try{
      const res=await fetch(`https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=false&steps=true`);
      const route=(await res.json()).routes[0];
      setSteps(route.legs[0].steps.map((s:{maneuver:{type:string;modifier?:string};name:string;distance:number})=>[s.maneuver.type,s.maneuver.modifier,s.name,Math.round(s.distance)+" m"].filter(Boolean).join(" ")).join("\n"));
    }catch{setSteps("Route unavailable. Try again or use the address.")}
  }}/><Text style={styles.address}>{steps}</Text></View>
}
