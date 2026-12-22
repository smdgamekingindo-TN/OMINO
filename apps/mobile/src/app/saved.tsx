import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Product } from "@omino/shared";
import { ProductCard } from "@/components/ProductCard";
import { OminoTheme } from "@/constants/theme";
import { useOmino } from "@/context/OminoContext";
import { api } from "@/lib/api";

/** Saved items screen — mirrors the web Storefront "Saved Items" view. */
export default function SavedScreen() {
  const { favorites } = useOmino();
  const [products, setProducts] = useState<Product[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (favorites.length === 0) {
      setProducts([]);
      setBusy(false);
      return () => {
        active = false;
      };
    }
    setBusy(true);
    Promise.all(
      favorites.map(async (id) => {
        try {
          const res = await api.product(id);
          return res.product;
        } catch {
          return null;
        }
      }),
    )
      .then((results) => {
        if (active) setProducts(results.filter((p): p is Product => p !== null));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [favorites]);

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
          <Pressable onPress={() => router.push("/orders")} style={styles.loginBtn}>
            <Text style={styles.loginBtnText}>Login</Text>
          </Pressable>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>Saved Items ({products.length || favorites.length})</Text>
          <Pressable onPress={() => router.push("/")}>
            <Text style={styles.backLink}>Back to store</Text>
          </Pressable>
        </View>
        {busy ? (
          <ActivityIndicator size="large" color={OminoTheme.primary} style={{ marginTop: 32 }} />
        ) : products.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
              {favorites.length > 0
                ? "Some saved products could not be loaded. Try again shortly."
                : "Tap ♡ on any product card to save it here for quick reordering."}
            </Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {products.map((product) => (
              <ProductCard key={product.id} product={product} compact />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: OminoTheme.page },
  header: {
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#EEEEEE",
    paddingHorizontal: 14,
    paddingVertical: 10,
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
  loginBtn: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  loginBtnText: { fontSize: 12, fontWeight: "700", color: OminoTheme.title },
  content: { padding: 14, paddingBottom: 150, gap: 14 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 18, fontWeight: "800", color: OminoTheme.title },
  backLink: { fontSize: 12, fontWeight: "800", color: OminoTheme.primary },
  emptyBox: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E4E4E7",
    backgroundColor: "#FAFAFA",
    padding: 32,
  },
  emptyText: { fontSize: 13, color: OminoTheme.zinc, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
});
