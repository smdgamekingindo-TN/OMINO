import { Artwork, Icon } from "@/components/Artwork";
import { enterPanel, popIn } from "@/components/Motion";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import MapView, { Marker, Polyline } from "react-native-maps";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { deliveryDirections, validPoint, formatInr, type OrderStatus } from "@omino/shared";
import { useOmino } from "@/context/OminoContext";
import { api } from "@/lib/api";

const STEPS: { id: OrderStatus; label: string }[] = [
  { id: "placed", label: "Placed" },
  { id: "packing", label: "Packing" },
  { id: "out_for_delivery", label: "On the way" },
  { id: "delivered", label: "Delivered" },
];

function DeliveryProgress({ progress, status }: { progress: number; status: OrderStatus }) {
  const value = useSharedValue(progress);
  useEffect(() => {
    value.set(withTiming(progress, { duration: 650, reduceMotion: ReduceMotion.System }));
  }, [progress, value]);
  const fill = useAnimatedStyle(() => ({ width: `${value.get()}%` as const }));
  const pin = useAnimatedStyle(() => ({
    left: `${Math.min(92, Math.max(4, value.get()))}%` as const,
  }));
  return (
    <View style={styles.routeTrack}>
      <Animated.View style={[styles.routeFill, fill]} />
      <Animated.View style={[styles.riderPin, pin]}>
        <Icon name={status === "out_for_delivery" ? "Bike" : "Package"} size={16} />
      </Animated.View>
    </View>
  );
}

