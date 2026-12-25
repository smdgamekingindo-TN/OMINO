import type { PlaceOrderInput } from "./schemas";
import type { Cart } from "./types";

function checkoutKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else {
    // Older native runtimes have no Web Crypto. This nonce is not a
    // credential: server authentication and customer scope protect the order.
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** Holds a retry key in memory only; does not submit or retry on its own. */
export function createCheckoutRetry<T>(makeKey = checkoutKey) {
  type Attempt = { owner: string; intent: string; key: string; inFlight?: Promise<T> };
  let attempt: Attempt | undefined;
  return {
    clear() { attempt = undefined; },
    submit(owner: string, cart: Pick<Cart, "id" | "items">, input: PlaceOrderInput, send: (payload: PlaceOrderInput) => Promise<T>): Promise<T> {
      const intent = JSON.stringify([
        cart.id,
        cart.items.map(item => [item.product.id, item.quantity, item.product.pricePaise])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        input.addressId.toLowerCase(), input.paymentMethod, input.couponCode?.trim().toUpperCase() || null,
        input.tipPaise ?? 0, input.expectedTotalPaise ?? null,
        input.gatewayOrderId ?? null, input.gatewayPaymentId ?? null, input.gatewaySignature ?? null,
      ]);
      if (attempt?.inFlight) {
        if (attempt.owner === owner && attempt.intent === intent) return attempt.inFlight;
        return Promise.reject(new Error("Wait for the current checkout to finish."));
      }
      if (!attempt || attempt.owner !== owner || attempt.intent !== intent) {
        attempt = { owner, intent, key: makeKey() };
      }
      const active = attempt;
      const result = Promise.resolve().then(() => send({ ...input, idempotencyKey: active.key }));
      active.inFlight = result;
      void result.then(
        () => { if (attempt === active) attempt = undefined; },
        () => { if (attempt === active) active.inFlight = undefined; },
      );
      return result;
    },
  };
}
