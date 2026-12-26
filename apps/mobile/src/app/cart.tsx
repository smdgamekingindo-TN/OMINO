import { Artwork, Icon } from "@/components/Artwork";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { detectAddress } from "../lib/detectAddress";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  AVAILABLE_COUPONS,
  DELIVERY_FEE_PAISE,
  FREE_DELIVERY_THRESHOLD_PAISE,
  formatInr,
} from "@omino/shared";
import { api } from "@/lib/api";
import { ApiError, type Bill } from "@omino/shared";
import { useOmino } from "@/context/OminoContext";

export default function CartScreen() {
  const {
    home,
    cart,
    user,
    addresses,
    pincode,
    serviceability,
    checkPincode,
    couponCode,
    setCouponCode,
    tipPaise,
    setTipPaise,
    setItemQty,
    clearCart,
    login,
    saveAddress,
    removeAddress,
    placeOrder,
  } = useOmino();

  const [email, setEmail] = useState("");
  const [showPassword,setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [addingAddr, setAddingAddr] = useState(false);
  const [label, setLabel] = useState("Home");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [landmark, setLandmark] = useState("");
  const [name,setNameForDelivery]=useState<string|null>(null);
  const [phoneForDelivery,setPhoneForDelivery]=useState<string|null>(null);
  useEffect(()=>{setNameForDelivery(null);setPhoneForDelivery(null)},[user?.id]);
  const recipient={name:name??user?.name??"",phone:phoneForDelivery??(user?.phone??"").replace(/^\+91/,"")};
  const [deliveryPoint,setDeliveryPoint] = useState<{lat:number;lng:number}>();
  const [addrPin, setAddrPin] = useState(pincode);
  const [addrCity, setAddrCity] = useState(serviceability?.city ?? "");
  const [addrError, setAddrError] = useState<string | null>(null);
  const [locatingAddress, setLocatingAddress] = useState(false);

  const [orderError, setOrderError] = useState<string | null>(null);
  const [cartActionError, setCartActionError] = useState<string | null>(null);
  const [itemActionError, setItemActionError] = useState<string | null>(null);
  const [itemActionBusy, setItemActionBusy] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!deliveryPoint) setAddrPin(pincode);
  }, [pincode,deliveryPoint]);

  useEffect(() => {
    if (addresses.length === 0) {
      if (selectedAddressId) setSelectedAddressId("");
      return;
    }

    const selectionStillExists = addresses.some(
      (address) => address.id === selectedAddressId,
    );
    if (!selectionStillExists) {
      setSelectedAddressId(addresses[0].id);
    }
  }, [addresses, selectedAddressId]);

  const items = cart?.items ?? [];
  const rawItemTotal = cart?.bill.itemTotalPaise ?? 0;
  const quoteKey = JSON.stringify([cart, selectedAddressId, couponCode, tipPaise, user?.id, user?.hasOminoPass]);
  const [quote, setQuote] = useState<{ key: string; bill: Bill } | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoteRetry, setQuoteRetry] = useState(0);
  const bill = quote?.key === quoteKey ? quote.bill : null;
  useEffect(() => {
    let cancelled = false;
    setQuoteError("");
    if (!cart?.items.length) return;
    void api.quoteCart(couponCode, tipPaise, selectedAddressId || undefined).then(result => {
      if (!cancelled) setQuote({ key: quoteKey, bill: result.bill });
    }).catch(() => {
      if (!cancelled) setQuoteError("Unable to confirm your bill. Please retry.");
    });
    return () => { cancelled = true; };
  }, [quoteKey, quoteRetry, couponCode, tipPaise, cart]);
  const threshold = bill?.pricing?.freeDeliveryThresholdPaise ?? FREE_DELIVERY_THRESHOLD_PAISE;
  const standardDelivery = bill?.pricing?.deliveryFeePaise ?? DELIVERY_FEE_PAISE;
  const remaining = bill?.deliveryFeePaise === 0 ? 0 : Math.max(0, threshold - rawItemTotal);
  const mrpSavingsPaise = items.reduce(
    (sum, i) =>
      sum + Math.max(0, i.product.mrpPaise - i.product.pricePaise) * i.quantity,
    0,
  );
  const totalSavingsPaise = mrpSavingsPaise + (bill?.discountPaise ?? 0);

  async function handleLogin() {
    setAuthError(null);
    setBusy(true);
    try {
      setShowPassword(false);
      await login(email.trim().toLowerCase(), password);
      setPassword("");
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : "Unable to log in");
    } finally {
      setBusy(false);
    }
  }

  async function fillAddressFromLocation() {
    setAddrError(null);
    setLocatingAddress(true);
    setDeliveryPoint(undefined);
    try {
      const address = await detectAddress();
      setDeliveryPoint(address.deliveryPoint);
      setLine1(address.line1);
      setLine2(address.line2);
      setAddrCity(address.city);
      setAddrPin(address.pin);
      setLandmark("");
      if (!address.pin) {
        setAddrError("Location found. Please enter the missing pincode.");
        return;
      }
      const match = await api.checkPoint(address.deliveryPoint);
      const availability = await checkPincode(match?.pincode ?? address.pin,match ?? undefined);
      if (!address.city && availability.city) setAddrCity(availability.city);
      if (!availability.serviceable) setAddrError(availability.message || "OMINO is not serving this location yet.");
    } catch (e) {
      setAddrError(e instanceof Error ? e.message : "Unable to detect address.");
    } finally {
      setLocatingAddress(false);
    }
  }

  async function handleSaveAddress() {
    setAddrError(null);
    setBusy(true);
    try {
      if (addrPin.trim().length !== 6) throw new Error("Enter a valid 6-digit pincode.");
      const match = deliveryPoint ? await api.checkPoint(deliveryPoint) : null;
      const availability = await checkPincode(match?.pincode ?? addrPin.trim(),match ?? undefined);
      if (!availability.serviceable) throw new Error(availability.message || "This pincode is outside the OMINO delivery area.");
      const addr = await saveAddress({
        label: label.trim() || "Home",
        line1: line1.trim(),
        line2: line2.trim(),
        landmark: landmark.trim(),
        pincode: addrPin.trim(), deliveryPoint,
        city: addrCity.trim() || availability.city || "Kakinada",
      });
      setSelectedAddressId(addr.id);
      setDeliveryPoint(undefined);
      setAddingAddr(false);
      setLine1("");
      setLine2("");
      setLandmark("");
      setLabel("Home");
    } catch (e) {
      setAddrError(e instanceof Error ? e.message : "Invalid address");
    } finally {
      setBusy(false);
    }
  }

  async function handleSetItemQuantity(productId: string, quantity: number) {
    if (itemActionBusy) return;
    setItemActionError(null);
    setItemActionBusy(true);
    try {
      await setItemQty(productId, quantity);
    } catch (e) {
      setItemActionError(e instanceof Error ? e.message : "Could not update this item. Try again.");
    } finally {
      setItemActionBusy(false);
    }
  }

  async function handleRemoveAddress(addressId: string) {
    setAddrError(null);
    setBusy(true);
    try {
      await removeAddress(addressId);
    } catch (e) {
      setAddrError(e instanceof Error ? e.message : "Cannot delete address. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClearCart() {
    setCartActionError(null);
    setBusy(true);
    try {
      await clearCart();
    } catch (e) {
      setCartActionError(e instanceof Error ? e.message : "Could not clear your cart. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePlaceOrder() {
    if(!recipient.name.trim()||!(/^[6-9]\d{9}$/).test(recipient.phone)){
      setOrderError("Enter the recipient’s name and 10-digit mobile number.");return;
    }
    if (!bill) { setOrderError("Wait for your confirmed bill before placing the order."); return; }
    if (!selectedAddressId) {
      setOrderError("Select or add a delivery address");
      return;
    }
    setOrderError(null);
    setBusy(true);
    try {
      await placeOrder({
        recipient,
        addressId: selectedAddressId,
        paymentMethod: "cod",
        expectedTotalPaise: bill.grandTotalPaise,
        couponCode: bill.couponCode ?? undefined,
        tipPaise,
      });
      setCouponCode(null);
      setTipPaise(0);
      router.push("/orders");
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setQuote(null);
        setQuoteRetry(n => n + 1);
      }
      setOrderError(e instanceof Error ? e.message : "Could not place order");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safeArea}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>Checkout</Text>
          {items.length > 0 && (
            <Pressable onPress={handleClearCart} disabled={busy}>
              <Text style={[styles.clearText, busy && { opacity: 0.5 }]}>Clear</Text>
            </Pressable>
          )}
        </View>

        {items.length > 0 && !bill && <View style={styles.card}><Text>{quoteError || "Confirming your bill…"}</Text>{!!quoteError && <Pressable onPress={() => setQuoteRetry(n => n + 1)}><Text style={styles.clearText}>Retry bill</Text></Pressable>}</View>}
        {cartActionError && <Text style={styles.errText}>{cartActionError}</Text>}
        {itemActionError && <Text style={styles.errText}>{itemActionError}</Text>}

        {items.length === 0 ? (
          <View style={{ gap: 12 }}>
            <View style={styles.emptyCard}>
              <Icon name="Cart" size={46} />
              <Text style={styles.emptyTitle}>Your cart is empty</Text>
              <Text style={styles.emptySub}>
                Add items from the Home or Browse tab.
              </Text>
            </View>
            {(home?.shelves[0]?.products.length ?? 0) > 0 && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Popular right now</Text>
                <View style={styles.payGrid}>
                  {home!.shelves[0].products
                    .slice(0, 4)
                    .map((p) => (
                      <Pressable
                        key={p.id}
                        onPress={() => handleSetItemQuantity(p.id, 1)}
                        disabled={itemActionBusy}
                        style={[styles.quickPickCard, itemActionBusy && { opacity: 0.5 }]}
                      >
                        <Artwork item={p} size={28} />
                        <View style={{ flex: 1 }}>
                          <Text numberOfLines={1} style={styles.itemName}>
                            {p.name}
                          </Text>
                          <Text style={styles.itemMeta}>
                            {formatInr(p.pricePaise)}
                          </Text>
                        </View>
                        <Text style={styles.linkText}>+</Text>
                      </Pressable>
                    ))}
                </View>
              </View>
            )}
          </View>
        ) : (
          <>
            <View style={styles.etaCard}>
              <Icon name="Timer" size={22} />
              <View>
                <Text style={styles.etaTitle}>
                  {serviceability?.serviceable
                    ? `Delivery in ${serviceability.etaMinutes} minutes`
                    : "Delivery in 10 minutes"}
                </Text>
                <Text style={styles.etaSub}>
                  Shipment of {cart?.itemCount ?? 0} item
                  {cart?.itemCount === 1 ? "" : "s"}
                </Text>
              </View>
            </View>

            <View style={styles.promoBanner}>
              <View style={styles.headerRow}>
                <Text style={[styles.promoText, { flex: 1 }]}>
                  {!bill ? "Confirming delivery fee…" : remaining > 0
                    ? `Add ${formatInr(remaining)} more for FREE delivery`
                    : <><Icon name="Gift" size={12} /> Yay! You get FREE delivery on this order</>}
                </Text>
                {totalSavingsPaise > 0 && (
                  <Text style={styles.savingsPill}>
                    Saving {formatInr(totalSavingsPaise)}
                  </Text>
                )}
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.min(
                        100,
                        remaining === 0 ? 100 : Math.round(rawItemTotal * 100 / Math.max(1, threshold)),
                      )}%`,
                    },
                  ]}
                />
              </View>
            </View>

            <View style={styles.card}>
              {items.map(({ product, quantity, lineTotalPaise }) => (
                <View key={product.id} style={styles.itemRow}>
                  <View
                    style={[
                      styles.itemIcon,
                      { backgroundColor: product.tint },
                    ]}
                  >
                    <Artwork item={product} size={34} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{product.name}</Text>
                    <Text style={styles.itemMeta}>
                      {product.unit} · {formatInr(product.pricePaise)}
                    </Text>
                  </View>
                  <View style={styles.stepper}>
                    <Pressable
                      onPress={() => handleSetItemQuantity(product.id, quantity - 1)}
                      disabled={itemActionBusy}
                      style={[styles.stepBtn, itemActionBusy && { opacity: 0.5 }]}
                    >
                      <Text style={styles.stepText}>−</Text>
                    </Pressable>
                    <Text style={styles.qtyText}>{quantity}</Text>
                    <Pressable
                      onPress={() => handleSetItemQuantity(product.id, quantity + 1)}
                      disabled={itemActionBusy}
                      style={[styles.stepBtn, itemActionBusy && { opacity: 0.5 }]}
                    >
                      <Text style={styles.stepText}>+</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.lineTotal}>
                    {formatInr(lineTotalPaise)}
                  </Text>
                </View>
              ))}
            </View>

            {bill && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Coupons &amp; Offers</Text>
                {couponCode && !bill.couponCode && <Pressable onPress={()=>setCouponCode(null)}><Text style={styles.errText}>Coupon not eligible · Remove</Text></Pressable>}
                {AVAILABLE_COUPONS.map((c) => {
                  const eligible = rawItemTotal >= c.minOrderPaise;
                  const applied = bill.couponCode === c.code;
                  return (
                    <Pressable
                      key={c.code}
                      disabled={!eligible}
                      onPress={() => setCouponCode(applied ? null : c.code)}
                      style={[
                        styles.addrItem,
                        applied && styles.addrItemActive,
                        !eligible && { opacity: 0.5 },
                      ]}
                    >
                      <View style={styles.headerRow}>
                        <Text style={styles.addrLabel}>
                          {c.code} · {c.label}
                        </Text>
                        <Text style={styles.linkText}>
                          {applied ? "APPLIED" : eligible ? "APPLY" : "LOCKED"}
                        </Text>
                      </View>
                      <Text style={styles.addrLine}>{c.description}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Tip your delivery partner</Text>
              <View style={styles.inputRow}>
                {[1000, 2000, 3000, 5000].map((amt) => (
                  <Pressable
                    key={amt}
                    onPress={() => setTipPaise(tipPaise === amt ? 0 : amt)}
                    style={[
                      styles.payChip,
                      tipPaise === amt && styles.payChipActive,
                    ]}
                  >
                    <Text style={styles.payText}>{formatInr(amt)}</Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {bill && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Bill details</Text>
                <View style={styles.billRow}>
                  <Text style={styles.billLabel}>Items total</Text>
                  <Text style={styles.billVal}>
                    {formatInr(bill.itemTotalPaise)}
                  </Text>
                </View>
                <View style={styles.billRow}>
                  <Text style={styles.billLabel}>Delivery charge</Text>
                  <Text style={styles.billVal}>
                    {bill.deliveryFeePaise === 0 ? (
                      <Text>
                        <Text style={styles.strike}>
                          {formatInr(standardDelivery)}{" "}
                        </Text>
                        <Text style={styles.freeTag}>FREE</Text>
                      </Text>
                    ) : (
                      formatInr(bill.deliveryFeePaise)
                    )}
                  </Text>
                </View>
                <View style={styles.billRow}>
                  <Text style={styles.billLabel}>Handling charge</Text>
                  <Text style={styles.billVal}>
                    {formatInr(bill.handlingFeePaise)}
                  </Text>
                </View>
                {bill.needsDeliveryPoint && <Text style={styles.errText}>Estimated total. Add an address using current location to confirm delivery fees.</Text>}
                {!!bill.distanceChargePaise && <Text style={styles.billLabel}>Delivery includes {formatInr(bill.distanceChargePaise)} for distance ({(bill.distanceMeters ?? 0)/1000} km).</Text>}
                {!!bill.itemChargePaise && <Text style={styles.billLabel}>Handling includes {formatInr(bill.itemChargePaise)} for extra units.</Text>}
                {bill.smallCartFeePaise > 0 && (
                  <View style={styles.billRow}>
                    <Text style={styles.billLabel}>Small cart charge</Text>
                    <Text style={styles.billVal}>
                      {formatInr(bill.smallCartFeePaise)}
                    </Text>
                  </View>
                )}
                {bill.tipPaise > 0 && (
                  <View style={styles.billRow}>
                    <Text style={styles.billLabel}>Rider tip</Text>
                    <Text style={styles.billVal}>
                      {formatInr(bill.tipPaise)}
                    </Text>
                  </View>
                )}
                {bill.discountPaise > 0 && (
                  <View style={styles.billRow}>
                    <Text style={[styles.billLabel, { color: "#6554D9" }]}>
                      Coupon ({bill.couponCode})
                    </Text>
                    <Text style={[styles.billVal, { color: "#6554D9" }]}>
                      −{formatInr(bill.discountPaise)}
                    </Text>
                  </View>
                )}
                <View style={[styles.billRow, styles.billTotalRow]}>
                  <Text style={styles.billTotalLabel}>Grand total</Text>
                  <Text style={styles.billTotalLabel}>
                    {formatInr(bill.grandTotalPaise)}
                  </Text>
                </View>
              </View>
            )}

            {!user ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Login to proceed</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoComplete="email"
                  placeholder="Email address"
                  style={styles.input}
                />
                <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
                  <TextInput value={password} onChangeText={setPassword} secureTextEntry={!showPassword}
                    autoComplete="current-password" autoCapitalize="none" autoCorrect={false}
                    placeholder="Password" style={[styles.input,{flex:1,minWidth:0}]} />
                  <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                    onPress={()=>setShowPassword(value=>!value)} style={{padding:12}}>
                    <Text style={styles.linkText}>{showPassword ? "Hide" : "Show"}</Text>
                  </Pressable>
                </View>
                <Pressable
                  onPress={handleLogin}
                  disabled={busy || !email.trim() || !password}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>
                    {busy ? "Signing in..." : "Login"}
                  </Text>
                </Pressable>
                {authError && <Text style={styles.errText}>{authError}</Text>}
              </View>
            ) : (
              <View style={styles.card}>
                <View style={styles.headerRow}>
                  <Text style={styles.cardTitle}>Delivering to</Text>
                  <Pressable onPress={() => {setDeliveryPoint(undefined); setAddingAddr((v) => !v);}}>
                    <Text style={styles.linkText}>
                      {addingAddr ? "Cancel" : "+ Add"}
                    </Text>
                  </Pressable>
                </View>

                {addingAddr || addresses.length === 0 ? (
                  <View style={{ gap: 8 }}>
                    <Pressable onPress={fillAddressFromLocation} disabled={locatingAddress || busy} style={styles.locationBtn}>
                      <Text style={styles.locationBtnText}>{locatingAddress ? "Detecting address…" : "◎ Use current location to fill address"}</Text>
                    </Pressable>
                    <TextInput value={label} onChangeText={setLabel} placeholder="Address label (Home / Work)" style={styles.input} />
                    <TextInput value={line1} onChangeText={setLine1} placeholder="Flat / House / Building / Street" style={styles.input} />
                    <TextInput value={line2} onChangeText={setLine2} placeholder="Area / Locality (optional)" style={styles.input} />
                    <TextInput value={landmark} onChangeText={setLandmark} placeholder="Landmark (optional)" style={styles.input} />
                    <View style={styles.inputRow}>
                      <TextInput value={addrPin} onChangeText={(t) => setAddrPin(t.replace(/\D/g, "").slice(0, 6))} maxLength={6} keyboardType="number-pad" placeholder="6-digit pincode" style={[styles.input, { flex: 1 }]} />
                      <TextInput value={addrCity} onChangeText={setAddrCity} placeholder="City" style={[styles.input, { flex: 1 }]} />
                    </View>
                    {addrError && <Text style={styles.errText}>{addrError}</Text>}
                    <Pressable onPress={handleSaveAddress} disabled={busy || locatingAddress || !line1.trim() || addrPin.length !== 6 || !addrCity.trim()} style={styles.primaryBtn}>
                      <Text style={styles.primaryBtnText}>{busy ? "Saving…" : "Save delivery address"}</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    {addresses.map((addr) => (
                      <View
                        key={addr.id}
                        style={[
                          styles.addrItem,
                          selectedAddressId === addr.id &&
                            styles.addrItemActive,
                        ]}
                      >
                        <View style={styles.headerRow}>
                          <Pressable
                            onPress={() => setSelectedAddressId(addr.id)}
                            style={{ flex: 1 }}
                          >
                            <Text style={styles.addrLabel}>
                              {addr.label} · {addr.pincode}
                            </Text>
                            <Text style={styles.addrLine}>{addr.line1}</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => handleRemoveAddress(addr.id)}
                            disabled={busy}
                          >
                            <Text style={[styles.clearText, busy && { opacity: 0.5 }]}>Delete</Text>
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
                {addrError && <Text style={styles.errText}>{addrError}</Text>}

                <Text style={styles.cardTitle}>Who will receive this order?</Text>
                <TextInput style={{padding:12,borderWidth:1,borderColor:"#ccd5cf",borderRadius:12}} placeholder="Recipient name" maxLength={80} value={recipient.name} onChangeText={setNameForDelivery}/>
                <TextInput style={{padding:12,borderWidth:1,borderColor:"#ccd5cf",borderRadius:12}} placeholder="10-digit mobile number" keyboardType="phone-pad" value={recipient.phone} onChangeText={v=>setPhoneForDelivery(v.replace(/\D/g,"").slice(-10))}/>
                <Text style={[styles.cardTitle, { marginTop: 8 }]}>
                  Payment method
                </Text>
                <View style={styles.walletBox}>
                  <Text style={[styles.addrLabel, { color: "#6554D9", fontWeight: "800" }]}>
                    ✓ Cash on Delivery
                  </Text>
                  <Text style={styles.addrLabel}>
                    To earn your trust, OMINO is starting with Cash on Delivery. Pay only when your order reaches your doorstep.
                  </Text>
                  <Text style={styles.addrLabel}>No online payment required.</Text>
                </View>
                {orderError && <Text style={styles.errText}>{orderError}</Text>}

                <Pressable
                  onPress={handlePlaceOrder}
                  disabled={busy || !selectedAddressId || !bill || bill.needsDeliveryPoint || itemActionBusy}
                  style={styles.checkoutBtn}
                >
                  <Text style={styles.checkoutText}>
                    {busy
                      ? "Placing Order..."
                      : `Place Order · ${formatInr(bill?.grandTotalPaise ?? 0)}`}
                  </Text>
                </Pressable>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#F5F7FD" },
  content: { padding: 14, paddingBottom: 24, gap: 12 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 20, fontWeight: "800", color: "#1F1F1F" },
  clearText: { fontSize: 13, fontWeight: "700", color: "#DC2626" },
  emptyCard: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 32, alignItems: "center" },
  emptyTitle: { marginTop: 10, fontSize: 16, fontWeight: "800", color: "#1F1F1F" },
  emptySub: { marginTop: 4, fontSize: 12, color: "#71717A", textAlign: "center" },
  etaCard: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, flexDirection: "row", alignItems: "center", gap: 12 },
  etaTitle: { fontSize: 14, fontWeight: "800", color: "#1F1F1F" },
  etaSub: { fontSize: 12, color: "#71717A", marginTop: 2 },
  promoBanner: { backgroundColor: "#EFEDFF", borderRadius: 16, padding: 12, borderWidth: 1, borderColor: "#D7D1FF", gap: 8 },
  promoText: { fontSize: 12, fontWeight: "700", color: "#5141C5" },
  savingsPill: { backgroundColor: "#6554D9", color: "#FFFFFF", fontSize: 10, fontWeight: "800", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, overflow: "hidden" },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: "#DCD7FF", overflow: "hidden" },
  progressFill: { height: "100%", backgroundColor: "#6554D9", borderRadius: 3 },
  card: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14, gap: 10, shadowColor: "#1F184C", shadowOpacity: 0.04, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  cardTitle: { fontSize: 14, fontWeight: "800", color: "#1F1F1F" },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  itemIcon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  itemName: { fontSize: 13, fontWeight: "600", color: "#1F1F1F" },
  itemMeta: { fontSize: 12, color: "#71717A" },
  stepper: { flexDirection: "row", alignItems: "center", backgroundColor: "#6554D9", borderRadius: 8 },
  stepBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  stepText: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  qtyText: { color: "#FFFFFF", fontWeight: "800", fontSize: 12, minWidth: 16, textAlign: "center" },
  lineTotal: { fontSize: 13, fontWeight: "700", color: "#1F1F1F", minWidth: 48, textAlign: "right" },
  billRow: { flexDirection: "row", justifyContent: "space-between" },
  billLabel: { fontSize: 12, color: "#52525B" },
  billVal: { fontSize: 12, fontWeight: "600", color: "#1F1F1F" },
  strike: { color: "#A1A1AA", textDecorationLine: "line-through" },
  freeTag: { color: "#6554D9", fontWeight: "800" },
  billTotalRow: { borderTopWidth: 1, borderTopColor: "#F4F4F5", paddingTop: 8, marginTop: 4 },
  billTotalLabel: { fontSize: 14, fontWeight: "800", color: "#1F1F1F" },
  inputRow: { flexDirection: "row", gap: 8 },
  input: { flex: 1, borderWidth: 1, borderColor: "#D4D4D8", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9, fontSize: 14, color: "#14181F", backgroundColor: "#FFFFFF" },
  primaryBtn: { backgroundColor: "#6554D9", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, justifyContent: "center", alignItems: "center" },
  primaryBtnText: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  devOtp: { backgroundColor: "#FEF3C7", color: "#92400E", padding: 8, borderRadius: 8, fontSize: 12, fontWeight: "700" },
  errText: { color: "#DC2626", fontSize: 12, fontWeight: "600" },
  linkText: { color: "#6554D9", fontSize: 13, fontWeight: "800" },
  locationBtn: { backgroundColor: "#EFEDFF", borderRadius: 10, padding: 12, alignItems: "center" },
  locationBtnText: { color: "#5141C5", fontSize: 13, fontWeight: "800" },
  addrItem: { borderWidth: 1, borderColor: "#E4E4E7", borderRadius: 12, padding: 10 },
  addrItemActive: { borderColor: "#6554D9", backgroundColor: "#F7F6FC" },
  addrLabel: { fontSize: 13, fontWeight: "700", color: "#1F1F1F" },
  addrLine: { fontSize: 12, color: "#71717A", marginTop: 2 },
  payChip: { flex: 1, borderWidth: 1, borderColor: "#E4E4E7", borderRadius: 10, paddingVertical: 10, alignItems: "center", backgroundColor: "#FFFFFF" },
  payChipActive: { borderColor: "#6554D9", backgroundColor: "#EFEDFF" },
  payText: { fontSize: 12, fontWeight: "700", color: "#1F1F1F" },
  payGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  payChipGrid: { width: "48%", borderWidth: 1, borderColor: "#E4E4E7", borderRadius: 10, paddingVertical: 10, paddingHorizontal: 8, alignItems: "center" },
  walletBox: { backgroundColor: "#EFEDFF", borderRadius: 12, padding: 12, borderWidth: 1, borderColor: "#D7D1FF", gap: 4 },
  topupBtn: { backgroundColor: "#6554D9", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
  quickPickCard: { width: "48%", flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "#E4E4E7", borderRadius: 12, padding: 8, backgroundColor: "#FFFFFF" },
  checkoutBtn: { marginTop: 6, backgroundColor: "#6554D9", borderRadius: 12, paddingVertical: 14, alignItems: "center" },
  checkoutText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
