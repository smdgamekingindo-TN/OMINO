import { Platform } from "react-native";
import { createApiClient } from "@omino/shared";
// Keep Expo native builds on the deployed API unless explicitly overridden for development.
const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL ?? "https://omino-balancer.de.deplexo.com";
if (!__DEV__ && !/^https:\/\//i.test(configuredApiUrl)) {
  throw new Error("Release builds require a secure OMINO API URL");
}
export const API_URL = configuredApiUrl.endsWith("/") ? configuredApiUrl.slice(0, -1) : configuredApiUrl;
const memoryStore = new Map<string, string>();
let initialization: Promise<void> | null = null;
function readValue(key: string): string | null {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try { return window.localStorage.getItem(key); } catch { return memoryStore.get(key) ?? null; }
  }
  return memoryStore.get(key) ?? null;
}
async function writeValue(key: string, value: string | null): Promise<void> {
  if (value === null) memoryStore.delete(key); else memoryStore.set(key, value);
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try { if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value); } catch {}
    return;
  }
  const SecureStore = await import("expo-secure-store");
  if (value === null) await SecureStore.deleteItemAsync(key); else await SecureStore.setItemAsync(key, value);
}
export const mobileStorage = {
  initialize: (): Promise<void> => {
    if (!initialization) initialization = (async () => {
      for (const key of ["omino_token", "omino_cart_id", "omino_pincode", "omino_rider_name", "omino_favorites"]) {
        const value = Platform.OS === "web" && typeof window !== "undefined"
          ? (() => { try { return window.localStorage.getItem(key); } catch { return null; } })()
          : await (await import("expo-secure-store")).getItemAsync(key);
        if (value !== null) memoryStore.set(key, value);
      }
    })().catch((e) => { initialization = null; throw e; });
    return initialization;
  },
  getToken: () => readValue("omino_token"),
  setToken: (v: string | null) => writeValue("omino_token", v),
  getCartId: () => readValue("omino_cart_id"),
  setCartId: (v: string | null) => writeValue("omino_cart_id", v),
  getPincode: () => readValue("omino_pincode") ?? "533001",
  setPincode: (v: string) => writeValue("omino_pincode", v),
  getRiderName: () => readValue("omino_rider_name"),
  setRiderName: (v: string | null) => writeValue("omino_rider_name", v),
  getFavorites: (): string[] => {
    try {
      const value = readValue("omino_favorites");
      const parsed: unknown = value ? JSON.parse(value) : [];
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  },
  setFavorites: (ids: string[]) => writeValue("omino_favorites", JSON.stringify([...new Set(ids)])),
};
export const api = createApiClient({ baseUrl: API_URL, getToken: () => mobileStorage.getToken(), getCartId: () => mobileStorage.getCartId() });
