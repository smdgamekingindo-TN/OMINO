import { router, usePathname } from "expo-router";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatInr } from "@omino/shared";
import { OminoTheme } from "@/constants/theme";
import { useOmino } from "@/context/OminoContext";

/**
 * Web "MobileBottomBar" equivalent for the Expo customer app.
 * Same 5 tabs and cart bar as the web app in mobile view.
 */
export function WebBottomBar() {
  const pathname = usePathname();
  const { cart, favorites } = useOmino();
  const itemCount = cart?.itemCount ?? 0;

  const tabs: {
    key: string;
    label: string;
    glyph: string;
    href: "/" | "/explore" | "/request" | "/saved" | "/orders";
    active: boolean;
    color?: string;
  }[] = [
    { key: "home", label: "Home", glyph: "⌂", href: "/", active: pathname === "/" },
    { key: "categories", label: "Categories", glyph: "▦", href: "/explore", active: pathname.startsWith("/explore") },
    { key: "request", label: "Request", glyph: "ϟ", href: "/request", active: pathname.startsWith("/request") },
    { key: "saved", label: "Saved", glyph: favorites.length > 0 ? "♥" : "♡", href: "/saved", active: pathname.startsWith("/saved"), color: favorites.length > 0 ? OminoTheme.rose : undefined },
    { key: "orders", label: "Orders", glyph: "▤", href: "/orders", active: pathname.startsWith("/orders") },
  ];

  return (
    <SafeAreaView edges={["bottom"]} style={styles.wrap}>
      {itemCount > 0 && pathname !== "/cart" && (
        <View style={styles.cartBarWrap}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/cart")}
            style={({ pressed }) => [styles.cartBar, pressed && { opacity: 0.92 }]}
          >
            <View style={styles.cartLeft}>
              <View style={styles.cartIconBox}>
                <Text style={styles.cartIcon}>🛒</Text>
              </View>
              <View>
                <Text style={styles.cartCount}>
                  {itemCount} ITEM{itemCount === 1 ? "" : "S"}
                </Text>
                <Text style={styles.cartTotal}>
                  {formatInr(cart?.bill.grandTotalPaise ?? 0)}
                </Text>
              </View>
            </View>
            <Text style={styles.cartCta}>View Cart →</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.nav}>
        {tabs.map((tab) => (
          <Pressable
            key={tab.key}
            accessibilityRole="button"
            accessibilityLabel={tab.label}
            onPress={() => router.push(tab.href)}
            style={styles.tab}
          >
            <Text
              style={[
                styles.tabGlyph,
                { color: tab.color ?? (tab.active ? OminoTheme.primary : OminoTheme.zinc) },
              ]}
            >
              {tab.glyph}
            </Text>
            <Text
              style={[
                styles.tabLabel,
                tab.active && { color: OminoTheme.primary },
                tab.key === "saved" && tab.color ? { color: tab.color } : null,
              ]}
              numberOfLines={1}
            >
              {tab.key === "saved" ? `Saved (${favorites.length})` : tab.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
  },
  cartBarWrap: {
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  cartBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: OminoTheme.primary,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    shadowColor: "#1F184C",
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  cartLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  cartIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  cartIcon: {
    fontSize: 14,
  },
  cartCount: {
    fontSize: 11,
    fontWeight: "700",
    color: "#E6E2FF",
  },
  cartTotal: {
    fontSize: 14,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  cartCta: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.3,
    color: "#FFFFFF",
  },
  nav: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: "#E4E4E7",
    backgroundColor: Platform.OS === "web" ? "rgba(255,255,255,0.96)" : "#FFFFFF",
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    gap: 4,
  },
  tabGlyph: {
    fontSize: 16,
    fontWeight: "800",
    lineHeight: 18,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: OminoTheme.zinc,
  },
});
