"use client";

import {

  Bike,
  LifeBuoy,
  Link as UiLink,
  Map as UiMap,
  MapPin,
  Package,
  Phone,
  Receipt,
  Star,
  Store,
} from "lucide-react";
import { Artwork } from "@/components/Artwork";
import { DeliveryOverview } from "./GoogleDeliveryMap";
import Link from "next/link";
import { useState, useEffect } from "react";
import { validPoint, formatInr, type Order, type OrderStatus } from "@omino/shared";
import { api } from "@/lib/api";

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
  const [mapMode, setMapMode] = useState<"route" | "osm">("osm");
  const [feedback,setFeedback]=useState("");
  const [submitted,setSubmitted]=useState(false);
  const [reviewError,setReviewError]=useState("");
  useEffect(()=>{setRating(0);setSubmitted(false);setFeedback("");setReviewError("")},[order.id]);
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
  const point = order.tracking?.riderCoords;
  const riderCoords = order.status === "out_for_delivery" && order.tracking?.riderLocationLive &&
    validPoint(point) ? point : null;
  const customer = order.tracking?.customerCoords;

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
                  <span className="h-1.5 w-1.5 motion-safe:animate-ping rounded-full bg-white" />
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
                  Track order →
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Map Mode Switcher */}
        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="text-[11px] font-bold text-[#525C6A]">
            {riderCoords ? "Latest rider position" : order.status === "out_for_delivery"
              ? "Waiting for rider GPS" : order.status === "placed" || order.status === "packing"
                ? "Map available after pickup and GPS update" : "Tracking ended"}
          </div>
          {riderCoords && <div className="inline-flex rounded-lg border border-[#E7ECF0] bg-white p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setMapMode("osm")}
              className={`rounded-md px-2.5 py-1 transition ${
                mapMode === "osm"
                  ? "bg-[#0C831F] text-white"
                  : "text-[#525C6A] hover:bg-zinc-50"
              }`}
            >
              <UiMap aria-hidden className="inline-block align-middle" size="1.1em" /> Map
            </button>
            <button
              type="button"
              onClick={() => setMapMode("route")}
              className={`rounded-md px-2.5 py-1 transition ${
                mapMode === "route"
                  ? "bg-[#0C831F] text-white"
                  : "text-[#525C6A] hover:bg-zinc-50"
              }`}
            >
              <Bike aria-hidden className="inline-block align-middle" size="1.1em" /> Progress
            </button>
          </div>}
        </div>

        {order.status==="out_for_delivery"&&customer&&<MeetingPoint key={order.id} id={order.id}/>}
        {order.deliveryOtp && order.status==="out_for_delivery" && <div className="my-3 rounded-xl bg-white p-3 text-sm text-emerald-950">Delivery OTP <strong className="text-lg tracking-widest">{order.deliveryOtp}</strong><p>Share only when the order is in your hands.</p></div>}
        {mapMode === "osm" && riderCoords ? (
          <div className="relative mt-2 overflow-hidden rounded-xl border border-[#E7ECF0] bg-zinc-100">
            <DeliveryOverview key={order.id} origin={riderCoords} destination={validPoint(customer) ? customer : undefined} />
            <div className="bg-white px-3 py-2 text-xs text-slate-700">
              <span>
                <MapPin aria-hidden className="inline-block align-middle" size="1.1em" /> {order.address.label} ({order.address.pincode})
              </span>
            </div>
          </div>
        ) : (
          <div className="relative mt-2 overflow-hidden rounded-xl border border-[#E7ECF0] bg-[#F1F5F9] p-4">
            <div
              className="pointer-events-none absolute inset-0 opacity-40"
              style={{
                backgroundImage:
                  "linear-gradient(to right, #cbd5e1 1px, transparent 1px), linear-gradient(to bottom, #cbd5e1 1px, transparent 1px)",
                backgroundSize: "24px 24px",
              }}
            />

            <div className="relative z-10 flex items-center justify-between text-[11px] font-bold text-[#14181F]">
              <span className="rounded-lg bg-white px-2 py-1 shadow-xs">
                <Store aria-hidden className="inline-block align-middle" size="1.1em" /> {order.tracking?.storeName ?? "OMINO Store"}
              </span>
              <span className="rounded-lg bg-white px-2 py-1 shadow-xs">
                <MapPin aria-hidden className="inline-block align-middle" size="1.1em" /> {order.address.label} ({order.address.pincode})
              </span>
            </div>

            <div className="relative z-10 mt-6 mb-2 h-2 rounded-full bg-zinc-200/90">
              <div
                className={`h-full rounded-full bg-[#0C831F] motion-safe:transition-all duration-700 ease-out ${order.status === "out_for_delivery" ? "delivery-flow" : ""}`}
                style={{ width: `${progress}%` }}
              />
              <div
                className="absolute -top-4 -translate-x-1/2 transition-all duration-700 ease-out"
                style={{ left: `${Math.min(96, Math.max(6, progress))}%` }}
              >
                <div className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#0C831F] bg-white text-lg shadow-md">
                  {order.status === "out_for_delivery" && (
                    <span className="absolute inset-0 motion-safe:animate-ping rounded-full bg-[#0C831F]/30" />
                  )}
                  <span className={order.status === "out_for_delivery" ? "delivery-scooter" : ""}>{order.status === "out_for_delivery" ? <Bike aria-hidden className="inline-block align-middle" size="1.1em" /> : <Package aria-hidden className="inline-block align-middle" size="1.1em" />}</span>
                </div>
              </div>
            </div>
          </div>
        )}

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
                <Bike aria-hidden className="inline-block align-middle" size="1.1em" />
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
              <Phone aria-hidden className="inline-block align-middle" size="1.1em" /> Call Rider
            </a>
          </div>
        )}

        {/* Delivery Rating when Delivered */}
        {order.status === "delivered" && rider?.phone && (order.riderStars || submitted ? <p>Thanks for rating your rider {order.riderStars||rating}/5.</p> :
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7ECF0] bg-white px-3 py-2.5 text-xs">
            <span className="font-bold text-[#14181F]">
              {rating > 0
                ? `Rider rating · ${rating}/5`
                : "Rate your rider"}
            </span>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star} aria-label={`Rate ${star} out of 5`}
                  type="button"
                  onClick={() => setRating(star)}
                  className={`text-base transition hover:scale-110 ${
                    star <= rating ? "text-amber-400" : "text-zinc-300"
                  }`}
                >
                  <Star aria-hidden className="inline-block align-middle" size="1.1em" fill="currentColor" />
                </button>
              ))}
            </div>
            <input className="w-full rounded-lg border p-2" maxLength={400} placeholder="Optional review for your rider" value={feedback} onChange={e=>setFeedback(e.target.value)}/>
            <button type="button" className="rounded-lg bg-emerald-800 px-4 py-2 text-white disabled:opacity-50" disabled={!rating} onClick={async()=>{try{await api.reviewRider(order.id,rating,feedback);setSubmitted(true)}catch(e){setReviewError(e instanceof Error?e.message:"Could not save review")}}}>Submit review</button>{reviewError}
          </div>
        )}

        {/* Order Items */}
        <div className="mt-4 space-y-1.5 border-t border-[#BCEAD0]/70 pt-3 text-xs text-zinc-700">
          {order.items.map((item) => (
            <div key={item.productId} className="flex justify-between">
              <span>
                <Artwork item={item} size={16} /> {item.name} × {item.quantity}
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
                <Receipt aria-hidden className="inline-block align-middle" size="1.1em" /> Receipt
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
                {copiedLink ? <>✓ Copied</> : <><UiLink aria-hidden className="inline-block align-middle" size="1.1em" /> Share</>}
              </button>
              <button
                type="button"
                onClick={() => setClaimOpen((v) => !v)}
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
              >
                <LifeBuoy aria-hidden className="inline-block align-middle" size="1.1em" /> Report Issue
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
                setClaimStatus("Claim submitted! Our team will review your request.");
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
              Request order support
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

function MeetingPoint({id}:{id:string}){
  const [on,setOn]=useState(false);
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    if(!on)return;
    let active=true;
    let pending=Promise.resolve();
    function stop(reason:string){if(active){setNotice(reason);setOn(false)}}
    function send(){
      if(!navigator.geolocation)return stop("GPS unavailable");
      navigator.geolocation.getCurrentPosition(pos=>{
        if(!active)return;
        pending=api.sharePosition(id,{lat:pos.coords.latitude,lng:pos.coords.longitude}).then(()=>{
          if(active)setNotice("Sharing with the assigned rider while this view is open.");
        }).catch(e=>stop(e instanceof Error?e.message:"Sharing failed"));
      },()=>stop("Allow location access to share."),{enableHighAccuracy:true,timeout:10000});
    }
    send();
    const timer=setInterval(send,15000);
    return ()=>{active=false;clearInterval(timer);void pending.then(()=>api.sharePosition(id,null)).catch(()=>{})};
  },[id,on]);
  return <div className="my-2 text-xs"><button type="button" className="rounded-xl border bg-white p-3 font-bold" onClick={()=>{setNotice("");setOn(!on)}}>{on?"Stop sharing":"Share my live GPS with rider"}</button> {notice||"Optional · Within 250 m of your pin"}</div>
}
