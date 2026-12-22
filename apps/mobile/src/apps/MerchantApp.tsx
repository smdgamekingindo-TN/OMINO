import { useCallback, useEffect, useMemo, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { ActivityIndicator, Alert, Pressable, RefreshControl, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { API_URL } from "@/lib/api";
import { registerNativePush, unregisterNativePush } from "@/lib/native-push";

type Merchant = { id: string; name: string; email: string; phone: string; address: string };
type MerchantOrder = {
  id: string; status: "pending" | "completed"; createdAt: string; completedAt: string | null;
  paymentMethod: string; orderTotalPaise: number; merchantSubtotalPaise: number;
  customerName: string | null; customerPhone: string;
  address: { label: string; line1: string; line2: string; landmark: string; pincode: string; city: string } | null;
  items: Array<{ productId: string; name: string; unit: string; emoji: string; quantity: number; pricePaise: number }>;
};
type Tab = "orders" | "account";
type Filter = "pending" | "completed";
const TOKEN_KEY = "omino_merchant_session";
const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(paise / 100);
const shortId = (id: string) => id.slice(0, 8).toUpperCase();

async function request<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { ...(init.headers ?? {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data as T;
}

export default function MerchantApp() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [orders, setOrders] = useState<MerchantOrder[]>([]);
  const [tab, setTab] = useState<Tab>("orders");
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadOrders = useCallback(async (auth: string) => {
    const data = await request<{ merchant: Merchant; orders: MerchantOrder[] }>("/merchant/orders", auth);
    setMerchant(data.merchant);
    setOrders(data.orders ?? []);
    setLastUpdated(new Date());
    setError("");
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await SecureStore.getItemAsync(TOKEN_KEY);
        if (!saved) return;
        try {
          const data = await request<{ merchant: Merchant; orders: MerchantOrder[] }>("/merchant/orders", saved);
          if (active) { setToken(saved); setMerchant(data.merchant); setOrders(data.orders ?? []); setLastUpdated(new Date()); void registerNativePush("merchant", saved); }
        } catch (e) {
          if (e instanceof Error && /401|session expired|login required/i.test(e.message)) await SecureStore.deleteItemAsync(TOKEN_KEY);
          else if (active) setError(e instanceof Error ? e.message : "Unable to restore merchant session");
        }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Secure storage is unavailable"); }
      finally { if (active) setAuthReady(true); }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!token) return;
    const timer = setInterval(() => { void loadOrders(token).catch(e => setError(e instanceof Error ? e.message : "Refresh failed")); }, 10000);
    return () => clearInterval(timer);
  }, [token, loadOrders]);

  async function signIn() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const data = await request<{ token: string; merchant: Merchant }>("/merchant/auth/login", undefined, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });
      await SecureStore.setItemAsync(TOKEN_KEY, data.token);
      setToken(data.token); setMerchant(data.merchant); setPassword("");
      void registerNativePush("merchant", data.token);
      await loadOrders(data.token);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to sign in"); }
    finally { setBusy(false); }
  }

  async function refresh() {
    if (!token || refreshing) return;
    setRefreshing(true);
    try { await loadOrders(token); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to refresh orders"); }
    finally { setRefreshing(false); }
  }

  async function completeOrder(order: MerchantOrder) {
    if (!token || completingId || order.status !== "pending") return;
    Alert.alert("Mark order portion ready?", `Confirm that your items for order #${shortId(order.id)} are packed and ready for rider pickup.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Mark ready", onPress: () => { void (async () => {
        setCompletingId(order.id); setError("");
        try {
          const result = await request<{ readyForPickup?: boolean }> (`/merchant/orders/${order.id}/complete`, token, { method: "PATCH" });
          await loadOrders(token);
          Alert.alert("Updated", result.readyForPickup ? "All stores are ready. The order can be picked up by a rider." : "Your portion is ready. Waiting for other stores.");
        } catch (e) { setError(e instanceof Error ? e.message : "Could not update order"); }
        finally { setCompletingId(null); }
      })(); } },
    ]);
  }

  async function signOut() {
    const active = token;
    setBusy(true);
    try { if (active) { await unregisterNativePush("merchant", active); await request("/merchant/auth/logout", active, { method: "POST" }); } }
    catch { /* local session must still be cleared */ }
    finally {
      await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
      setToken(null); setMerchant(null); setOrders([]); setTab("orders"); setFilter("pending"); setExpandedId(null); setBusy(false);
    }
  }

  const pending = useMemo(() => orders.filter(o => o.status === "pending"), [orders]);
  const completed = useMemo(() => orders.filter(o => o.status === "completed"), [orders]);
  const visible = filter === "pending" ? pending : completed;

  if (!authReady) return <SafeAreaView style={styles.center}><ActivityIndicator size="large" color="#6554D9" /><Text style={styles.muted}>Preparing your merchant account…</Text></SafeAreaView>;

  if (!token) return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.loginWrap} keyboardShouldPersistTaps="handled">
        <View style={styles.logo}><Text style={styles.logoMark}>O</Text></View>
        <Text style={styles.eyebrow}>OMINO PARTNER</Text>
        <Text style={styles.loginTitle}>Merchant sign in</Text>
        <Text style={styles.muted}>Manage your store orders and get every order ready on time.</Text>
        <View style={styles.panel}>
          <Text style={styles.label}>EMAIL ADDRESS</Text>
          <TextInput value={email} onChangeText={setEmail} placeholder="store@example.com" placeholderTextColor="#A1A1AA" autoCapitalize="none" keyboardType="email-address" autoComplete="email" style={styles.input} />
          <Text style={styles.label}>PASSWORD</Text>
          <View style={styles.passwordRow}>
            <TextInput value={password} onChangeText={setPassword} placeholder="Enter your password" placeholderTextColor="#A1A1AA" secureTextEntry={!showPassword} autoComplete="current-password" style={[styles.input, { flex: 1 }]} />
            <Pressable onPress={() => setShowPassword(v => !v)} style={styles.showBtn}><Text style={styles.showText}>{showPassword ? "HIDE" : "SHOW"}</Text></Pressable>
          </View>
          <Pressable disabled={busy || !email.trim() || !password} onPress={signIn} style={[styles.primary, (busy || !email.trim() || !password) && styles.disabled]}>
            {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Sign in to store</Text>}
          </Pressable>
        </View>
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Text style={styles.footer}>Secure merchant access · ArcOrganization</Text>
      </ScrollView>
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <View><Text style={styles.eyebrow}>OMINO MERCHANT</Text><Text style={styles.headerTitle}>{tab === "orders" ? "Your orders" : "Account"}</Text></View>
        <View style={styles.avatar}><Text style={styles.avatarText}>{(merchant?.name ?? "M").slice(0, 1).toUpperCase()}</Text></View>
      </View>
      {tab === "orders" ? <>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCard}><Text style={styles.summaryNumber}>{pending.length}</Text><Text style={styles.summaryLabel}>PENDING</Text></View>
          <View style={styles.summaryCard}><Text style={styles.summaryNumber}>{completed.length}</Text><Text style={styles.summaryLabel}>COMPLETED</Text></View>
          <View style={styles.summaryCard}><Text style={styles.summaryNumber}>{orders.length}</Text><Text style={styles.summaryLabel}>TOTAL</Text></View>
        </View>
        <View style={styles.filterRow}>
          {(["pending", "completed"] as const).map(value => <Pressable key={value} onPress={() => { setFilter(value); setExpandedId(null); }} style={[styles.filter, filter === value && styles.filterActive]}><Text style={[styles.filterText, filter === value && styles.filterTextActive]}>{value === "pending" ? "Pending" : "Completed"} ({value === "pending" ? pending.length : completed.length})</Text></Pressable>)}
        </View>
        <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#6554D9" />}>
          {visible.length === 0 ? <View style={styles.empty}><Text style={styles.emptyIcon}>{filter === "pending" ? "✓" : "📦"}</Text><Text style={styles.emptyTitle}>{filter === "pending" ? "All caught up!" : "No completed orders yet"}</Text><Text style={styles.muted}>{filter === "pending" ? "New orders will appear here automatically." : "Completed orders will show here."}</Text></View> :
            visible.map(order => {
              const expanded = expandedId === order.id;
              return <View key={order.id} style={styles.orderCard}>
                <Pressable onPress={() => setExpandedId(expanded ? null : order.id)} style={styles.orderTop}>
                  <View style={{ flex: 1 }}><Text style={styles.orderId}>ORDER #{shortId(order.id)}</Text><Text style={styles.customer}>{order.customerName || "OMINO customer"}</Text><Text style={styles.mutedSmall}>{new Date(order.createdAt).toLocaleString()}</Text></View>
                  <View style={styles.orderRight}><Text style={[styles.status, filter === "pending" ? styles.statusPending : styles.statusDone]}>{filter.toUpperCase()}</Text><Text style={styles.orderAmount}>{money(order.merchantSubtotalPaise)}</Text><Text style={styles.mutedSmall}>{expanded ? "Less ▲" : "Details ▼"}</Text></View>
                </Pressable>
                {expanded && <View style={styles.details}>
                  <Text style={styles.sectionLabel}>ITEMS TO PREPARE</Text>
                  {order.items.map(item => <View key={item.productId} style={styles.itemRow}><Text style={styles.itemEmoji}>{item.emoji || "•"}</Text><View style={{ flex: 1 }}><Text style={styles.itemName}>{item.name}</Text><Text style={styles.mutedSmall}>{item.unit} · Qty {item.quantity}</Text></View><Text style={styles.itemPrice}>{money(item.pricePaise * item.quantity)}</Text></View>)}
                  <View style={styles.line} />
                  <Text style={styles.sectionLabel}>CUSTOMER DETAILS</Text>
                  <Text style={styles.detailText}>{order.customerName || "Customer"}</Text>
                  <Text style={styles.detailText}>{order.customerPhone || "Phone unavailable"}</Text>
                  {order.address && <Text style={styles.detailText}>{[order.address.label, order.address.line1, order.address.line2, order.address.landmark, order.address.city, order.address.pincode].filter(Boolean).join(", ")}</Text>}
                  <Text style={styles.detailText}>Payment: {order.paymentMethod.toUpperCase()}</Text>
                  {filter === "pending" && <Pressable disabled={completingId === order.id} onPress={() => completeOrder(order)} style={[styles.primary, completingId === order.id && styles.disabled]}>{completingId === order.id ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>✓ Mark my items ready</Text>}</Pressable>}
                  {filter === "completed" && <Text style={styles.completedNote}>✓ Your portion was marked ready{order.completedAt ? ` on ${new Date(order.completedAt).toLocaleString()}` : ""}.</Text>}
                </View>}
              </View>;
            })}
          {!!error && <Text style={styles.error}>{error}</Text>}
          <Text style={styles.updated}>Last updated: {lastUpdated ? lastUpdated.toLocaleTimeString() : "—"} · Pull down to refresh</Text>
        </ScrollView>
      </> : <ScrollView contentContainerStyle={styles.accountContent}>
        <View style={styles.profileCard}><View style={styles.profileAvatar}><Text style={styles.profileAvatarText}>{(merchant?.name ?? "M").slice(0, 1).toUpperCase()}</Text></View><Text style={styles.profileName}>{merchant?.name ?? "Merchant"}</Text><Text style={styles.muted}>{merchant?.email}</Text></View>
        <View style={styles.panel}><Text style={styles.sectionLabel}>STORE INFORMATION</Text><Text style={styles.detailText}>Phone: {merchant?.phone || "Not provided"}</Text><Text style={styles.detailText}>Address: {merchant?.address || "Not provided"}</Text></View>
        <View style={styles.panel}><Text style={styles.sectionLabel}>APP</Text><Text style={styles.detailText}>OMINO Merchant · Native Android app</Text><Text style={styles.mutedSmall}>Orders refresh automatically every 10 seconds.</Text></View>
        <Pressable disabled={busy} onPress={signOut} style={styles.logout}><Text style={styles.logoutText}>{busy ? "Signing out…" : "Sign out"}</Text></Pressable>
        {!!error && <Text style={styles.error}>{error}</Text>}
      </ScrollView>}
      <View style={styles.bottomNav}>
        <Pressable onPress={() => setTab("orders")} style={styles.navItem}><Text style={[styles.navIcon, tab === "orders" && styles.navSelected]}>▣</Text><Text style={[styles.navText, tab === "orders" && styles.navSelected]}>Orders</Text></Pressable>
        <Pressable onPress={() => setTab("account")} style={styles.navItem}><Text style={[styles.navIcon, tab === "account" && styles.navSelected]}>●</Text><Text style={[styles.navText, tab === "account" && styles.navSelected]}>Account</Text></Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F7F6FC" },
  center: { flex: 1, backgroundColor: "#F7F6FC", alignItems: "center", justifyContent: "center", gap: 12 },
  loginWrap: { flexGrow: 1, justifyContent: "center", padding: 22, gap: 12 },
  logo: { width: 52, height: 52, borderRadius: 16, backgroundColor: "#6554D9", alignItems: "center", justifyContent: "center", marginBottom: 8 },
  logoMark: { color: "#FFFFFF", fontSize: 30, fontWeight: "900" },
  eyebrow: { color: "#6554D9", fontSize: 11, fontWeight: "900", letterSpacing: 1.5 },
  loginTitle: { color: "#14181F", fontSize: 26, fontWeight: "900" },
  muted: { color: "#706D83", fontSize: 13, lineHeight: 19 },
  panel: { backgroundColor: "#FFFFFF", borderRadius: 18, padding: 18, gap: 12, marginTop: 8, borderWidth: 1, borderColor: "#E8E5F2" },
  label: { color: "#706D83", fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  input: { backgroundColor: "#FFFFFF", borderColor: "#D4D4D8", borderWidth: 1, borderRadius: 12, padding: 14, color: "#14181F", fontSize: 15 },
  passwordRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  showBtn: { padding: 12 },
  showText: { color: "#6554D9", fontWeight: "900", fontSize: 11 },
  primary: { backgroundColor: "#6554D9", borderRadius: 12, padding: 15, alignItems: "center", justifyContent: "center", marginTop: 6, minHeight: 48 },
  primaryText: { color: "#FFFFFF", fontWeight: "900", fontSize: 14 },
  disabled: { opacity: 0.45 },
  footer: { color: "#706D83", textAlign: "center", fontSize: 11, marginTop: 22 },
  error: { color: "#B42318", backgroundColor: "#FEECEB", padding: 12, borderRadius: 10, overflow: "hidden", margin: 16 },
  header: { backgroundColor: "#FFFFFF", borderBottomWidth: 1, borderBottomColor: "#E8E5F2", paddingHorizontal: 18, paddingVertical: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  headerTitle: { color: "#14181F", fontSize: 24, fontWeight: "900", marginTop: 4 },
  avatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: "#EFEDFF", alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#6554D9", fontSize: 17, fontWeight: "900" },
  summaryRow: { flexDirection: "row", gap: 9, paddingHorizontal: 16, paddingVertical: 12 },
  summaryCard: { flex: 1, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E8E5F2", borderRadius: 14, padding: 13 },
  summaryNumber: { color: "#14181F", fontSize: 22, fontWeight: "900" },
  summaryLabel: { color: "#706D83", fontSize: 9, fontWeight: "900", letterSpacing: 1, marginTop: 3 },
  filterRow: { flexDirection: "row", marginHorizontal: 16, marginVertical: 6, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E8E5F2", padding: 4, borderRadius: 13 },
  filter: { flex: 1, padding: 11, alignItems: "center", borderRadius: 10 },
  filterActive: { backgroundColor: "#EFEDFF" },
  filterText: { color: "#706D83", fontWeight: "800", fontSize: 12 },
  filterTextActive: { color: "#6554D9" },
  list: { padding: 16, paddingTop: 6, paddingBottom: 28, gap: 12 },
  empty: { alignItems: "center", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E8E5F2", padding: 28, borderRadius: 16, gap: 8, marginTop: 12 },
  emptyIcon: { color: "#6554D9", fontSize: 30 },
  emptyTitle: { color: "#14181F", fontSize: 18, fontWeight: "900" },
  orderCard: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E8E5F2", borderRadius: 16, overflow: "hidden" },
  orderTop: { padding: 16, flexDirection: "row", alignItems: "center", gap: 10 },
  orderId: { color: "#6554D9", fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  customer: { color: "#14181F", fontSize: 16, fontWeight: "800", marginTop: 5 },
  mutedSmall: { color: "#706D83", fontSize: 11, marginTop: 4 },
  orderRight: { alignItems: "flex-end", gap: 4 },
  status: { fontSize: 9, fontWeight: "900", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 7, overflow: "hidden" },
  statusPending: { color: "#92400E", backgroundColor: "#FEF3C7" },
  statusDone: { color: "#5141C5", backgroundColor: "#EFEDFF" },
  orderAmount: { color: "#14181F", fontSize: 16, fontWeight: "900" },
  details: { borderTopWidth: 1, borderTopColor: "#F4F4F5", padding: 16, gap: 10 },
  sectionLabel: { color: "#6554D9", fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7 },
  itemEmoji: { fontSize: 20, width: 28 },
  itemName: { color: "#14181F", fontWeight: "800", fontSize: 13 },
  itemPrice: { color: "#14181F", fontWeight: "800" },
  line: { height: 1, backgroundColor: "#F4F4F5", marginVertical: 4 },
  detailText: { color: "#52525B", fontSize: 13, lineHeight: 20 },
  completedNote: { color: "#6554D9", fontSize: 12, fontWeight: "700", marginTop: 8 },
  updated: { color: "#706D83", textAlign: "center", fontSize: 10, marginTop: 8 },
  accountContent: { padding: 18, gap: 14 },
  profileCard: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E8E5F2", borderRadius: 18, padding: 24, alignItems: "center", gap: 8 },
  profileAvatar: { width: 62, height: 62, borderRadius: 20, backgroundColor: "#EFEDFF", alignItems: "center", justifyContent: "center" },
  profileAvatarText: { color: "#6554D9", fontSize: 25, fontWeight: "900" },
  profileName: { color: "#14181F", fontSize: 20, fontWeight: "900" },
  logout: { borderColor: "#FECACA", backgroundColor: "#FEF2F2", borderWidth: 1, borderRadius: 12, padding: 14, alignItems: "center", marginTop: 8 },
  logoutText: { color: "#DC2626", fontWeight: "900" },
  bottomNav: { flexDirection: "row", borderTopWidth: 1, borderTopColor: "#E4E4E7", paddingTop: 8, paddingBottom: 8, backgroundColor: "#FFFFFF" },
  navItem: { flex: 1, alignItems: "center", gap: 3, padding: 5 },
  navIcon: { color: "#706D83", fontSize: 17 },
  navText: { color: "#706D83", fontSize: 10, fontWeight: "800" },
  navSelected: { color: "#6554D9" },
});
