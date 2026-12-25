export type PendingQuantity = { productId: string; quantity: number };

// UI preview only; accepted cart quantities and payable totals remain server-authoritative.
export function displayQuantity(confirmed: number, pending: PendingQuantity | null, productId: string) {
  return pending?.productId === productId ? pending.quantity : confirmed;
}

export function createPendingQuantityAction(update: (pending: PendingQuantity | null) => void) {
  let busy = false;
  return async function run(productId: string, quantity: number, save: (id: string, quantity: number) => Promise<void>) {
    // Disable rapid duplicate writes while this control is awaiting a server result.
    if (busy || !Number.isSafeInteger(quantity)) return;
    busy = true;
    const pending = { productId, quantity: Math.max(0, quantity) };
    update(pending);
    try {
      await save(pending.productId, pending.quantity);
    } finally {
      busy = false;
      // With no preview, render the latest confirmed cart, whether this write succeeded or failed.
      update(null);
    }
  };
}