export default function OrdersScreen() {
  const {
    user,
    orders,
    logout,
    updateProfile,
    cancelOrder,
    reorder,
    refreshOrders,
    register,
    verifyEmailOtp,
    login,
    forgotPassword,
    requestLegacyEmailMigration,
    verifyLegacyEmailMigration,
  } = useOmino();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showMigrationPassword, setShowMigrationPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [otp, setOtp] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register" | "verify" | "forgot">("login");
  const [migrationEmail, setMigrationEmail] = useState("");
  const [migrationPassword, setMigrationPassword] = useState("");
  const [migrationCode, setMigrationCode] = useState("");
  const [migrationSent, setMigrationSent] = useState(false);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationDevOtp, setMigrationDevOtp] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState(user?.name ?? "");
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [submittedReviews, setSubmittedReviews] = useState<Record<string, boolean>>({});
  const [reviewBusy, setReviewBusy] = useState<Record<string, boolean>>({});
  const [reviewErrors, setReviewErrors] = useState<Record<string, string>>({});
  const [orderActionBusy, setOrderActionBusy] = useState<Record<string, "cancel" | "reorder" | undefined>>({});
  const [orderActionErrors, setOrderActionErrors] = useState<Record<string, string>>({});
  const [profileBusy, setProfileBusy] = useState(false);
  const [accountActionError, setAccountActionError] = useState<string | null>(null);
  const [ordersRefreshError, setOrdersRefreshError] = useState<string | null>(null);
  const hasTrackableOrders = orders.some((order) => order.status !== "delivered" && order.status !== "cancelled");

  useEffect(() => {
    setNameInput(user?.name ?? "");
  }, [user?.name]);

  useEffect(() => {
    if (!user) {
      setOrdersRefreshError(null);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        await refreshOrders();
        if (active) setOrdersRefreshError(null);
      } catch (error) {
        if (active) setOrdersRefreshError(error instanceof Error ? error.message : "Could not refresh orders. Check your connection.");
      }
    };
    void refresh();
    if (!hasTrackableOrders) return () => { active = false; };
    const timer = setInterval(() => { void refresh(); }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user, refreshOrders, hasTrackableOrders]);

  async function handleSaveProfile() {
    const name = nameInput.trim();
    if (!name || profileBusy) return;
    setProfileBusy(true);
    setAccountActionError(null);
    try {
      await updateProfile(name);
    } catch (error) {
      setAccountActionError(error instanceof Error ? error.message : "Could not save your profile. Try again.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleCancelOrder(orderId: string) {
    if (orderActionBusy[orderId]) return;
    setOrderActionErrors((prev) => ({ ...prev, [orderId]: "" }));
    setOrderActionBusy((prev) => ({ ...prev, [orderId]: "cancel" }));
    try {
      await cancelOrder(orderId);
    } catch (error) {
      setOrderActionErrors((prev) => ({
        ...prev,
        [orderId]: error instanceof Error ? error.message : "Could not cancel this order. Try again.",
      }));
    } finally {
      setOrderActionBusy((prev) => ({ ...prev, [orderId]: undefined }));
    }
  }

  async function handleReorder(order: (typeof orders)[number]) {
    if (orderActionBusy[order.id]) return;
    setOrderActionErrors((prev) => ({ ...prev, [order.id]: "" }));
    setOrderActionBusy((prev) => ({ ...prev, [order.id]: "reorder" }));
    try {
      await reorder(order);
      router.push("/cart");
    } catch (error) {
      setOrderActionErrors((prev) => ({
        ...prev,
        [order.id]: error instanceof Error ? error.message : "Could not reorder these items. Try again.",
      }));
    } finally {
      setOrderActionBusy((prev) => ({ ...prev, [order.id]: undefined }));
    }
  }

  const [authBusy, setAuthBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const blocked = authBusy || (authMode === "verify" && otp.length !== 6);
  function switchMode(mode: typeof authMode) {
    setPassword("");
    setShowPassword(false);
    setOtp("");
    setErr(null);
    setResetSent(false);
    setAuthMode(mode);
  }

  async function handleAuth() {
    if (blocked) return;
    setResetSent(false);
    setAuthBusy(true);
    setErr(null);
    try {
      if (authMode === "register") {
        const result = await register(email.trim(), password, fullName.trim() || undefined);
        setOtp(result.devOtp ?? "");
        setPassword("");
        setAuthMode("verify");
      } else if (authMode === "forgot") {
        await forgotPassword(email.trim());
        setResetSent(true);
      } else if (authMode === "verify") {
        await verifyEmailOtp(email.trim(), otp.trim());
        switchMode("login");
      } else {
        await login(email.trim(), password);
        setPassword("");
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
      setShowPassword(false);
    }
  }

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safeArea}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <View style={{ flexShrink: 1 }}>
            <Text style={styles.title}>Orders & Account</Text>
            {user && (
              <Text style={styles.subtitle}>Signed in as {user.email ?? user.phone}</Text>
            )}
          </View>
          {user && (
            <Pressable onPress={logout} style={styles.logoutBtn}>
              <Text style={styles.logoutText}>Logout</Text>
            </Pressable>
          )}
        </View>

        {user && (
          <Pressable
            accessibilityRole="button"
            style={styles.logoutBtn}
            onPress={() => Alert.alert("Sign out everywhere?", "This signs you out on all phones and browsers, including this one.", [
              { text: "Cancel", style: "cancel" },
              { text: "Sign out everywhere", style: "destructive", onPress: async () => {
                try {
                  await api.logoutEverywhere();
                  await logout();
                } catch {
                  Alert.alert("Sign-out not confirmed", "Check your connection and try again.");
                }
              } },
            ])}
          >
            <Text style={styles.logoutText}>Sign out everywhere</Text>
          </Pressable>
        )}

        {user && !user.email && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Secure your existing account</Text>
            <Text style={styles.subtitle}>Verify an email and set a password. Your orders, wallet and addresses remain on this same account.</Text>
            <TextInput value={migrationEmail} onChangeText={setMigrationEmail} autoCapitalize="none" keyboardType="email-address" placeholder="New email address" style={styles.input} />
            {migrationSent && <>
              <TextInput value={migrationCode} onChangeText={(v) => setMigrationCode(v.replace(/\D/g, ""))} maxLength={6} keyboardType="number-pad" placeholder="6-digit email code" style={styles.input} />
              <View style={styles.passwordRow}><TextInput value={migrationPassword} onChangeText={setMigrationPassword} secureTextEntry={!showMigrationPassword} autoCapitalize="none" autoCorrect={false} placeholder="New password (10+ characters)" style={[styles.input, styles.passwordInput]} /><Pressable accessibilityRole="button" onPress={() => setShowMigrationPassword(v => !v)} style={styles.visibilityButton}><Text style={styles.visibilityText}>{showMigrationPassword ? "Hide" : "Show"}</Text></Pressable></View>
              <Text style={styles.subtitle}>Verification email sent? Check your Inbox and Spam/Junk folder.</Text>
              {!!migrationDevOtp && <Text style={styles.err}>Development OTP: {migrationDevOtp}</Text>}
            </>}
            <Pressable disabled={migrationBusy || !migrationEmail.trim() || (migrationSent && (migrationCode.length !== 6 || migrationPassword.length < 10))} style={styles.btn} onPress={async () => {
              setMigrationBusy(true); setErr(null);
              try {
                if (!migrationSent) {
                  const result = await requestLegacyEmailMigration(migrationEmail.trim());
                  setMigrationDevOtp(result.devOtp ?? ""); setMigrationSent(true);
                } else {
                  await verifyLegacyEmailMigration(migrationEmail.trim(), migrationCode.trim(), migrationPassword);
                  setMigrationSent(false);
                }
              } catch (error) { setErr(error instanceof Error ? error.message : "Account migration failed"); }
              finally { setMigrationBusy(false); }
            }}>
              <Text style={styles.btnText}>{migrationBusy ? "Please wait..." : migrationSent ? "Verify and migrate account" : "Send verification code"}</Text>
            </Pressable>
          </View>
        )}
        {!user ? (
          <Animated.View key={authMode} entering={enterPanel} style={styles.card}>
            <Animated.Text entering={popIn} style={styles.stage}>
              {{ login: "WELCOME BACK", register: "STEP 1 OF 2", verify: "STEP 2 OF 2", forgot: "ACCOUNT RECOVERY" }[authMode]}
            </Animated.Text>
            <Text style={styles.cardTitle}>{authMode === "register" ? "Create your OMINO account" : authMode === "verify" ? "Verify your email" : authMode === "forgot" ? "Reset your password" : "Login to OMINO"}</Text>
            {authMode === "register" && (
              <View style={{ gap: 6 }}>
                <Text style={styles.fieldLabel}>Full name</Text>
                <TextInput value={fullName} onChangeText={setFullName} placeholder="Your name (optional)" style={styles.input} />
              </View>
            )}
            <View style={{ gap: 6 }}>
              <Text style={styles.fieldLabel}>Email address</Text>
              <TextInput editable={!authBusy && authMode !== "verify"} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="Enter your email address" style={styles.input} />
            </View>
            {authMode !== "verify" && authMode !== "forgot" ? (
              <View style={{ gap: 6 }}>
                <Text style={styles.fieldLabel}>Password</Text>
                <View style={styles.passwordRow}><TextInput value={password} onChangeText={setPassword} secureTextEntry={!showPassword} autoComplete={authMode === "register" ? "new-password" : "current-password"} autoCapitalize="none" autoCorrect={false} placeholder={authMode === "register" ? "At least 10 characters" : "Enter your password"} style={[styles.input, styles.passwordInput]} /><Pressable accessibilityRole="button" onPress={() => setShowPassword(v => !v)} style={styles.visibilityButton}><Text style={styles.visibilityText}>{showPassword ? "Hide" : "Show"}</Text></Pressable></View>
              </View>
            ) : authMode === "verify" ? (
              <View style={{ gap: 6 }}>
                <Text style={styles.fieldLabel}>Email verification code</Text>
                <Text style={styles.subtitle}>Check your Inbox and Spam/Junk folder for the verification code.</Text>
                <TextInput value={otp} onChangeText={(v) => setOtp(v.replace(/\D/g, ""))} maxLength={6} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" accessibilityLabel="Six-digit email code" placeholder="000000" style={[styles.input, styles.code]} />
              </View>
            ) : null}
            <Pressable onPress={handleAuth} disabled={blocked} style={[styles.btn, styles.authAction, blocked && { opacity: 0.65 }]}>
              {authBusy && <ActivityIndicator color="#fff" />}
              <Text style={styles.btnText}>{authBusy ? "Please wait…" : authMode === "verify" ? "Verify email" : authMode === "register" ? "Create account" : authMode === "forgot" ? "Send reset link" : "Login"}</Text>
            </Pressable>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
              {authMode === "login" ? (
                <>
                  <Pressable disabled={authBusy} onPress={() => switchMode("register")}><Text style={styles.linkText}>Create an account</Text></Pressable>
                  <Pressable disabled={authBusy} onPress={() => switchMode("forgot")}><Text style={styles.linkText}>Forgot password?</Text></Pressable>
                </>
              ) : (
                <Pressable disabled={authBusy} onPress={() => switchMode("login")}><Text style={styles.linkText}>Back to login</Text></Pressable>
              )}
            </View>
            {resetSent && <Animated.Text entering={enterPanel} accessibilityLiveRegion="polite" style={{ color: "#167445" }}>If that account exists, check your Inbox and Spam/Junk folder for a reset link.</Animated.Text>}
            {err && <Animated.Text entering={enterPanel} accessibilityRole="alert" style={styles.err}>{err}</Animated.Text>}
          </Animated.View>
        ) : orders.length === 0 ? (
          <View style={styles.emptyCard}>
            {!!ordersRefreshError && <Text style={styles.err}>{ordersRefreshError}</Text>}
            <Icon name="Package" size={40} />
            <Text style={styles.emptyTitle}>No orders yet</Text>
            <Text style={styles.emptySub}>
              Place an order from your cart to track live delivery here.
            </Text>
          </View>
        ) : (
          <>
            <Text style={styles.subtitle}>Cash on Delivery only. Wallet payments are paused.</Text>
            <View style={styles.card}>
              <View style={styles.profileRow}>
                <TextInput
                  value={nameInput}
                  onChangeText={setNameInput}
                  placeholder="Your name"
                  style={[styles.input, styles.profileNameInput]}
                />
                <Pressable
                  onPress={handleSaveProfile}
                  disabled={!nameInput.trim() || profileBusy}
                  style={[styles.btn, styles.profileSaveButton, { opacity: !nameInput.trim() || profileBusy ? 0.55 : 1 }]}
                >
                  <Text style={styles.btnText}>{profileBusy ? "Saving…" : "Save"}</Text>
                </Pressable>
              </View>
            </View>
            {!!accountActionError && <Text style={styles.err}>{accountActionError}</Text>}
            {!!ordersRefreshError && <Text style={styles.err}>{ordersRefreshError}</Text>}
            {orders.map((order) => {
            const activeIdx = STEPS.findIndex((s) => s.id === order.status);
            const progress = order.tracking?.progressPercent ?? (activeIdx + 1) * 25;
            const rider = order.tracking?.rider;
            return (
              <View key={order.id} style={styles.card}>
                <View style={styles.headerRow}>
                  <View>
                    <Text style={styles.etaBadge}>
                      {order.status === "delivered"
                        ? "DELIVERED"
                        : `ARRIVING IN ${order.etaMinutes} MINS`}
                    </Text>
                    <Text style={styles.orderId}>
                      {order.tracking?.headline ?? `Order #${order.id.slice(0, 8)}`}
                    </Text>
                    {order.tracking?.subtext && (
                      <Text style={styles.subtext}>{order.tracking.subtext}</Text>
                    )}
                  </View>
                  <Text style={styles.orderTotal}>
                    {formatInr(order.bill.grandTotalPaise)}
                  </Text>
                </View>

                <View style={styles.mapBox}>
                  <View style={styles.mapLabels}>
                    <Text style={styles.mapPoint}><Icon name="Store" size={12} /> Store</Text>
                    {order.status === "out_for_delivery" && order.tracking?.riderLocationLive && validPoint(order.tracking.riderCoords) && (
                      <Pressable
                        onPress={() => {
                          const c = order.tracking?.riderCoords;
                          if (!validPoint(c)) return;
                          const url = deliveryDirections(order.address, order.tracking?.customerCoords, c);
                          Linking.openURL(url).catch(() => Alert.alert("Could not open Google Maps", "Check your maps app and try again."));
                        }}
                      >
                        <Text style={styles.openMapLink}><Icon name="Map" size={12} /> View route →</Text>
                      </Pressable>
                    )}
                    <Text style={styles.mapPoint}>
                      <Icon name="Pin" size={12} /> {order.address.label}
                    </Text>
                  </View>
                  <Text style={styles.locationStatus}>
                    {order.status === "out_for_delivery"
                      ? order.tracking?.riderLocationLive
                        ? "● Rider picked up your order · latest location refreshes automatically"
                        : "Order picked up · waiting for the rider’s first GPS update…"
                      : order.status === "delivered"
                        ? "Delivery completed"
                        : order.status === "cancelled" ? "Tracking ended" : "Tracking starts after pickup."}
                  </Text>
                  {order.status === "out_for_delivery" && order.tracking?.riderLocationLive &&
                    validPoint(order.tracking.riderCoords) && validPoint(order.tracking.customerCoords) && (
                    <View style={{ height: 240, borderRadius: 12, overflow: "hidden" }}>
                      <MapView
                        style={{ flex: 1 }}
                        region={{
                          latitude: (order.tracking.riderCoords.lat + order.tracking.customerCoords.lat) / 2,
                          longitude: (order.tracking.riderCoords.lng + order.tracking.customerCoords.lng) / 2,
                          latitudeDelta: Math.max(0.012, Math.abs(order.tracking.riderCoords.lat - order.tracking.customerCoords.lat) * 1.7),
                          longitudeDelta: Math.max(0.012, Math.abs(order.tracking.riderCoords.lng - order.tracking.customerCoords.lng) * 1.7),
                        }}
                      >
                        <Marker coordinate={{ latitude: order.tracking.riderCoords.lat, longitude: order.tracking.riderCoords.lng }} title="Delivery rider" description="Latest reported rider position" pinColor="#176B38" />
                        <Marker coordinate={{ latitude: order.tracking.customerCoords.lat, longitude: order.tracking.customerCoords.lng }} title="Delivery address" pinColor="#243D68" />
                        <Polyline coordinates={[
                          { latitude: order.tracking.riderCoords.lat, longitude: order.tracking.riderCoords.lng },
                          { latitude: order.tracking.customerCoords.lat, longitude: order.tracking.customerCoords.lng },
                        ]} strokeColor="#176B38" strokeWidth={3} lineDashPattern={[8, 6]} />
                      </MapView>
                      <Text style={{ fontSize: 11, color: "#53665A", paddingVertical: 4 }}>
                        Dashed line shows direction only, not the road route. Tap View route for driving directions.
                      </Text>
                    </View>
                  )}
                  <DeliveryProgress progress={progress} status={order.status} />
                </View>

                {rider && (
                  <View style={styles.riderCard}>
                    <View>
                      <Text style={styles.riderName}>
                        {rider.name} · {rider.rating}
                      </Text>
                      <Text style={styles.riderVehicle}>{rider.vehicle}</Text>
                    </View>
                    <Text style={styles.riderPhone}><Icon name="Phone" size={12} /> {rider.phone}</Text>
                  </View>
                )}

                <View style={styles.stepsRow}>
                  {STEPS.map((step, idx) => (
                    <View key={step.id} style={styles.stepItem}>
                      <View
                        style={[
                          styles.stepBar,
                          idx <= activeIdx && styles.stepBarDone,
                        ]}
                      />
                      <Text
                        style={[
                          styles.stepLabel,
                          idx <= activeIdx && styles.stepLabelDone,
                        ]}
                      >
                        {step.label}
                      </Text>
                    </View>
                  ))}
                </View>

                <View style={styles.itemsList}>
                  {order.items.map((item) => (
                    <Text key={item.productId} style={styles.itemLine}>
                      <Artwork item={item} size={15} /> {item.name} × {item.quantity} —{" "}
                      {formatInr(item.pricePaise * item.quantity)}
                    </Text>
                  ))}
                </View>

                {order.status === "delivered" && (
                  <View style={styles.feedbackCard}>
                    <Text style={styles.feedbackTitle}>Delivery completed <Icon name="Gift" size={12} /></Text>
                    <Text style={styles.feedbackHint}>How were the products in this order? Your ratings help improve OMINO.</Text>
                    {order.items.map((item) => (
                      <View key={item.productId} style={styles.feedbackItem}>
                        <Text style={styles.feedbackName}><Artwork item={item} size={15} /> {item.name}</Text>
                        {submittedReviews[item.productId] ? (
                          <Text style={styles.feedbackDone}>✓ Feedback submitted</Text>
                        ) : (
                          <>
                            <View style={styles.ratingRow}>
                              {[1, 2, 3, 4, 5].map((rating) => (
                                <Pressable key={rating} onPress={() => setRatings((prev) => ({ ...prev, [item.productId]: rating }))} style={[styles.ratingButton, ratings[item.productId] === rating && styles.ratingButtonActive]}>
                                  <Text style={[styles.ratingText, ratings[item.productId] === rating && styles.ratingTextActive]}>{rating} <Icon name="Star" size={12} color={ratings[item.productId] === rating ? "#fff" : "#B45309"} /></Text>
                                </Pressable>
                              ))}
                            </View>
                            <TextInput value={reviewComments[item.productId] ?? ""} onChangeText={(value) => setReviewComments((prev) => ({ ...prev, [item.productId]: value.slice(0, 280) }))} placeholder="Optional product feedback" maxLength={280} style={styles.reviewInput} />
                            <Pressable disabled={!ratings[item.productId] || reviewBusy[item.productId]} onPress={async () => {
                              setReviewBusy((prev) => ({ ...prev, [item.productId]: true }));
                              setReviewErrors((prev) => ({ ...prev, [item.productId]: "" }));
                              try {
                                await api.submitReview(item.productId, ratings[item.productId], reviewComments[item.productId] ?? "");
                                setSubmittedReviews((prev) => ({ ...prev, [item.productId]: true }));
                              } catch (error) {
                                setReviewErrors((prev) => ({ ...prev, [item.productId]: error instanceof Error ? error.message : "Could not submit feedback" }));
                              } finally {
                                setReviewBusy((prev) => ({ ...prev, [item.productId]: false }));
                              }
                            }} style={[styles.feedbackSubmit, (!ratings[item.productId] || reviewBusy[item.productId]) && styles.feedbackSubmitDisabled]}>
                              <Text style={styles.feedbackSubmitText}>{reviewBusy[item.productId] ? "Submitting…" : "Submit rating"}</Text>
                            </Pressable>
                            {!!reviewErrors[item.productId] && <Text style={styles.err}>{reviewErrors[item.productId]}</Text>}
                          </>
                        )}
                      </View>
                    ))}
                  </View>
                )}

                {!!orderActionErrors[order.id] && <Text style={styles.err}>{orderActionErrors[order.id]}</Text>}
                <View style={styles.actionRow}>
                  {order.status === "placed" && (
                    <Pressable
                      onPress={() => handleCancelOrder(order.id)}
                      disabled={!!orderActionBusy[order.id]}
                      style={[styles.cancelBtn, !!orderActionBusy[order.id] && { opacity: 0.5 }]}
                    >
                      <Text style={styles.cancelText}>{orderActionBusy[order.id] === "cancel" ? "Cancelling…" : "Cancel Order"}</Text>
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() => handleReorder(order)}
                    disabled={!!orderActionBusy[order.id]}
                    style={[styles.reorderBtn, !!orderActionBusy[order.id] && { opacity: 0.5 }]}
                  >
                    <Text style={styles.reorderText}>{orderActionBusy[order.id] === "reorder" ? "Adding items…" : "Reorder items"}</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fieldLabel: { color: "#176B38", fontSize: 11, fontWeight: "800", letterSpacing: 0.4, textTransform: "uppercase" },
  safeArea: { flex: 1, backgroundColor: "#F5F8F3" },
  content: { flexGrow: 1, padding: 16, paddingBottom: 24, gap: 14 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  title: { fontSize: 22, fontWeight: "800", color: "#14181F" },
  subtitle: { fontSize: 12, color: "#53665A", marginTop: 2 },
  logoutBtn: { borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: "#FFFFFF" },
  logoutText: { fontSize: 12, fontWeight: "700", color: "#3F3F46" },
  card: { width: "100%", backgroundColor: "#FFFFFF", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#DDE7DA", gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: "800", color: "#14181F" },
  linkText: { color: "#176B38", fontSize: 13, fontWeight: "800" },
  row: { flexDirection: "row", gap: 8 },
  profileRow: { flexDirection: "row", alignItems: "center", gap: 8, width: "100%" },
  profileNameInput: { flex: 1, minWidth: 0, width: undefined },
  profileSaveButton: { width: 88, flexShrink: 0 },
  stage: { alignSelf: "flex-start", backgroundColor: "#EAF5E8", color: "#5543C3", fontSize: 11, fontWeight: "800", letterSpacing: 1, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
  authAction: { flexDirection: "row", gap: 8 },
  code: { letterSpacing: 7, fontSize: 22, textAlign: "center", fontWeight: "700" },
  input: { minHeight: 48, borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 10, width: "100%", paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: "#14181F", backgroundColor: "#FFFFFF" },
  passwordRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  passwordInput: { flex: 1, minWidth: 0, width: undefined, color: "#14181F", fontFamily: "sans-serif" },
  visibilityButton: { borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, minHeight: 46, justifyContent: "center", backgroundColor: "#FFFFFF" },
  visibilityText: { color: "#176B38", fontWeight: "800", fontSize: 12 },
  btn: { width: "100%", minHeight: 46, backgroundColor: "#176B38", borderRadius: 12, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  btnText: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  devOtp: { backgroundColor: "#FEF3C7", color: "#92400E", padding: 8, borderRadius: 8, fontSize: 12, fontWeight: "700" },
  err: { color: "#DC2626", fontSize: 12, fontWeight: "600" },
  emptyCard: { width: "100%", backgroundColor: "#FFFFFF", borderRadius: 16, padding: 32, alignItems: "center", borderWidth: 1, borderColor: "#DDE7DA" },
  emptyTitle: { marginTop: 8, fontSize: 16, fontWeight: "800", color: "#14181F" },
  emptySub: { marginTop: 4, fontSize: 13, color: "#71717A", textAlign: "center" },
  walletCard: { width: "100%", backgroundColor: "#EAF5E8", borderRadius: 16, padding: 16, borderWidth: 1, borderColor: "#D7D1FF", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  walletBalance: { fontSize: 22, fontWeight: "900", color: "#14181F", marginTop: 2 },
  etaBadge: { fontSize: 10, fontWeight: "800", letterSpacing: 0.4, color: "#176B38", textTransform: "uppercase" },
  orderId: { fontSize: 15, fontWeight: "800", color: "#14181F", marginTop: 2 },
  subtext: { fontSize: 11, color: "#53665A", marginTop: 1 },
  orderTotal: { fontSize: 15, fontWeight: "800", color: "#14181F" },
  mapBox: { backgroundColor: "#EAF5E8", borderRadius: 14, padding: 12, gap: 12 },
  mapLabels: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 },
  mapPoint: { fontSize: 11, fontWeight: "700", color: "#14181F" },
  openMapLink: { fontSize: 11, fontWeight: "800", color: "#176B38" },
  locationStatus: { fontSize: 11, color: "#176B38", fontWeight: "700" },
  routeTrack: { height: 8, borderRadius: 4, backgroundColor: "#E2E8F0", justifyContent: "center" },
  routeFill: { height: 8, borderRadius: 4, backgroundColor: "#176B38" },
  riderPin: { position: "absolute", marginLeft: -16, marginTop: -12, width: 32, height: 32, borderRadius: 16, backgroundColor: "#FFFFFF", borderWidth: 2, borderColor: "#176B38", alignItems: "center", justifyContent: "center" },
  riderCard: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, borderRadius: 12, borderWidth: 1, borderColor: "#DDE7DA", backgroundColor: "#FFFFFF", padding: 12 },
  riderName: { fontSize: 13, fontWeight: "800", color: "#14181F" },
  riderPhone: { fontSize: 12, fontWeight: "800", color: "#176B38" },
  riderVehicle: { fontSize: 11, color: "#53665A", marginTop: 2 },
  stepsRow: { flexDirection: "row", gap: 8 },
  stepItem: { flex: 1, gap: 4 },
  stepBar: { height: 6, borderRadius: 3, backgroundColor: "#E4E4E7" },
  stepBarDone: { backgroundColor: "#176B38" },
  stepLabel: { fontSize: 10, fontWeight: "700", color: "#A1A1AA" },
  stepLabelDone: { color: "#176B38" },
  itemsList: { borderTopWidth: 1, borderTopColor: "#F4F4F5", paddingTop: 10, gap: 4 },
  itemLine: { fontSize: 12, color: "#52525B" },
  feedbackCard: { backgroundColor: "#EAF5E8", borderColor: "#D7D1FF", borderWidth: 1, borderRadius: 14, padding: 12, gap: 10 },
  feedbackTitle: { fontSize: 14, fontWeight: "800", color: "#0D512A" },
  feedbackHint: { fontSize: 12, color: "#52525B" },
  feedbackItem: { borderTopWidth: 1, borderTopColor: "#DCD7FF", paddingTop: 10, gap: 8 },
  feedbackName: { fontSize: 13, fontWeight: "700", color: "#14181F" },
  ratingRow: { flexDirection: "row", gap: 6 },
  ratingButton: { flex: 1, paddingVertical: 8, borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 8, alignItems: "center", backgroundColor: "#FFFFFF" },
  ratingButtonActive: { backgroundColor: "#176B38", borderColor: "#176B38" },
  ratingText: { color: "#374151", fontSize: 12, fontWeight: "700" },
  ratingTextActive: { color: "#FFFFFF" },
  reviewInput: { borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 8, padding: 10, fontSize: 12, backgroundColor: "#FFFFFF", color: "#14181F" },
  feedbackSubmit: { backgroundColor: "#176B38", borderRadius: 8, padding: 10, alignItems: "center" },
  feedbackSubmitDisabled: { opacity: 0.45 },
  feedbackSubmitText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  feedbackDone: { color: "#0D512A", fontSize: 12, fontWeight: "700" },
  actionRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, borderTopWidth: 1, borderTopColor: "#F4F4F5", paddingTop: 10 },
  cancelBtn: { borderRadius: 10, borderWidth: 1, borderColor: "#FECACA", backgroundColor: "#FEF2F2", paddingHorizontal: 12, paddingVertical: 8 },
  cancelText: { fontSize: 12, fontWeight: "800", color: "#DC2626" },
  reorderBtn: { borderRadius: 10, backgroundColor: "#176B38", paddingHorizontal: 16, paddingVertical: 8 },
  reorderText: { fontSize: 12, fontWeight: "800", color: "#FFFFFF" },
});
