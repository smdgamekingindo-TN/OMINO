import { Artwork, Icon } from "@/components/Artwork";
import { LoadingMark } from "@/components/Motion";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import * as Location from "expo-location";
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { discountPercent, formatInr, type Category, type ComboCrate, type Product } from "@omino/shared";
import { ProductCard } from "@/components/ProductCard";
import { OminoTheme } from "@/constants/theme";
import { useOmino } from "@/context/OminoContext";
import { api, mobileStorage } from "@/lib/api";

const SEARCH_HINTS = [
  'Search "paracetamol"',
  'Search "biryani"',
  'Search "milk"',
  'Search "band-aid"',
  'Search "cold coffee"',
  'Search "atta"',
];

const QUICK_PINCODES = ["533001", "560034", "560038", "560095", "560102"];
type QuickFilter = "all" | "under_99" | "high_discount";

const ONE_CLICK_HUBS = [
  { label: "Groceries", slug: "fruits-veg" },
  { label: "Medicines", slug: "medicines-pharmacy" },
  { label: "Hot Food", slug: "hot-food-meals" },
  { label: "Dairy & Bakery", slug: "dairy" },
  { label: "Personal Care", slug: "personal-care" },
  { label: "Home Needs", slug: "cleaning" },
];

const TRUST_ITEMS = [
  { icon: "Zap", title: "10-Min Crate Delivery", sub: "Packed fresh at your nearest OMINO store" },
  { icon: "Snowflake", title: "Cold-Chain Quality", sub: "Temperature-controlled dairy & produce" },
  { icon: "Gift", title: "Free Delivery ₹199+", sub: "Plus extra savings with OMINO50 & FIRST20" },
] as const;

