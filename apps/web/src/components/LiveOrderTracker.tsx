"use client";

import Link from "next/link";
import { useState } from "react";
import { formatInr, type Order, type OrderStatus } from "@omino/shared";
import { api } from "@/lib/api";
import { DeliveryMap } from "./DeliveryMap";

const STATUS_STEPS: { id: OrderStatus; label: string }[] = [
  { id: "placed", label: "Order placed" },
  { id: "packing", label: "Packing crate" },
  { id: "out_for_delivery", label: "Out for delivery" },
  { id: "delivered", label: "Delivered" },
];

export function LiveOrderTracker({
  order,
  showFullPageLink = true,
  onReorder,
  onCancel,
  reordering = false,
  cancelling = false,
}: {
  order: Order;
  showFullPageLink?: boolean;
  onReorder?: () => void;
  onCancel?: () => void;
  reordering?: boolean;
  cancelling?: boolean;
}) {
  const [rating, setRating] = useState<number>(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [claimReason, setClaimReason] = useState("Missing or damaged item");
  const [claimAmountRupees, setClaimAmountRupees] = useState(
    String(Math.max(10, Math.round(order.bill.grandTotalPaise / 100))),
  );
  const [claimStatus, setClaimStatus] = useState<string | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);

  const isCancelled = order.status === "cancelled";
  const activeIdx = STATUS_STEPS.findIndex((s) => s.id === order.status);
  const progress = isCancelled
    ? 0
    : order.tracking?.progressPercent ?? (activeIdx + 1) * 25;
  const rider = order.tracking?.rider;
  const riderCoords = order.tracking?.riderCoords ?? null;

  function handleDownloadReceipt() {
    const lines = [
      "OMINO QUICK-COMMERCE RECEIPT",
      `Order ID: ${order.id}`,
      `Date: ${new Date(order.createdAt).toLocaleString()}`,
      `Status: ${order.status.toUpperCase()}`,
      `Payment: ${order.paymentMethod.toUpperCase()} (${order.paymentStatus.toUpperCase()})`,
      `Address: ${order.address.label} - ${order.address.line1}, ${order.address.pincode}`,
      "",
      "ITEMS:",
      ...order.items.map(
        (i) =>
          `- ${i.name} (${i.unit}) x${i.quantity} = ${formatInr(i.pricePaise * i.quantity)}`,
      ),
      "",
      `Items Total: ${formatInr(order.bill.itemTotalPaise)}`,
      `Delivery Fee: ${formatInr(order.bill.deliveryFeePaise)}`,
      `Handling Fee: ${formatInr(order.bill.handlingFeePaise)}`,
      `Small Cart Fee: ${formatInr(order.bill.smallCartFeePaise)}`,
      `Grand Total: ${formatInr(order.bill.grandTotalPaise)}`,
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `omino-receipt-${order.id.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-[#BCEAD0] bg-gradient-to-br from-[#ECFDF3] via-white to-[#F6F8FA] p-4 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white ${
                  isCancelled ? "bg-red-600" : "bg-[#0C831F]"
                }`}
              >
                {!isCancelled && order.status !== "delivered" && (
                  <span className="h-1.5 w-1.5 animate-ping rounded-full bg-white" />
                )}
                <span>
                  {isCancelled
                    ? "Cancelled"
                    : order.status === "delivered"
                      ? "Delivered"
                      : `Arriving in ${order.etaMinutes} mins`}
                </span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                  order.paymentStatus === "refunded"
                    ? "bg-blue-100 text-blue-800"
                    : order.paymentStatus === "paid"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                }`}
              >
                {order.paymentMethod.toUpperCase()} ·{" "}
                {order.paymentStatus === "refunded"
                  ? "REFUNDED TO WALLET"
                  : order.paymentStatus === "paid"
                    ? "PAID"
                    : "PAY ON DELIVERY"}
              </span>
            </div>
            <h3 className="mt-2 text-base font-extrabold text-[#14181F]">
              {order.tracking?.headline ?? `Order #${order.id.slice(0, 8)}`}
            </h3>
            <p className="text-xs text-[#525C6A]">
              {order.tracking?.subtext ??
                `Order #${order.id.slice(0, 8)} · ${order.address.label}`}
            </p>
          </div>

          <div className="text-right">
            <span className="tabular-nums rounded-full bg-white px-3 py-1 text-xs font-extrabold text-[#14181F] shadow-xs">
              {formatInr(order.bill.grandTotalPaise)}
            </span>
            {showFullPageLink && (
              <div className="mt-1.5">
                <Link
                  href={`/track?id=${encodeURIComponent(order.id)}`}
                  className="text-[11px] font-extrabold text-[#0C831F] hover:underline"
                >
                  Full live map →
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Live delivery map */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#525C6A]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#6554D9]" />
            {riderCoords
              ? `Rider GPS: ${riderCoords.lat.toFixed(4)}° N, ${riderCoords.lng.toFixed(4)}° E`
              : "Live rider GPS starts when the rider shares location"}
          </span>
          <span className="rounded-full bg-[#EFEDFF] px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#6554D9]">
            {order.status === "delivered" ? "Completed" : `ETA ${order.etaMinutes} min`}
          </span>
        </div>
        <div className="mt-2">
          <DeliveryMap order={order} />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-semibold text-[#706D83]">
            <span>🏪 {order.tracking?.storeName ?? "OMINO Store"}</span>
            <span>
              📍 {order.address.label} ({order.address.pincode})
            </span>
          </div>
        </div>

        {/* 4-Step Timeline */}
        <div className="mt-4 grid grid-cols-4 gap-2">
          {STATUS_STEPS.map((step, idx) => {
            const done = idx <= activeIdx;
            return (
              <div key={step.id} className="space-y-1">
                <div
                  className={`h-1.5 rounded-full transition-colors ${
                    done ? "bg-[#0C831F]" : "bg-zinc-200"
                  }`}
                />
                <p
                  className={`text-[10px] font-semibold sm:text-[11px] ${
                    done ? "text-[#0C831F]" : "text-zinc-400"
                  }`}
                >
                  {step.label}
                </p>
              </div>
            );
          })}
        </div>

        {/* Assigned Rider Card */}
        {rider && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7ECF0] bg-white p-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ECFDF3] text-lg">
                🛵
              </div>
              <div>
                <div className="text-xs font-extrabold text-[#14181F]">
                  {rider.name}{" "}
                  <span className="ml-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">
                    {rider.rating}
                  </span>
                </div>
                <div className="text-[11px] text-[#525C6A]">
                  {rider.vehicle}
                </div>
              </div>
            </div>
            <a
              href={`tel:${rider.phone.replace(/\s+/g, "")}`}
              className="rounded-lg border border-[#0C831F] bg-[#ECFDF3] px-3 py-1.5 text-xs font-extrabold text-[#0C831F] transition hover:bg-[#0C831F] hover:text-white"
            >
              📞 Call Rider
            </a>
          </div>
        )}

        {/* Delivery Rating when Delivered */}
        {order.status === "delivered" && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7ECF0] bg-white px-3 py-2.5 text-xs">
            <span className="font-bold text-[#14181F]">
              {rating > 0
                ? `Thanks for rating ${rating} ★!`
                : "Rate your 10-min delivery:"}
            </span>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  className={`text-base transition hover:scale-110 ${
                    star <= rating ? "text-amber-400" : "text-zinc-300"
                  }`}
                >
                  ★
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Order Items */}
        <div className="mt-4 space-y-1.5 border-t border-[#BCEAD0]/70 pt-3 text-xs text-zinc-700">
          {order.items.map((item) => (
            <div key={item.productId} className="flex justify-between">
              <span>
                {item.emoji} {item.name} × {item.quantity}
              </span>
              <span className="tabular-nums font-semibold">
                {formatInr(item.pricePaise * item.quantity)}
              </span>
            </div>
          ))}
        </div>

        {(onReorder || (order.status === "placed" && onCancel)) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#BCEAD0]/70 pt-3 text-xs text-[#525C6A]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownloadReceipt}
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-bold text-[#14181F] hover:bg-zinc-50"
              >
                🧾 Receipt
              </button>
              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/track?id=${encodeURIComponent(order.id)}`;
                  navigator.clipboard?.writeText(url).catch(() => undefined);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-bold text-[#14181F] hover:bg-zinc-50"
              >
                {copiedLink ? "✓ Copied" : "🔗 Share"}
              </button>
              <button
                type="button"
                onClick={() => setClaimOpen((v) => !v)}
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
              >
                🛟 Report Issue
              </button>
            </div>
            <div className="flex items-center gap-2">
              {order.status === "placed" && onCancel && (
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={onCancel}
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-extrabold text-red-600 hover:bg-red-100 disabled:opacity-50"
                >
                  {cancelling ? "Cancelling..." : "Cancel Order"}
                </button>
              )}
              {onReorder && (
                <button
                  type="button"
                  disabled={reordering}
                  onClick={onReorder}
                  className="rounded-lg bg-[#0C831F] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#096B19] disabled:opacity-50"
                >
                  {reordering ? "Adding..." : "Reorder items"}
                </button>
              )}
            </div>
          </div>
        )}

        {claimOpen && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setClaimBusy(true);
              setClaimStatus(null);
              try {
                await api.submitClaim(
                  order.id,
                  claimReason.trim(),
                  Math.max(100, Number(claimAmountRupees) * 100),
                );
                setClaimStatus("Claim submitted! Our team will review & credit your wallet.");
                setClaimOpen(false);
              } catch (err) {
                setClaimStatus(
                  err instanceof Error ? err.message : "Could not submit claim",
                );
              } finally {
                setClaimBusy(false);
              }
            }}
            className="mt-3 space-y-2 rounded-xl border border-amber-200 bg-white p-3 text-xs"
          >
            <div className="font-extrabold text-[#14181F]">
              Request Instant Support / Wallet Refund
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                required
                value={claimReason}
                onChange={(e) => setClaimReason(e.target.value)}
                placeholder="Describe the issue"
                className="sm:col-span-2 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs"
              />
              <input
                required
                type="number"
                min={1}
                value={claimAmountRupees}
                onChange={(e) => setClaimAmountRupees(e.target.value)}
                placeholder="Refund ₹"
                className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClaimOpen(false)}
                className="rounded-lg border border-zinc-200 px-3 py-1 text-xs font-bold text-zinc-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={claimBusy}
                className="rounded-lg bg-[#0C831F] px-3 py-1 text-xs font-extrabold text-white disabled:opacity-50"
              >
                {claimBusy ? "Submitting..." : "Submit Claim"}
              </button>
            </div>
          </form>
        )}

        {claimStatus && (
          <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            {claimStatus}
          </div>
        )}
      </div>
    </div>
  );
}
