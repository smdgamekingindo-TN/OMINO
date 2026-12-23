"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { Order } from "@omino/shared";
import { CartDrawer } from "@/components/CartDrawer";
import { LiveOrderTracker } from "@/components/LiveOrderTracker";
import { MobileBottomBar } from "@/components/MobileBottomBar";
import { OminoLoader } from "@/components/OminoLoader";
import { useOmino } from "@/components/OminoProvider";
import { PincodeModal } from "@/components/PincodeModal";
import { WebHeader } from "@/components/WebHeader";
import { api, API_URL, storage } from "@/lib/api";

export default function TrackOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F7F6FC]">
          <OminoLoader label="Loading live tracking" />
        </div>
      }
    >
      <TrackOrderContent />
    </Suspense>
  );
}

function TrackOrderContent() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? "";
  const { user, cancelOrder, reorder } = useOmino();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  const [pincodeOpen, setPincodeOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    if (!id || !user) {
      setLoading(false);
      return;
    }
    let active = true;
    let requestInFlight = false;
    let eventVersion = 0;
    const load = () => {
      if (requestInFlight) return;
      requestInFlight = true;
      const startedAtEventVersion = eventVersion;
      api
        .order(id)
        .then((res) => {
          // An SSE update received during this request is newer than its snapshot.
          if (active && startedAtEventVersion === eventVersion) {
            setOrder(res.order);
            setError(null);
          }
        })
        .catch((err) => {
          if (active && startedAtEventVersion === eventVersion) {
            setError(err instanceof Error ? err.message : "Order not found");
          }
        })
        .finally(() => {
          requestInFlight = false;
          if (active) setLoading(false);
        });
    };

    load();
    const token = storage.getToken();
    let es: EventSource | null = null;
    if (token && typeof EventSource !== "undefined") {
      es = new EventSource(
        `${API_URL}/orders/${id}/stream?token=${encodeURIComponent(token)}`,
      );
      es.addEventListener("order", (evt) => {
        if (!active) return;
        try {
          const nextOrder = JSON.parse((evt as MessageEvent).data) as Order;
          if (nextOrder.id !== id) return;
          eventVersion += 1;
          setOrder(nextOrder);
          setError(null);
          setLoading(false);
        } catch {
          // ignore malformed event
        }
      });
    }
    const timer = setInterval(load, 8000);
    return () => {
      active = false;
      es?.close();
      clearInterval(timer);
    };
  }, [id, user]);

  return (
    <div className="min-h-screen bg-[#F6F8FA] pb-28 md:pb-12">
      <WebHeader
        onOpenPincode={() => setPincodeOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onOpenOrders={() => undefined}
      />

      <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <div className="flex items-center justify-between text-xs text-[#525C6A]">
          <Link
            href="/orders"
            className="font-extrabold text-[#0C831F] hover:underline"
          >
            ← All Orders
          </Link>
          <span>Live auto-updating every 4s</span>
        </div>

        {!user ? (
          <div className="rounded-2xl border border-[#E7ECF0] bg-white p-8 text-center">
            <p className="text-sm font-bold text-[#14181F]">
              Please login to track this order
            </p>
            <Link
              href="/orders"
              className="mt-3 inline-block rounded-xl bg-[#0C831F] px-5 py-2 text-xs font-extrabold text-white"
            >
              Go to Login
            </Link>
          </div>
        ) : loading ? (
          <div className="rounded-2xl border border-[#E8E5F2] bg-white">
            <OminoLoader label="Connecting to your delivery" />
          </div>
        ) : error || !order ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center text-sm font-bold text-red-700">
            {error ?? "Order not found"}
          </div>
        ) : (
          <LiveOrderTracker
            order={order}
            showFullPageLink={false}
            reordering={reordering}
            onCancel={async () => {
              const updated = await cancelOrder(order.id);
              setOrder(updated);
            }}
            onReorder={async () => {
              setReordering(true);
              try {
                await reorder(order);
                setCartOpen(true);
              } finally {
                setReordering(false);
              }
            }}
          />
        )}
      </main>

      <MobileBottomBar onOpenCart={() => setCartOpen(true)} />
      <PincodeModal open={pincodeOpen} onClose={() => setPincodeOpen(false)} />
      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onOrderPlaced={() => undefined}
      />
    </div>
  );
}
