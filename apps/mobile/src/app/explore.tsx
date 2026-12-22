import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { discountPercent, type Category, type Product } from "@omino/shared";
import { ProductCard } from "@/components/ProductCard";
import { OminoTheme } from "@/constants/theme";
import { useOmino } from "@/context/OminoContext";
import { api } from "@/lib/api";

type SortMode = "relevance" | "price_asc" | "price_desc" | "discount";

const SORT_OPTIONS: { id: SortMode; label: string }[] = [
  { id: "relevance", label: "Relevance" },
  { id: "price_asc", label: "Price: Low to High" },
  { id: "price_desc", label: "Price: High to Low" },
  { id: "discount", label: "Discount: High to Low" },
];

/** Browse screen — mirrors apps/web/src/app/categories/page.tsx in mobile view. */
export default function BrowseScreen() {
  const { home, loading, pincode, serviceability } = useOmino();
  const params = useLocalSearchParams<{ categoryId?: string }>();
  const [query, setQuery] = useState("");
  const [selectedParent, setSelectedParent] = useState<Category | null>(null);
  const [selectedCatId, setSelectedCatId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [sortMode, setSortMode] = useState<SortMode>("relevance");
  const [sortOpen, setSortOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [searchProducts, setSearchProducts] = useState<Product[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRetry, setSearchRetry] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!params.categoryId) return;
    setQuery("");
    setSelectedCatId(params.categoryId);
    const parent = home?.categories.find(
      (c) => c.id === params.categoryId || c.children?.some((s) => s.id === params.categoryId),
    );
    if (parent) setSelectedParent(parent);
  }, [params.categoryId, home]);

  useEffect(() => {
    if (!selectedCatId && home?.categories.length) {
      setSelectedParent(home.categories[0]);
      setSelectedCatId(home.categories[0].id);
    }
  }, [home, selectedCatId]);

  useEffect(() => {
    if (!selectedCatId) return;
    let active = true;
    setBusy(true);
    setLoadError(null);
    api
      .categoryProducts(selectedCatId)
      .then((res) => {
        if (active) setProducts(res.products);
      })
      .catch(() => {
        if (!active) return;
        setProducts([]);
        setLoadError("Couldn't load this category. Check your connection and try again.");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCatId]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setSearchProducts([]);
      setSearchError(null);
      setSearchBusy(false);
      return;
    }
    let active = true;
    setSearchBusy(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.search(q);
        if (active) {
          setSearchProducts(res.products);
          setSearchError(null);
        }
      } catch (err) {
        if (active) {
          setSearchProducts([]);
          setSearchError(err instanceof Error ? err.message : "Search is temporarily unavailable.");
        }
      } finally {
        if (active) setSearchBusy(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, searchRetry]);

  const sortedProducts = useMemo(() => {
    const list = [...products];
    if (sortMode === "price_asc") list.sort((a, b) => a.pricePaise - b.pricePaise);
    else if (sortMode === "price_desc") list.sort((a, b) => b.pricePaise - a.pricePaise);
    else if (sortMode === "discount")
      list.sort(
        (a, b) =>
          discountPercent(b.pricePaise, b.mrpPaise) - discountPercent(a.pricePaise, a.mrpPaise),
      );
    return list;
  }, [products, sortMode]);

  const hasSearch = !!query.trim();

  return (
    <SafeAreaView edges={["top"]} style={styles.safe}>
      {/* WebHeader (mobile view) */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.brandRow}>
            <View style={styles.logoMark}>
              <Text style={styles.logoMarkText}>O</Text>
            </View>
            <Text style={styles.brandName}>OMINO</Text>
          </View>
          <View style={styles.headerActions}>
            <View style={styles.locationBox}>
              <Text style={styles.cityName}>{serviceability?.city ?? "Delivery location"}</Text>
              <Text style={styles.citySub}>{pincode} · OMINO</Text>
            </View>
            <Pressable onPress={() => router.push("/orders")} style={styles.loginBtn}>
              <Text style={styles.loginBtnText}>Login</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.searchWrap}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder='Search "milk", "paneer", "atta"...'
            placeholderTextColor="#A1A1AA"
            style={styles.searchInput}
            returnKeyType="search"
          />
        </View>
      </View>

      {hasSearch ? (
        <ScrollView contentContainerStyle={styles.searchContent}>
          <Text style={styles.pageTitle}>
            {searchBusy ? "Searching..." : `Showing results for "${query.trim()}" (${searchProducts.length})`}
          </Text>
          {searchError ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{searchError}</Text>
              <Pressable onPress={() => setSearchRetry((value) => value + 1)} style={styles.retrySearchBtn}>
                <Text style={styles.retrySearchText}>Retry search</Text>
              </Pressable>
            </View>
          ) : searchProducts.length === 0 && !searchBusy ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>No products matched your search.</Text>
            </View>
          ) : (
            <View style={styles.grid}>
              {searchProducts.map((product) => (
                <ProductCard key={product.id} product={product} compact />
              ))}
            </View>
          )}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={styles.pageTitle} numberOfLines={1}>
              {selectedParent?.emoji} {selectedParent?.name ?? "Categories"}
            </Text>
            <Pressable onPress={() => setSortOpen((v) => !v)} style={styles.sortBtn}>
              <Text style={styles.sortBtnText}>
                Sort: {SORT_OPTIONS.find((o) => o.id === sortMode)?.label ?? "Relevance"} ▾
              </Text>
            </Pressable>
          </View>
          {sortOpen && (
            <View style={styles.sortMenu}>
              {SORT_OPTIONS.map((opt) => (
                <Pressable
                  key={opt.id}
                  onPress={() => {
                    setSortMode(opt.id);
                    setSortOpen(false);
                  }}
                  style={[styles.sortOption, sortMode === opt.id && styles.sortOptionActive]}
                >
                  <Text style={[styles.sortOptionText, sortMode === opt.id && styles.sortOptionTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          <View style={styles.splitPane}>
            <View style={styles.rail}>
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 4, gap: 4 }}>
                {loading
                  ? Array.from({ length: 8 }).map((_, i) => <View key={i} style={styles.railSkeleton} />)
                  : home?.categories.map((cat) => {
                      const active = selectedParent?.id === cat.id;
                      return (
                        <Pressable
                          key={cat.id}
                          onPress={() => {
                            setSelectedParent(cat);
                            setSelectedCatId(cat.id);
                          }}
                          style={[styles.railItem, active && styles.railItemActive]}
                        >
                          <View style={[styles.railIcon, { backgroundColor: cat.tint }]}>
                            <Text style={{ fontSize: 19 }}>{cat.emoji}</Text>
                          </View>
                          <Text
                            numberOfLines={2}
                            style={[styles.railText, active && styles.railTextActive]}
                          >
                            {cat.name}
                          </Text>
                        </Pressable>
                      );
                    })}
              </ScrollView>
            </View>

            <View style={styles.rightPane}>
              {selectedParent?.children && selectedParent.children.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.subTabsScroll}
                  contentContainerStyle={styles.subTabs}
                >
                  <Pressable
                    onPress={() => setSelectedCatId(selectedParent.id)}
                    style={[
                      styles.subTab,
                      selectedCatId === selectedParent.id && styles.subTabActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.subTabText,
                        selectedCatId === selectedParent.id && styles.subTabTextActive,
                      ]}
                    >
                      All
                    </Text>
                  </Pressable>
                  {selectedParent.children.map((sub) => (
                    <Pressable
                      key={sub.id}
                      onPress={() => setSelectedCatId(sub.id)}
                      style={[styles.subTab, selectedCatId === sub.id && styles.subTabActive]}
                    >
                      <Text
                        style={[
                          styles.subTabText,
                          selectedCatId === sub.id && styles.subTabTextActive,
                        ]}
                      >
                        {sub.name}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}

              <ScrollView contentContainerStyle={styles.gridContent} showsVerticalScrollIndicator={false}>
                {busy ? (
                  <View style={styles.grid}>
                    {Array.from({ length: 8 }).map((_, i) => (
                      <View key={i} style={styles.skeletonCard} />
                    ))}
                  </View>
                ) : loadError ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>{loadError}</Text>
                  </View>
                ) : sortedProducts.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>No products found.</Text>
                  </View>
                ) : (
                  <View style={styles.grid}>
                    {sortedProducts.map((product) => (
                      <ProductCard key={product.id} product={product} compact />
                    ))}
                  </View>
                )}
              </ScrollView>
            </View>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#FFFFFF" },
  header: {
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#EEEEEE",
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 10,
  },
  headerTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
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
  locationBox: { alignItems: "flex-end" },
  cityName: { fontSize: 12, fontWeight: "800", color: OminoTheme.title },
  citySub: { fontSize: 10, color: "#666666", maxWidth: 120 },
  loginBtn: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  loginBtnText: { fontSize: 12, fontWeight: "700", color: OminoTheme.title },
  searchWrap: { flexDirection: "row", alignItems: "center" },
  searchIcon: { position: "absolute", left: 12, fontSize: 14, color: "#A1A1AA", zIndex: 1 },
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
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#F4F4F5",
  },
  pageTitle: { fontSize: 16, fontWeight: "800", color: OminoTheme.title, flexShrink: 1 },
  sortBtn: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  sortBtnText: { fontSize: 11, fontWeight: "700", color: OminoTheme.ink },
  sortMenu: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    backgroundColor: "#FFFFFF",
    marginHorizontal: 12,
    marginTop: 6,
    padding: 4,
    gap: 2,
    zIndex: 5,
  },
  sortOption: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  sortOptionActive: { backgroundColor: OminoTheme.primarySoft },
  sortOptionText: { fontSize: 12, fontWeight: "600", color: OminoTheme.ink },
  sortOptionTextActive: { color: OminoTheme.primary, fontWeight: "800" },
  splitPane: { flex: 1, flexDirection: "row" },
  rail: {
    width: 76,
    borderRightWidth: 1,
    borderRightColor: "#F4F4F5",
    backgroundColor: "#FAFAFA",
  },
  railSkeleton: { height: 56, borderRadius: 12, backgroundColor: "#ECEDF2" },
  railItem: {
    alignItems: "center",
    gap: 4,
    borderRadius: 12,
    paddingHorizontal: 4,
    paddingVertical: 9,
    borderLeftWidth: 3,
    borderLeftColor: "transparent",
  },
  railItemActive: { backgroundColor: OminoTheme.primarySoft, borderLeftColor: OminoTheme.primary },
  railIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  railText: { fontSize: 10, fontWeight: "700", lineHeight: 12, color: "#3F3F46", textAlign: "center" },
  railTextActive: { color: OminoTheme.primary },
  rightPane: { flex: 1, backgroundColor: "#FFFFFF" },
  subTabsScroll: { flexGrow: 0, flexShrink: 0 },
  subTabs: { alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 8 },
  subTab: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  subTabActive: { borderColor: OminoTheme.primary, backgroundColor: OminoTheme.primarySoft },
  subTabText: { fontSize: 11, fontWeight: "700", color: "#3F3F46" },
  subTabTextActive: { color: OminoTheme.primary, fontWeight: "800" },
  gridContent: { padding: 10, paddingBottom: 150 },
  skeletonCard: { width: "48%", height: 208, borderRadius: 16, backgroundColor: "#F4F4F5" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  searchContent: { padding: 14, paddingBottom: 150, gap: 12 },
  emptyBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    backgroundColor: "#FAFAFA",
    padding: 24,
  },
  retrySearchBtn: { alignSelf: "center", marginTop: 12, borderRadius: 9, backgroundColor: OminoTheme.primary, paddingHorizontal: 16, paddingVertical: 9 },
  retrySearchText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  emptyText: { fontSize: 13, color: OminoTheme.zinc, textAlign: "center" },
});
