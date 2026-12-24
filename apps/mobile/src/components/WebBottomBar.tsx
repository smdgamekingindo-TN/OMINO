import { callForRequest } from "@/lib/callForRequest";
import { Icon } from "@/components/Artwork";
import { router, usePathname } from "expo-router";
import { useEffect, useState } from "react";
import Animated from "react-native-reanimated";
import { enterPanel, popIn } from "./Motion";
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from "react-native";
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

  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  if (typing || pathname === "/request") return null;

  const tabs: {
    key: string;
    label: string;
    glyph: React.ReactNode;
    href: "/" | "/explore" | "call" | "/saved" | "/orders";
    active: boolean;
    color?: string;
  }[] = [
    { key: "home", label: "Home", glyph: "⌂", href: "/", active: pathname === "/" },
    { key: "categories", label: "Categories", glyph: "▦", href: "/explore", active: pathname.startsWith("/explore") },
    { key: "call", label: "Call OMINO", glyph: <Icon name="Phone" color="#00865A" />, href: "call", active: false },
    { key: "saved", label: "Saved", glyph: <Icon name={favorites.length ? "Saved" : "Heart"} size={17} color={favorites.length ? OminoTheme.rose : pathname.startsWith("/saved") ? OminoTheme.primary : OminoTheme.zinc} />, href: "/saved", active: pathname.startsWith("/saved"), color: favorites.length > 0 ? OminoTheme.rose : undefined },
    { key: "orders", label: "Orders", glyph: "▤", href: "/orders", active: pathname.startsWith("/orders") },
  ];

  return (
    <SafeAreaView edges={["bottom"]} style={styles.wrap}>
      {itemCount > 0 && pathname !== "/cart" && (
        <Animated.View entering={enterPanel} style={styles.cartBarWrap}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/cart")}
            style={({ pressed }) => [styles.cartBar, pressed && { opacity: 0.92 }]}
          >
            <View style={styles.cartLeft}>
              <View style={styles.cartIconBox}>
                <Icon name="Cart" size={16} color="#fff" />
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
        </Animated.View>
      )}

      <View style={styles.nav}>
        {tabs.map((tab) => (
          <Pressable
            key={tab.key}
            accessibilityRole="button"
            accessibilityState={{ selected: tab.active }}
            accessibilityLabel={tab.href === "call" ? "Call for a custom request" : tab.label}
            onPress={() => {
              if (tab.href === "call") callForRequest();
              else if (!tab.active) router.navigate(tab.href);
            }}
            style={styles.tab}
          >
            <Animated.Text key={String(tab.active)} entering={tab.active ? popIn : undefined}
              style={[
                styles.tabGlyph,
                { color: tab.color ?? (tab.active ? OminoTheme.primary : OminoTheme.zinc) },
              ]}
            >
              {tab.glyph}
            </Animated.Text>
            <Text
              style={[
                styles.tabLabel,
                tab.active && { color: OminoTheme.primary },
                tab.key === "saved" && tab.color ? { color: tab.color } : null,
              ]}
              adjustsFontSizeToFit minimumFontScale={0.8} numberOfLines={1}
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
    backgroundColor: "#FFFFFF",
    flexShrink: 0,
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
  cartCount: {
    fontSize: 10,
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
    width: "100%",
    minHeight: 64,
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: "#E4E4E7",
    backgroundColor: Platform.OS === "web" ? "rgba(255,255,255,0.96)" : "#FFFFFF",
  },
  tab: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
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