/** Customer home screen — mirrors apps/web Storefront mobile view. */
export default function HomeScreen() {
  const {
    home,
    user,
    orders,
    pincode,
    serviceability,
    loading,
    error,
    retryInit,
    checkPincode,
    notifications,
    unreadCount,
    notificationsError,
    latestToast,
    dismissToast,
    markNotificationRead,
    markAllNotificationsRead,
    addComboCrate,
    reorder,
  } = useOmino();

  const activeOrder =
    orders.find((o) => o.status !== "delivered" && o.status !== "cancelled") ?? null;

  const [hintIdx, setHintIdx] = useState(0);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Product[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [addingComboId, setAddingComboId] = useState<string | null>(null);

  const [pincodeOpen, setPincodeOpen] = useState(false);
  const [pinInput, setPinInput] = useState(pincode);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");

  const [conciergeOpen, setConciergeOpen] = useState(false);
  const [conciergeNote, setConciergeNote] = useState("");
  const [conciergePhone, setConciergePhone] = useState("");
  const [conciergeBusy, setConciergeBusy] = useState(false);
  const [conciergeError, setConciergeError] = useState("");
  const [conciergeSent, setConciergeSent] = useState("");

  async function submitConcierge() {
    if (conciergeBusy) return;
    setConciergeSent("");
    const description = conciergeNote.trim();
    const contactPhone = conciergePhone.trim() || user?.phone || "";
    if (description.length < 3) return setConciergeError("Describe your request in at least 3 characters.");
    if (contactPhone.replace(/\D/g, "").length < 6) return setConciergeError("Enter a phone number for the rider.");
    setConciergeBusy(true);
    setConciergeError("");
    try {
      const { request } = await api.createCustomRequest({ description, contactPhone, pincode });
      if (!request?.id) throw new Error("No confirmation received. Check your requests before retrying.");
      setConciergeSent(request.nearbyRidersCount > 0
        ? "Request saved and available to nearby riders."
        : "Request saved. Waiting for a rider in your area.");
      setConciergeNote("");
    } catch (cause) {
      setConciergeError(cause instanceof Error ? cause.message : "Could not send the request.");
    } finally {
      setConciergeBusy(false);
    }
  }

  const [notifOpen, setNotifOpen] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRetry, setSearchRetry] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setHintIdx((i) => (i + 1) % SEARCH_HINTS.length), 2600);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setPinInput(pincode);
  }, [pincode]);

  useEffect(() => {
    const q = search.trim();
    if (!q) {
      setSearchResults(null);
      setSearchError(null);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.search(q);
        if (active) {
          setSearchResults(res.products);
          setSearchError(null);
        }
      } catch (err) {
        if (active) {
          setSearchResults(null);
          setSearchError(err instanceof Error ? err.message : "Search is temporarily unavailable.");
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, searchRetry]);

  const filteredShelves = useMemo(() => {
    const shelves = home?.shelves ?? [];
    if (quickFilter === "all") return shelves;
    return shelves
      .map((shelf) => ({
        ...shelf,
        products: shelf.products.filter((p) =>
          quickFilter === "under_99"
            ? p.pricePaise <= 9900
            : discountPercent(p.pricePaise, p.mrpPaise) >= 15,
        ),
      }))
      .filter((shelf) => shelf.products.length > 0);
  }, [home, quickFilter]);

  const buyAgainProducts = useMemo(() => {
    if (!home || orders.length === 0) return [];
    const catalogById = new Map<string, Product>();
    for (const shelf of home.shelves) {
      for (const p of shelf.products) catalogById.set(p.id, p);
    }
    const seen = new Map<string, Product>();
    for (const order of orders) {
      for (const item of order.items) {
        const prod = catalogById.get(item.productId);
        if (prod && !seen.has(prod.id)) seen.set(prod.id, prod);
      }
    }
    return Array.from(seen.values()).slice(0, 10);
  }, [home, orders]);

  function openCategory(category: Category | undefined) {
    if (!category) return;
    router.push({ pathname: "/explore", params: { categoryId: category.id } });
  }

  async function handleAddCombo(crate: ComboCrate) {
    if (addingComboId) return;
    setAddingComboId(crate.id);
    try {
      await addComboCrate(crate);
      Alert.alert("Added to cart", `${crate.title} was added to your cart.`);
    } catch (err) {
      Alert.alert("Unable to add all items", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setAddingComboId(null);
    }
  }

  async function applyPincode(nextPin: string) {
    const clean = nextPin.replace(/\D/g, "").slice(0, 6);
    setPinInput(clean);
    if (clean.length !== 6) {
      setLocationMessage("Enter a valid 6-digit pincode.");
      return;
    }
    try {
      const res = await checkPincode(clean);
      if (res.serviceable) {
        setLocationMessage("");
        setPincodeOpen(false);
      } else {
        setLocationMessage(res.message || `OMINO is not serving ${clean} yet.`);
      }
    } catch (err) {
      setLocationMessage(err instanceof Error ? err.message : "Could not check this pincode.");
    }
  }

  async function useCurrentLocation() {
    setLocating(true);
    setLocationMessage("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setLocationMessage("Location permission denied. Enter your pincode manually.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [place] = await Location.reverseGeocodeAsync({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      });
      const detectedPin = place?.postalCode?.replace(/\D/g, "").slice(0, 6) ?? "";
      if (detectedPin.length !== 6) {
        setLocationMessage("Couldn't detect a 6-digit pincode. Please enter it manually.");
        return;
      }
      await applyPincode(detectedPin);
    } catch (err) {
      setLocationMessage(err instanceof Error ? err.message : "Unable to detect your location.");
    } finally {
      setLocating(false);
    }
  }

  const hasSearch = !!search.trim();

  return (
    <SafeAreaView edges={["top"]} style={styles.safe}>
      {/* WebHeader (mobile view) */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.brandRow}>
            <View style={styles.logoMark}>
              <Text style={styles.logoMarkText}>O</Text>
            </View>
            <View>
              <Text style={styles.brandName}>OMINO</Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <Pressable onPress={() => setPincodeOpen(true)} style={styles.cityBtn}>
              <Text style={styles.cityName}>{serviceability?.city ?? "Delivery location"}</Text>
              <Text style={styles.citySub} numberOfLines={1}>
                {pincode} · {home?.storeName ?? "OMINO"}
              </Text>
            </Pressable>
            <Pressable onPress={() => setNotifOpen(true)} style={styles.notificationButton} accessibilityRole="button" accessibilityLabel="Notifications">
              <Icon name="Bell" size={18} />
              {unreadCount > 0 && (
                <View style={styles.notificationBadge}>
                  <Text style={styles.notificationBadgeText}>{unreadCount > 99 ? "99+" : unreadCount}</Text>
                </View>
              )}
            </Pressable>
            <Pressable onPress={() => router.push("/orders")} style={styles.loginBtn}>
              <Text style={styles.loginBtnText} numberOfLines={1}>{user || mobileStorage.getToken() ? "Account" : "Login"}</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.searchWrap}>
          <View style={styles.searchIcon}><Icon name="Search" size={16} color="#71717A" /></View>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={SEARCH_HINTS[hintIdx]}
            placeholderTextColor="#A1A1AA"
            style={styles.searchInput}
            returnKeyType="search"
          />
        </View>
      </View>

      {latestToast && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void markNotificationRead(latestToast.id).catch((err) =>
              Alert.alert("Could not update notification", err instanceof Error ? err.message : "Please try again."),
            );
            dismissToast();
            if (latestToast.orderId) router.push("/orders");
          }}
          style={styles.toastBanner}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.toastTitle}>{latestToast.title}</Text>
            <Text style={styles.toastBody}>{latestToast.body}</Text>
          </View>
          <Pressable onPress={dismissToast} accessibilityLabel="Dismiss notification">
            <Text style={styles.toastClose}>✕</Text>
          </Pressable>
        </Pressable>
      )}

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {activeOrder && (
          <Pressable onPress={() => router.push("/orders")} style={styles.liveOrderBanner}>
            <View style={styles.liveOrderLeft}>
              <View style={styles.liveDot} />
              <Icon name="Bike" size={20} />
              <View style={{ flex: 1 }}>
                <Text style={styles.liveOrderLabel}>
                  LIVE ORDER · {activeOrder.status.replaceAll("_", " ")}
                </Text>
                <Text style={styles.liveOrderTitle}>
                  Order #{activeOrder.id.slice(0, 8)} arriving in {activeOrder.etaMinutes} mins
                </Text>
              </View>
            </View>
            <Text style={styles.liveOrderCta}>Track →</Text>
          </Pressable>
        )}

        {serviceability && !serviceability.serviceable && (
          <View style={styles.warnBox}>
            <Text style={styles.warnText}>
              <Text style={{ fontWeight: "800" }}>{serviceability.pincode}:</Text> {serviceability.message}
            </Text>
            <Pressable onPress={() => setPincodeOpen(true)} style={styles.warnBtn}>
              <Text style={styles.warnBtnText}>Switch pincode</Text>
            </Pressable>
          </View>
        )}

        {hasSearch ? (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>
                {searching ? "Searching..." : `Showing results for "${search.trim()}" (${searchResults?.length ?? 0})`}
              </Text>
              <Pressable onPress={() => setSearch("")}>
                <Text style={styles.linkText}>Clear search</Text>
              </Pressable>
            </View>
            {searchError ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorTitle}>Search couldn&apos;t be completed</Text>
                <Text style={styles.errorSub}>{searchError}</Text>
                <Pressable onPress={() => setSearchRetry((value) => value + 1)} style={styles.errorBtn}>
                  <Text style={styles.errorBtnText}>Retry search</Text>
                </Pressable>
              </View>
            ) : searchResults !== null && searchResults.length === 0 && !searching ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  No products matched your search. Try “milk”, “atta”, or “paneer”.
                </Text>
              </View>
            ) : (
              <View style={styles.grid}>
                {(searchResults ?? []).map((product) => (
                  <ProductCard key={product.id} product={product} compact />
                ))}
              </View>
            )}
          </View>
        ) : loading ? (
          <>
          <LoadingMark label="Finding essentials nearby…" />
          <View style={styles.grid}>
            {Array.from({ length: 6 }).map((_, i) => (
              <View key={i} style={styles.skeleton} />
            ))}
          </View>
          </>
        ) : error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorTitle}>{error}</Text>
            <Text style={styles.errorSub}>Check your internet connection and retry.</Text>
            <Pressable onPress={() => void retryInit()} style={styles.errorBtn}>
              <Text style={styles.errorBtnText}>Retry Connection</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {/* Hero banner (web Storefront hero) */}
            <View style={styles.hero}>
              <View style={styles.heroGlow} />
              <View style={styles.heroBadge}>
                <Text style={styles.heroBadgeText}>
                  <Icon name="Zap" color={OminoTheme.lavender} size={12} /> ONE CLICK · MANY SOLUTIONS · {home?.storeName ?? "OMINO"}
                </Text>
              </View>
              <Text style={styles.heroTitle}>
                Groceries, Medicines, Hot Food &amp; More in 10 mins
              </Text>
              <Text style={styles.heroSub}>
                One call or one click for everything you need — fresh farm groceries, urgent
                pharmacy care, hot meals &amp; daily essentials.
              </Text>
              <View style={styles.heroButtons}>
                <Pressable
                  onPress={() =>
                    openCategory(home?.categories.find((c) => c.slug === "medicines-pharmacy"))
                  }
                  style={styles.heroBtnLight}
                >
                  <Text style={styles.heroBtnGreenText}><Icon name="Pill" size={12} /> Medicines</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    openCategory(home?.categories.find((c) => c.slug === "hot-food-meals"))
                  }
                  style={styles.heroBtnLight}
                >
                  <Text style={styles.heroBtnDarkText}><Icon name="Utensils" size={12} /> Hot Food</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setConciergeSent("");
                    setConciergeOpen(true);
                  }}
                  style={styles.heroBtnDark}
                >
                  <Text style={styles.heroBtnDarkOnDarkText}><Icon name="Phone" color="#fff" /> 1-Call Concierge</Text>
                </Pressable>
              </View>
            </View>

            {/* One-Click Solutions strip */}
            <View style={styles.solutionsCard}>
              <Text style={styles.solutionsLabel}>ONE CLICK SOLUTIONS:</Text>
              <View style={styles.chipsWrap}>
                {ONE_CLICK_HUBS.map((hub) => (
                  <Pressable
                    key={hub.slug}
                    onPress={() => openCategory(home?.categories.find((c) => c.slug === hub.slug))}
                    style={styles.solutionChip}
                  >
                    <Text style={styles.solutionChipText}>{hub.label}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => router.push("/request")} style={styles.customRequestBtn}>
                  <Text style={styles.customRequestText}><Icon name="Zap" color={OminoTheme.lavender} /> Custom Request</Text>
                </Pressable>
              </View>
            </View>

            {/* Banners */}
            {home?.banners && home.banners.length > 0 && (
              <View style={styles.section}>
                {home.banners.map((banner, idx) => {
                  const targetSlugs = ["medicines-pharmacy", "hot-food-meals", "fruits-veg"];
                  const targetCat = home.categories.find((c) => c.slug === targetSlugs[idx]);
                  return (
                    <Pressable
                      key={banner.id}
                      onPress={() => openCategory(targetCat)}
                      style={[styles.bannerCard, { backgroundColor: banner.tint }]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.bannerTitle}>{banner.title}</Text>
                        <Text style={styles.bannerSub}>{banner.subtitle}</Text>
                      </View>
                      <Artwork item={banner} size={58} banner />
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* Shop by category */}
            {home?.categories && (
              <View style={styles.categoryCard}>
                <Text style={styles.cardHeading}>Shop by category</Text>
                <View style={styles.categoryGrid}>
                  {home.categories.map((cat) => (
                    <Pressable key={cat.id} onPress={() => openCategory(cat)} style={styles.categoryItem}>
                      <View style={[styles.categoryIcon, { backgroundColor: cat.tint }]}>
                        <Artwork item={cat} size={48} />
                      </View>
                      <Text numberOfLines={2} style={styles.categoryName}>
                        {cat.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {/* Trust strip */}
            <View style={styles.section}>
              {TRUST_ITEMS.map((item) => (
                <View key={item.title} style={styles.trustCard}>
                  <View style={styles.trustIconBox}>
                    <Icon name={item.icon} size={19} color="#0C831F" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.trustTitle}>{item.title}</Text>
                    <Text style={styles.trustSub}>{item.sub}</Text>
                  </View>
                </View>
              ))}
            </View>

            {/* Curated Combo Crates */}
            {home?.combos && home.combos.length > 0 && quickFilter === "all" && (
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionTitle}>Curated Combo Crates</Text>
                  <View style={styles.saveBadge}>
                    <Text style={styles.saveBadgeText}>Save 15% on bundles</Text>
                  </View>
                </View>
                {home.combos.map((crate) => (
                  <View key={crate.id} style={styles.comboCard}>
                    <View style={styles.comboTop}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.comboTitle}>{crate.title}</Text>
                        <Text style={styles.comboSub}>{crate.subtitle}</Text>
                      </View>
                      <View style={[styles.comboArtworkBox, { backgroundColor: crate.tint }]}>
                        <Artwork item={crate} size={36} />
                      </View>
                    </View>
                    <View style={styles.comboItems}>
                      {crate.items.map((item) => (
                        <View key={item.productId} style={styles.comboItemChip}>
                          <Text style={styles.comboItemText}>
                            <Artwork item={item} size={15} /> {item.name}
                          </Text>
                        </View>
                      ))}
                    </View>
                    <View style={styles.comboFooter}>
                      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                        <Text style={styles.comboPrice}>{formatInr(crate.bundlePricePaise)}</Text>
                        <Text style={styles.comboMrp}>{formatInr(crate.mrpPaise)}</Text>
                      </View>
                      <Pressable
                        onPress={() => void handleAddCombo(crate)}
                        disabled={addingComboId !== null}
                        style={[styles.comboBtn, addingComboId !== null && { opacity: 0.55 }]}
                      >
                        <Text style={styles.comboBtnText}>
                          {addingComboId === crate.id ? "Adding..." : "+ Add Crate"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* Buy it again */}
            {buyAgainProducts.length > 0 && quickFilter === "all" && (
              <View style={styles.section}>
                {orders[0] && (
                  <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                    <Pressable
                      onPress={async () => {
                        try {
                          await reorder(orders[0]);
                          router.push("/cart");
                        } catch (err) {
                          Alert.alert("Reorder failed", err instanceof Error ? err.message : "Please try again.");
                        }
                      }}
                      style={styles.repeatBtn}
                    >
                      <Text style={styles.repeatBtnText}>↻ Repeat last order</Text>
                    </Pressable>
                  </View>
                )}
                <View style={styles.shelfHeaderRow}>
                  <Text style={styles.shelfTitle}>Buy it again</Text>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfRow}>
                  {buyAgainProducts.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </ScrollView>
              </View>
            )}

            {/* Quick filters */}
            <View style={styles.filterRow}>
              {(
                [
                  { id: "all", label: "All Shelves" },
                  { id: "under_99", label: "Under ₹99" },
                  { id: "high_discount", label: "15%+ Off" },
                ] as const
              ).map((chip) => {
                const active = quickFilter === chip.id;
                return (
                  <Pressable
                    key={chip.id}
                    onPress={() => setQuickFilter(chip.id)}
                    style={[styles.filterChip, active && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Shelves */}
            {filteredShelves.map((shelf) => (
              <View key={shelf.id} style={styles.section}>
                <View style={styles.shelfHeaderRow}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap", flex: 1 }}>
                    <Text style={styles.shelfTitle}>{shelf.title}</Text>
                    {shelf.id === "deals" && (
                      <View style={styles.dealBadge}>
                        <Text style={styles.dealBadgeText}><Icon name="Zap" color="#92400E" size={11} /> FLASH</Text>
                      </View>
                    )}
                  </View>
                  {shelf.categoryId && (
                    <Pressable
                      onPress={() =>
                        router.push({ pathname: "/explore", params: { categoryId: shelf.categoryId } })
                      }
                    >
                      <Text style={styles.seeAll}>see all</Text>
                    </Pressable>
                  )}
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfRow}>
                  {shelf.products.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </ScrollView>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      {/* Customer notifications */}
      <Modal visible={notifOpen} transparent animationType="slide" onRequestClose={() => setNotifOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismissArea} onPress={() => setNotifOpen(false)} />
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Notifications</Text>
              <View style={styles.notificationActions}>
                {unreadCount > 0 && (
                  <Pressable onPress={() => void markAllNotificationsRead().catch((err) =>
                    Alert.alert("Could not update notifications", err instanceof Error ? err.message : "Please try again."),
                  )}>
                    <Text style={styles.seeAll}>Mark all read</Text>
                  </Pressable>
                )}
                <Pressable onPress={() => setNotifOpen(false)} accessibilityLabel="Close notifications">
                  <Text style={styles.modalClose}>✕</Text>
                </Pressable>
              </View>
            </View>
            <ScrollView style={styles.notificationList}>
              {!!notificationsError && <Text style={styles.notificationError}>{notificationsError}</Text>}
              {notifications.length === 0 ? (
                <Text style={styles.notificationEmpty}>No notifications yet. Place an order to get live alerts!</Text>
              ) : notifications.map((notification) => (
                <Pressable
                  key={notification.id}
                  onPress={() => {
                    void markNotificationRead(notification.id).catch((err) =>
                      Alert.alert("Could not mark notification as read", err instanceof Error ? err.message : "Please try again."),
                    );
                    if (notification.orderId) {
                      setNotifOpen(false);
                      router.push("/orders");
                    }
                  }}
                  style={[styles.notificationRow, !notification.isRead && styles.notificationRowUnread]}
                >
                  <Text style={styles.notificationTitle}>{notification.title}</Text>
                  <Text style={styles.notificationBody}>{notification.body}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Delivery location sheet */}
      <Modal visible={pincodeOpen} transparent animationType="slide" onRequestClose={() => setPincodeOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable style={{ flex: 1 }} onPress={() => setPincodeOpen(false)} />
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Delivery location</Text>
              <Pressable onPress={() => setPincodeOpen(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </Pressable>
            </View>
            <View style={styles.pinInfoBox}>
              <Text style={styles.pinInfoCity}>{serviceability?.city ?? "Delivery location"}</Text>
              <Text style={styles.pinInfoPin}>{pincode}</Text>
              <Text style={styles.pinInfoText}>
                {serviceability?.serviceable
                  ? "OMINO delivery is available in this area."
                  : "OMINO is preparing delivery for this area."}
              </Text>
            </View>
            <Pressable onPress={useCurrentLocation} disabled={locating} style={styles.locationBtn}>
              <Text style={styles.locationBtnText}>
                {locating ? "Detecting your location…" : "◎ Use my current location"}
              </Text>
            </Pressable>
            {!!locationMessage && <Text style={styles.locationMessage}>{locationMessage}</Text>}
            <View style={styles.pinRow}>
              <TextInput
                value={pinInput}
                onChangeText={(t) => setPinInput(t.replace(/\D/g, "").slice(0, 6))}
                maxLength={6}
                keyboardType="number-pad"
                placeholder="6-digit pincode"
                placeholderTextColor="#A1A1AA"
                style={styles.pinInput}
              />
              <Pressable onPress={() => void applyPincode(pinInput)} style={styles.pinBtn}>
                <Text style={styles.pinBtnText}>Apply</Text>
              </Pressable>
            </View>
            <View style={styles.pinChips}>
              {QUICK_PINCODES.map((p) => (
                <Pressable
                  key={p}
                  onPress={() => void applyPincode(p)}
                  style={[styles.pinChip, p === pincode && styles.pinChipActive]}
                >
                  <Text style={[styles.pinChipText, p === pincode && styles.pinChipTextActive]}>{p}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* 1-Call Concierge modal */}
      <Modal visible={conciergeOpen} transparent animationType="fade" onRequestClose={() => setConciergeOpen(false)}>
        <View style={styles.conciergeBackdrop}>
          <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets style={{ flexGrow: 0, width: "100%", maxWidth: 440 }} contentContainerStyle={styles.conciergeCard}>
            <View style={styles.modalHeader}>
              <View style={styles.conciergeBadge}>
                <Text style={styles.conciergeBadgeText}><Icon name="Sparkles" size={12} /> ONE CALL · MANY SOLUTIONS</Text>
              </View>
              <Pressable onPress={() => setConciergeOpen(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </Pressable>
            </View>
            <Text style={styles.conciergeTitle}>OMINO 1-Call &amp; Custom Concierge</Text>
            <Text style={styles.conciergeText}>
              Need medicines, hot meals, groceries, or urgent errands together? Call our 10-min desk
              or type your list below.
            </Text>
            <Pressable
              onPress={() => Linking.openURL("tel:+918045680100").catch(() => undefined)}
              style={styles.conciergeCallBtn}
            >
              <Text style={styles.conciergeCallText}><Icon name="Phone" color="#fff" /> Call OMINO Express (+91 80 4568 0100)</Text>
            </Pressable>
            <View style={styles.conciergeDivider} />
            <Text style={styles.conciergeLabel}>Or send a 1-click custom request:</Text>
            <TextInput
              value={conciergePhone || user?.phone || ""} onChangeText={setConciergePhone}
              accessibilityLabel="Rider contact phone" keyboardType="phone-pad" maxLength={20}
              placeholder="Phone for rider" placeholderTextColor="#706D83" editable={!conciergeBusy}
              style={[styles.conciergeInput, { minHeight: 44, height: 44 }]}
            />
            <TextInput
              value={conciergeNote} maxLength={500} editable={!conciergeBusy}
              onChangeText={text => { setConciergeNote(text); setConciergeSent(""); }}
              multiline
              placeholder="e.g. Dolo 650 + 1L Nandini Milk + Veg Biryani Bowl"
              placeholderTextColor="#A1A1AA"
              style={styles.conciergeInput}
            />
            <Pressable
              accessibilityRole="button" disabled={conciergeBusy} onPress={submitConcierge}
              style={styles.conciergeSendBtn}
            >
              <Text style={styles.conciergeSendText}>{conciergeBusy ? "Sending…" : "Send request"}</Text>
            </Pressable>
            {!!conciergeError && <Text accessibilityRole="alert" style={{ color: "#ad203e" }}>{conciergeError}</Text>}
            {!!conciergeSent && (
              <Text style={styles.conciergeSuccess}>
                {conciergeSent}
              </Text>
            )}
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: OminoTheme.surface },
  header: {
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#EEEEEE",
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 10,
  },
  headerTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  logoMark: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: OminoTheme.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  logoMarkText: { color: "#FFFFFF", fontSize: 17, fontWeight: "900" },
  brandName: { fontSize: 20, fontWeight: "900", letterSpacing: -0.5, color: OminoTheme.primary },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  cityBtn: { alignItems: "flex-end" },
  cityName: { fontSize: 12, fontWeight: "800", color: OminoTheme.title },
  citySub: { fontSize: 10, color: "#666666", maxWidth: 120 },
  loginBtn: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 92,
  },
  loginBtnText: { fontSize: 12, fontWeight: "700", color: OminoTheme.title },
  searchWrap: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
  },
  searchIcon: { position: "absolute", left: 12, zIndex: 1 },
  searchInput: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E8E8E8",
    backgroundColor: "#F8F8F8",
    paddingLeft: 36,
    paddingRight: 14,
    paddingVertical: 9,
    fontSize: 14,
    color: OminoTheme.title,
  },
  scrollContent: {
    backgroundColor: OminoTheme.page,
    paddingHorizontal: 14,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 20,
  },
  section: { gap: 12 },
  liveOrderBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: OminoTheme.primaryBorder,
    backgroundColor: "#F3F1FF",
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  liveOrderLeft: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  liveDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: OminoTheme.primary },
  liveOrderLabel: { fontSize: 10, fontWeight: "800", letterSpacing: 0.5, color: OminoTheme.primary },
  liveOrderTitle: { fontSize: 13, fontWeight: "700", color: OminoTheme.title, marginTop: 2 },
  liveOrderCta: { fontSize: 12, fontWeight: "800", color: OminoTheme.primary },
  warnBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#FCD34D",
    backgroundColor: "#FFFBEB",
    padding: 12,
    gap: 8,
  },
  warnText: { fontSize: 13, color: "#92400E" },
  warnBtn: { alignSelf: "flex-start", borderRadius: 8, backgroundColor: "#78350F", paddingHorizontal: 12, paddingVertical: 6 },
  warnBtnText: { fontSize: 12, fontWeight: "700", color: "#FFFFFF" },

  hero: {
    overflow: "hidden",
    borderRadius: 16,
    backgroundColor: "#0C831F",
    padding: 24,
    gap: 8,
  },
  heroGlow: {
    position: "absolute",
    right: -40,
    top: -40,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: "#23A838",
    opacity: 0.55,
  },
  heroBadge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    backgroundColor: OminoTheme.midnight,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  heroBadgeText: { fontSize: 10, fontWeight: "900", letterSpacing: 0.5, color: OminoTheme.lavender },
  heroTitle: { fontSize: 24, lineHeight: 30, fontWeight: "900", letterSpacing: -0.3, color: "#FFFFFF", marginTop: 4 },
  heroSub: { fontSize: 13, lineHeight: 19, color: "rgba(255,255,255,0.9)" },
  heroButtons: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
  heroBtnLight: { borderRadius: 12, backgroundColor: "#FFFFFF", paddingHorizontal: 14, paddingVertical: 9 },
  heroBtnDark: { borderRadius: 12, backgroundColor: OminoTheme.midnight, paddingHorizontal: 14, paddingVertical: 9 },
  heroBtnGreenText: { fontSize: 12, fontWeight: "800", color: OminoTheme.primary },
  heroBtnDarkText: { fontSize: 12, fontWeight: "800", color: OminoTheme.ink },
  heroBtnDarkOnDarkText: { fontSize: 12, fontWeight: "800", color: "#FFFFFF" },

  solutionsCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E7ECF0",
    backgroundColor: "#FFFFFF",
    padding: 12,
    gap: 8,
  },
  solutionsLabel: { fontSize: 11, fontWeight: "900", letterSpacing: 0.6, color: OminoTheme.primary, paddingHorizontal: 4 },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  solutionChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#E7ECF0",
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  solutionChipText: { fontSize: 12, fontWeight: "700", color: OminoTheme.ink },
  customRequestBtn: {
    borderRadius: 999,
    backgroundColor: OminoTheme.midnight,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  customRequestText: { fontSize: 12, fontWeight: "800", color: OminoTheme.lavender },

  bannerCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 16,
    padding: 20,
    gap: 12,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  bannerTitle: { fontSize: 16, fontWeight: "800", color: "#FFFFFF" },
  bannerSub: { fontSize: 12, color: "rgba(255,255,255,0.86)", marginTop: 2 },

  categoryCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E7ECF0",
    backgroundColor: "#FFFFFF",
    padding: 16,
    gap: 12,
  },
  cardHeading: { fontSize: 16, fontWeight: "800", color: OminoTheme.ink },
  categoryGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  categoryItem: { width: "21.5%", alignItems: "center", gap: 6 },
  categoryIcon: {
    width: "100%",
    height: 58,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.04)",
    alignItems: "center",
    justifyContent: "center",
  },
  categoryName: { fontSize: 11, fontWeight: "700", color: OminoTheme.ink, textAlign: "center" },

  trustCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E7ECF0",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  trustIconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: OminoTheme.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  trustTitle: { fontSize: 12, fontWeight: "800", color: OminoTheme.ink },
  trustSub: { fontSize: 11, color: OminoTheme.mutedSoft, marginTop: 1 },

  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  sectionTitle: { fontSize: 17, fontWeight: "800", color: OminoTheme.title, flexShrink: 1 },
  linkText: { fontSize: 12, fontWeight: "800", color: OminoTheme.primary },
  saveBadge: { borderRadius: 999, backgroundColor: OminoTheme.primarySoft, paddingHorizontal: 10, paddingVertical: 4 },
  saveBadgeText: { fontSize: 11, fontWeight: "800", color: OminoTheme.primary },

  comboCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E7ECF0",
    backgroundColor: "#FFFFFF",
    padding: 16,
    gap: 10,
  },
  comboTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  comboTitle: { fontSize: 14, fontWeight: "800", color: OminoTheme.ink },
  comboSub: { fontSize: 12, color: OminoTheme.mutedSoft, marginTop: 2 },
  comboArtworkBox: { width: 48, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  comboItems: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  comboItemChip: { borderRadius: 6, backgroundColor: "#F6F8FA", paddingHorizontal: 8, paddingVertical: 2 },
  comboItemText: { fontSize: 10, fontWeight: "600", color: OminoTheme.mutedSoft },
  comboFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#F4F4F5",
    paddingTop: 12,
    marginTop: 2,
  },
  comboPrice: { fontSize: 14, fontWeight: "800", color: OminoTheme.ink },
  comboMrp: { fontSize: 12, color: "#A1A1AA", textDecorationLine: "line-through" },
  comboBtn: { borderRadius: 12, backgroundColor: OminoTheme.primary, paddingHorizontal: 16, paddingVertical: 7 },
  comboBtnText: { fontSize: 12, fontWeight: "800", color: "#FFFFFF" },

  repeatBtn: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: OminoTheme.primary,
    backgroundColor: OminoTheme.primarySoft,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  repeatBtnText: { fontSize: 12, fontWeight: "800", color: OminoTheme.primary },

  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  filterChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#E7ECF0",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  filterChipActive: { borderColor: OminoTheme.primary, backgroundColor: OminoTheme.primary },
  filterChipText: { fontSize: 12, fontWeight: "800", color: OminoTheme.mutedSoft },
  filterChipTextActive: { color: "#FFFFFF" },

  shelfHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  shelfTitle: { fontSize: 18, fontWeight: "800", color: OminoTheme.title },
  dealBadge: { borderRadius: 999, backgroundColor: "#FEF3C7", paddingHorizontal: 10, paddingVertical: 3 },
  dealBadgeText: { fontSize: 10, fontWeight: "800", color: "#92400E" },
  seeAll: { fontSize: 13, fontWeight: "700", color: OminoTheme.primary },
  shelfRow: { gap: 12, paddingBottom: 4 },

  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  skeleton: { width: "48%", height: 224, borderRadius: 16, backgroundColor: "#ECEDF2" },
  emptyBox: { borderRadius: 16, borderWidth: 1, borderColor: "#E4E4E7", backgroundColor: "#FAFAFA", padding: 32 },
  emptyText: { fontSize: 13, color: OminoTheme.zinc, textAlign: "center" },
  errorBox: { borderRadius: 16, borderWidth: 1, borderColor: "#FECACA", backgroundColor: "#FEF2F2", padding: 24, alignItems: "center" },
  errorTitle: { fontSize: 15, fontWeight: "800", color: "#991B1B", textAlign: "center" },
  errorSub: { fontSize: 12, color: "#DC2626", textAlign: "center", marginTop: 4 },
  errorBtn: { borderRadius: 12, backgroundColor: OminoTheme.primary, paddingHorizontal: 20, paddingVertical: 8, marginTop: 14 },
  errorBtnText: { fontSize: 12, fontWeight: "800", color: "#FFFFFF" },

  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  modalDismissArea: { flex: 1 },
  notificationButton: { width: 36, height: 36, borderRadius: 11, borderWidth: 1, borderColor: "#E4E4E7", alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  notificationBadge: { position: "absolute", top: -5, right: -5, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 3, alignItems: "center", justifyContent: "center", backgroundColor: "#DC2626" },
  notificationBadgeText: { color: "#FFFFFF", fontSize: 9, fontWeight: "900" },
  toastBanner: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 12, marginTop: 8, borderRadius: 12, padding: 12, backgroundColor: OminoTheme.midnight },
  toastTitle: { color: OminoTheme.lavender, fontSize: 12, fontWeight: "800" },
  toastBody: { color: "#FFFFFF", fontSize: 11, marginTop: 2 },
  toastClose: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", padding: 4 },
  notificationActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  notificationList: { maxHeight: 380, marginTop: 10 },
  notificationError: { color: "#B42318", paddingVertical: 8, fontSize: 12 },
  notificationEmpty: { color: OminoTheme.mutedSoft, paddingVertical: 24, textAlign: "center", fontSize: 12 },
  notificationRow: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: "#E7ECF0", marginBottom: 8 },
  notificationRowUnread: { backgroundColor: OminoTheme.primarySoft, borderColor: OminoTheme.primaryBorder },
  notificationTitle: { fontSize: 13, fontWeight: "800", color: OminoTheme.ink },
  notificationBody: { fontSize: 12, color: OminoTheme.mutedSoft, marginTop: 2 },
  modalSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    gap: 12,
  },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { fontSize: 17, fontWeight: "800", color: OminoTheme.ink },
  modalClose: { fontSize: 14, fontWeight: "700", color: OminoTheme.zinc, paddingHorizontal: 6 },
  pinInfoBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: OminoTheme.primaryBorder,
    backgroundColor: OminoTheme.primarySoft,
    padding: 16,
  },
  pinInfoCity: { fontSize: 13, fontWeight: "800", color: OminoTheme.primary },
  pinInfoPin: { fontSize: 22, fontWeight: "900", letterSpacing: 1, color: OminoTheme.ink, marginTop: 4 },
  pinInfoText: { fontSize: 12, color: OminoTheme.mutedSoft, marginTop: 6 },
  locationBtn: { borderRadius: 12, backgroundColor: OminoTheme.primarySoft, padding: 12, alignItems: "center" },
  locationBtnText: { fontSize: 13, fontWeight: "800", color: OminoTheme.primaryStrong },
  locationMessage: { fontSize: 12, color: OminoTheme.mutedSoft },
  pinRow: { flexDirection: "row", gap: 8 },
  pinInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#D4D4D8",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: OminoTheme.ink,
  },
  pinBtn: { borderRadius: 10, backgroundColor: OminoTheme.primary, paddingHorizontal: 16, justifyContent: "center" },
  pinBtnText: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  pinChips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pinChip: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    backgroundColor: "#F4F4F5",
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pinChipActive: { borderColor: OminoTheme.primary, backgroundColor: OminoTheme.primarySoft },
  pinChipText: { fontSize: 12, fontWeight: "600", color: "#3F3F46" },
  pinChipTextActive: { color: OminoTheme.primary },

  conciergeBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  conciergeCard: {
    width: "100%",
    maxWidth: 440,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E7ECF0",
    backgroundColor: "#FFFFFF",
    padding: 20,
    gap: 10,
  },
  conciergeBadge: { borderRadius: 999, backgroundColor: OminoTheme.primarySoft, paddingHorizontal: 10, paddingVertical: 4 },
  conciergeBadgeText: { fontSize: 10, fontWeight: "900", color: OminoTheme.primary },
  conciergeTitle: { fontSize: 18, fontWeight: "900", color: OminoTheme.ink },
  conciergeText: { fontSize: 12, lineHeight: 18, color: OminoTheme.mutedSoft },
  conciergeCallBtn: { borderRadius: 12, backgroundColor: OminoTheme.primary, paddingVertical: 12, alignItems: "center" },
  conciergeCallText: { fontSize: 13, fontWeight: "800", color: "#FFFFFF" },
  conciergeDivider: { height: 1, backgroundColor: "#F4F4F5", marginVertical: 4 },
  conciergeLabel: { fontSize: 12, fontWeight: "700", color: OminoTheme.ink },
  conciergeInput: {
    minHeight: 76,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    padding: 10,
    fontSize: 13,
    textAlignVertical: "top",
    color: OminoTheme.ink,
  },
  conciergeSendBtn: { borderRadius: 12, backgroundColor: OminoTheme.midnight, paddingVertical: 11, alignItems: "center" },
  conciergeSendText: { fontSize: 12, fontWeight: "900", color: "#FFFFFF" },
  conciergeSuccess: {
    borderRadius: 12,
    backgroundColor: OminoTheme.primarySoft,
    padding: 10,
    fontSize: 12,
    fontWeight: "700",
    color: OminoTheme.primaryStrong,
  },
});
