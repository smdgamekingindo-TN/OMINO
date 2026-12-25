import { createApiClient } from "@omino/shared";

// Browser traffic uses the same-origin proxy. Static Android builds call the API directly.
export const API_URL = process.env.NEXT_PUBLIC_CAPACITOR_BUILD !== "1" ? "/api" : process.env.NEXT_PUBLIC_API_URL || "/api";
if (process.env.NODE_ENV === "production" && !/^(?:https:\/\/|\/(?![\/\\]))/i.test(API_URL)) {
  throw new Error("A secure or same-origin API URL is required");
}
const TOKEN_KEY = "omino_token";
const CART_ID_KEY = "omino_cart_id";
const PINCODE_KEY = "omino_pincode";

function safeGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors
  }
}

export const storage = {
  getToken: () => {
    const marker=safeGet(TOKEN_KEY);
    if (API_URL === "/api" && marker && !marker.startsWith("web-")) {
      safeSet(TOKEN_KEY,null);
      safeSet(CART_ID_KEY,null);
      return null;
    }
    return marker;
  },
  setToken: (token: string | null) => safeSet(TOKEN_KEY, token),
  getCartId: () => safeGet(CART_ID_KEY),
  setCartId: (cartId: string | null) => safeSet(CART_ID_KEY, cartId),
  getPincode: () => safeGet(PINCODE_KEY) ?? "533001",
  setPincode: (pincode: string) => safeSet(PINCODE_KEY, pincode.trim()),
};

export const api = createApiClient({
  baseUrl: API_URL,
  getToken: () => storage.getToken(),
  getCartId: () => storage.getCartId(),
});
