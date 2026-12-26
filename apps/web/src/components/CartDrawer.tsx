"use client";
import { PasswordInput } from "@/components/PasswordInput";

import { Gift, ShoppingCart, Sparkles, Timer } from "lucide-react";
import { Artwork } from "@/components/Artwork";
import { useEffect, useMemo, useState } from "react";
import {
  AVAILABLE_COUPONS,
  ApiError,
  type Bill,
  DELIVERY_FEE_PAISE,
  FREE_DELIVERY_THRESHOLD_PAISE,
  formatInr,
  type DynamicCoupon,
} from "@omino/shared";
import { api } from "@/lib/api";
import { resolveArea } from "./PincodeModal";
import { useOmino } from "./OminoProvider";

export function CartDrawer({
  open,
  onClose,
  onOrderPlaced,
}: {
  open: boolean;
  onClose: () => void;
  onOrderPlaced: (orderId: string) => void;
}) {
  const {
    home,
    cart,
    user,
    addresses,
    pincode,
    serviceability,
    couponCode,
    setCouponCode,
    tipPaise,
    setTipPaise,
    setItemQty,
    clearCart,
    register,
    requestEmailOtp,
    verifyEmailOtp,
    login,
    legacyRequestPhoneOtp,
    legacyVerifyPhoneOtp,
    forgotPassword,
    saveAddress,
    editAddress,
    placeOrder,
  } = useOmino();

  const [legacyPhone, setLegacyPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register" | "verify" | "forgot" | "legacy-phone" | "legacy-verify">("login");
  const [otp, setOtp] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [addingAddress, setAddingAddress] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addrLabel, setAddrLabel] = useState("Home");
  const [addrLine1, setAddrLine1] = useState("");
  const [addrLine2, setAddrLine2] = useState("");
  const [addrLandmark, setAddrLandmark] = useState("");
  const [name,setNameForDelivery]=useState<string|null>(null);
  const [phoneForDelivery,setPhoneForDelivery]=useState<string|null>(null);
  useEffect(()=>{setNameForDelivery(null);setPhoneForDelivery(null)},[user?.id]);
  const recipient={name:name??user?.name??"",phone:phoneForDelivery??(user?.phone??"").replace(/^\+91/,"")};
  const [deliveryPoint, setDeliveryPoint] = useState<{lat:number;lng:number}>();
  const [addrPincode, setAddrPincode] = useState(pincode);
  const [addrBusy, setAddrBusy] = useState(false);
  const [addrError, setAddrError] = useState<string | null>(null);

  const [couponInput, setCouponInput] = useState(couponCode ?? "");
  const [dynamicCoupons, setDynamicCoupons] = useState<DynamicCoupon[]>([]);
  const [instructions, setInstructions] = useState("");
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  useEffect(() => {
    setAddrPincode(pincode);
  }, [pincode]);

  useEffect(() => {
    if (addresses.length > 0 && !addresses.some(a=>a.id===selectedAddressId)) {
      setSelectedAddressId(addresses[0].id);
    }
  }, [addresses, selectedAddressId]);

  useEffect(() => {
    if (!open) return;
    api
      .coupons()
      .then((res) => setDynamicCoupons(res.coupons))
      .catch(() => undefined);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const allCoupons = useMemo(() => {
    const seen = new Set(AVAILABLE_COUPONS.map((c) => c.code));
    const merged = [
      ...AVAILABLE_COUPONS.map((c) => ({
        code: c.code,
        label: c.label,
        description: c.description,
        minOrderPaise: c.minOrderPaise,
      })),
    ];
    for (const d of dynamicCoupons) {
      if (!seen.has(d.code)) {
        seen.add(d.code);
        merged.push({
          code: d.code,
          label: d.label,
          description: d.description,
          minOrderPaise: d.minOrderPaise,
        });
      }
    }
    return merged;
  }, [dynamicCoupons]);

  const items = cart?.items ?? [];
  const rawItemTotal = cart?.bill.itemTotalPaise ?? 0;
  const [retry, setRetry] = useState(0);
  const quoteKey = JSON.stringify([cart, selectedAddressId, couponCode, tipPaise, user?.id, user?.hasOminoPass, retry]);
  const [quote, setQuote] = useState<{ key: string; bill: Bill | null } | null>(null);
  const current = quote?.key === quoteKey ? quote : null;
  const bill = current?.bill;

  useEffect(() => {
    if (!open || !items.length) return;
    let cancelled = false;
    void api.quoteCart(couponCode, tipPaise, selectedAddressId || undefined).then(({ bill }) => {
      if (!cancelled) setQuote({ key: quoteKey, bill });
    }).catch(() => {
      if (!cancelled) setQuote({ key: quoteKey, bill: null });
    });
    return () => { cancelled = true; };
  }, [open, items.length, quoteKey, couponCode, tipPaise]);

  const threshold = bill?.pricing?.freeDeliveryThresholdPaise ?? FREE_DELIVERY_THRESHOLD_PAISE;
  const standardDelivery = bill?.pricing?.deliveryFeePaise ?? DELIVERY_FEE_PAISE;
  const remainingForFree = bill?.deliveryFeePaise === 0 ? 0 : Math.max(0, threshold - rawItemTotal);
  const mrpSavingsPaise = items.reduce(
    (sum, i) =>
      sum + Math.max(0, i.product.mrpPaise - i.product.pricePaise) * i.quantity,
    0,
  );
  const totalSavingsPaise = mrpSavingsPaise + (bill?.discountPaise ?? 0);

  const quickAddons = useMemo(() => {
    const inCartIds = new Set(items.map((i) => i.product.id));
    const bestsellers = home?.shelves[0]?.products ?? [];
    return bestsellers
      .filter((p) => !inCartIds.has(p.id))
      .slice(0, 6);
  }, [home, items]);

  if (!open) return null;

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (authMode === "register") {
        const result = await register(email.trim(), password, fullName.trim() || undefined);
        setOtp(result.devOtp ?? "");
        setAuthMode("verify");
      } else if (authMode === "legacy-phone") {
        const result = await legacyRequestPhoneOtp(legacyPhone.trim());
        setOtp(result.devOtp ?? "");
        setAuthMode("legacy-verify");
      } else if (authMode === "legacy-verify") {
        await legacyVerifyPhoneOtp(legacyPhone.trim(), otp.trim());
        setOtp("");
      } else if (authMode === "forgot") {
        await forgotPassword(email.trim());
        setAuthError("If that account exists, password reset instructions will be sent.");
      } else if (authMode === "verify") {
        await verifyEmailOtp(email.trim(), otp.trim());
        setOtp("");
      } else {
        await login(email.trim(), password);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSaveAddress(e: React.FormEvent) {
    e.preventDefault();
    setAddrBusy(true);
    setAddrError(null);
    const payload = {
      label: addrLabel.trim() || "Home",
      line1: addrLine1.trim(),
      line2: addrLine2.trim(),
      landmark: addrLandmark.trim(),
      pincode: addrPincode.trim(),
      city: serviceability?.city ?? "Kakinada",
      deliveryPoint,
    };
    try {
      const saved = editingAddressId
        ? await editAddress(editingAddressId, payload)
        : await saveAddress(payload);
      setDeliveryPoint(undefined);
      setRetry(n=>n+1);
      setSelectedAddressId(saved.id);
      setAddingAddress(false);
      setEditingAddressId(null);
      setAddrLine1("");
      setAddrLine2("");
      setAddrLandmark("");
    } catch (err) {
      setAddrError(
        err instanceof Error ? err.message : "Could not save address",
      );
    } finally {
      setAddrBusy(false);
    }
  }

  async function handlePlaceOrder() {
    if(!recipient.name.trim()||!(/^[6-9]\d{9}$/).test(recipient.phone)){
      setCheckoutError("Enter the recipient’s name and 10-digit mobile number.");return;
    }
    if (!bill) return;
    if (!selectedAddressId) {
      setCheckoutError("Please select or add a delivery address");
      return;
    }
    setCheckoutBusy(true);
    setCheckoutError(null);
    try {
      const order = await placeOrder({
        recipient,
        addressId: selectedAddressId,
        paymentMethod: "cod",
        couponCode: bill.couponCode ?? undefined,
        expectedTotalPaise: bill.grandTotalPaise,
        tipPaise,
      });
      setCouponCode(null);
      setTipPaise(0);
      onClose();
      onOrderPlaced(order.id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setRetry(n => n + 1);
      setCheckoutError(err instanceof Error ? err.message : "Could not place order");
    } finally {
      setCheckoutBusy(false);
    }
  }
  return (
    <div className="omino-backdrop-in fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]">
      <div className="omino-slide-right flex h-full w-full max-w-[420px] flex-col bg-[#F5F7FD] shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-[#1F1F1F]">My Cart</h2>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-zinc-500 hover:bg-zinc-100 hover:text-red-600"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-2 py-1 text-sm font-bold text-zinc-600 hover:bg-zinc-100"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
          {items.length === 0 ? (
            <div className="space-y-3">
              <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-sm">
                <div className="text-5xl"><ShoppingCart aria-hidden className="inline-block align-middle" size="1.1em" /></div>
                <h3 className="mt-3 text-base font-bold text-zinc-900">
                  You don&apos;t have any items in your cart
                </h3>
                <p className="mt-1 text-xs text-zinc-500">
                  Your favourite items are just a click away.
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-4 rounded-xl bg-[#0C831F] px-5 py-2.5 text-xs font-extrabold text-white"
                >
                  Start Shopping
                </button>
              </div>

              {quickAddons.length > 0 && (
                <div className="rounded-2xl bg-white p-4 shadow-sm">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                    Popular right now
                  </h4>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    {quickAddons.slice(0, 4).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setItemQty(p.id, 1)}
                        className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 p-2 text-left transition hover:border-[#0C831F]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="text-xl"><Artwork item={p} size={26} /></span>
                          <div className="min-w-0">
                            <div className="truncate text-[11px] font-bold text-zinc-900">
                              {p.name}
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              {formatInr(p.pricePaise)}
                            </div>
                          </div>
                        </div>
                        <span className="rounded border border-[#0C831F] bg-[#F7FFF9] px-1.5 py-0.5 text-[10px] font-extrabold text-[#0C831F]">
                          +
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-sm">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EBF8EE] text-lg">
                  <Timer aria-hidden className="inline-block align-middle" size="1.1em" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-extrabold text-[#1F1F1F]">
                    {serviceability?.serviceable
                      ? `Delivery in ${serviceability.etaMinutes} minutes`
                      : "Delivery in 10 minutes"}
                  </div>
                  <div className="text-xs text-[#666666]">
                    Shipment of {cart?.itemCount ?? 0} item
                    {cart?.itemCount === 1 ? "" : "s"} ·{" "}
                    {home?.storeName ?? "OMINO Hub"}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[#C6E9CE] bg-[#F1FBF3] px-4 py-3 text-xs font-medium text-[#0C831F]">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    {!bill ? "Confirming delivery fee…" : remainingForFree > 0 ? (
                      <>
                        Add items worth{" "}
                        <span className="font-extrabold">
                          {formatInr(remainingForFree)}
                        </span>{" "}
                        more for{" "}
                        <span className="font-extrabold">FREE delivery</span>
                      </>
                    ) : (
                      <><Gift aria-hidden className="inline-block align-middle" size="1.1em" /> Yay! You get FREE delivery on this order</>
                    )}
                  </div>
                  {totalSavingsPaise > 0 && (
                    <span className="shrink-0 rounded-full bg-[#0C831F] px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                      Saving {formatInr(totalSavingsPaise)}
                    </span>
                  )}
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#D1FAE5]">
                  <div
                    className="h-full rounded-full bg-[#0C831F] transition-all duration-500 ease-out"
                    style={{
                      width: `${Math.min(
                        100,
                        remainingForFree === 0 ? 100 : Math.round(rawItemTotal * 100 / Math.max(1, threshold)),
                      )}%`,
                    }}
                  />
                </div>
              </div>

              <div className="divide-y divide-zinc-100 rounded-2xl bg-white shadow-sm">
                {items.map(({ product, quantity, lineTotalPaise }) => (
                  <div
                    key={product.id}
                    className="flex items-center gap-3 p-3.5"
                  >
                    <div
                      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-zinc-100 text-2xl"
                      style={{ backgroundColor: product.tint }}
                    >
                      <Artwork item={product} size={44} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-[#1F1F1F]">
                        {product.name}
                      </p>
                      <p className="text-xs text-[#666666]">{product.unit}</p>
                      <p className="mt-0.5 text-xs font-bold text-[#1F1F1F]">
                        {formatInr(lineTotalPaise)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center rounded-lg bg-[#0C831F] text-white">
                        <button
                          type="button"
                          onClick={() => setItemQty(product.id, quantity - 1)}
                          className="rounded-l-lg px-2.5 py-1.5 text-xs font-extrabold hover:bg-[#096b19]"
                        >
                          −
                        </button>
                        <span className="min-w-[1.25rem] text-center text-xs font-extrabold">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setItemQty(product.id, quantity + 1)}
                          className="rounded-r-md px-2.5 py-1.5 text-xs font-extrabold hover:bg-[#096b19]"
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setItemQty(product.id, 0)}
                        aria-label={`Remove ${product.name}`}
                        className="rounded-lg px-1.5 py-1 text-xs text-zinc-400 hover:bg-red-50 hover:text-red-500"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {quickAddons.length > 0 && (
                <div className="rounded-2xl bg-white p-3.5 shadow-sm">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                    Before you checkout
                  </h3>
                  <div className="mt-2.5 flex gap-2.5 overflow-x-auto pb-1">
                    {quickAddons.map((p) => (
                      <div
                        key={p.id}
                        className="flex w-28 shrink-0 flex-col justify-between rounded-xl border border-zinc-200 p-2"
                      >
                        <div>
                          <div
                            className="flex h-14 items-center justify-center rounded-lg text-2xl"
                            style={{ backgroundColor: p.tint }}
                          >
                            <Artwork item={p} size={26} />
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-[11px] font-semibold text-zinc-900">
                            {p.name}
                          </p>
                          <p className="text-[10px] text-zinc-500">{p.unit}</p>
                        </div>
                        <div className="mt-2 flex items-center justify-between">
                          <span className="text-xs font-bold text-zinc-900">
                            {formatInr(p.pricePaise)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setItemQty(p.id, 1)}
                            className="rounded border border-[#0C831F] bg-[#F7FFF9] px-2 py-0.5 text-[10px] font-extrabold text-[#0C831F]"
                          >
                            ADD
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {items.length > 0 && !bill && (
                <div role="status" className="rounded-2xl bg-white p-4 text-sm">
                  {current ? (
                    <>
                      Unable to confirm your bill.{" "}
                      <button type="button" className="underline" onClick={() => setRetry(n => n + 1)}>Retry</button>
                      {couponCode && <button type="button" className="ml-3 underline" onClick={() => setCouponCode(null)}>Remove coupon</button>}
                    </>
                  ) : "Confirming your bill…"}
                </div>
              )}
              {bill && (
                <div className="rounded-2xl bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                      Coupons &amp; Offers
                    </h3>
                    {bill.couponCode && (
                      <button
                        type="button"
                        onClick={() => {
                          setCouponCode(null);
                          setCouponInput("");
                        }}
                        className="text-[11px] font-bold text-red-600 hover:underline"
                      >
                        Remove {bill.couponCode}
                      </button>
                    )}
                  </div>

                  <div className="mt-2 flex gap-2">
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) =>
                        setCouponInput(e.target.value.toUpperCase())
                      }
                      placeholder="Enter code (e.g. OMINO50)"
                      className="flex-1 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-semibold uppercase focus:border-[#0C831F] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setCouponCode(couponInput.trim() || null)}
                      className="rounded-xl bg-[#0C831F] px-3.5 py-1.5 text-xs font-extrabold text-white"
                    >
                      Apply
                    </button>
                  </div>

                  <div className="mt-2.5 space-y-1.5">
                    {couponCode && !bill.couponCode && <button type="button" className="text-sm font-bold text-red-700" onClick={()=>setCouponCode(null)}>Coupon not eligible · Remove</button>}
                    {allCoupons.map((c) => {
                      const eligible = rawItemTotal >= c.minOrderPaise;
                      const applied = bill.couponCode === c.code;
                      return (
                        <button
                          key={c.code}
                          type="button"
                          disabled={!eligible}
                          onClick={() => {
                            setCouponCode(applied ? null : c.code);
                            setCouponInput(applied ? "" : c.code);
                          }}
                          className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                            applied
                              ? "border-[#0C831F] bg-[#F1FBF3]"
                              : eligible
                                ? "border-zinc-200 hover:border-[#0C831F]/40"
                                : "border-zinc-100 bg-zinc-50 opacity-55"
                          }`}
                        >
                          <div>
                            <div className="font-extrabold text-zinc-900">
                              {c.code} · {c.label}
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              {c.description}
                            </div>
                          </div>
                          <span className="text-[11px] font-extrabold text-[#0C831F]">
                            {applied ? "APPLIED" : eligible ? "APPLY" : "LOCKED"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                  Tip your delivery partner
                </h3>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  100% of your tip goes directly to your OMINO rider.
                </p>
                <div className="mt-2.5 flex gap-2">
                  {[1000, 2000, 3000, 5000].map((amt) => {
                    const active = tipPaise === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTipPaise(active ? 0 : amt)}
                        className={`flex-1 rounded-xl border py-1.5 text-xs font-bold transition ${
                          active
                            ? "border-[#0C831F] bg-[#F1FBF3] text-[#0C831F]"
                            : "border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                        }`}
                      >
                        {formatInr(amt)}
                      </button>
                    );
                  })}
                </div>


                <h4 className="mt-3.5 text-xs font-extrabold uppercase tracking-wider text-zinc-500">
                  Delivery instructions
                </h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    "Leave at door",
                    "Don't ring bell",
                    "Call on arrival",
                  ].map((note) => (
                    <button
                      key={note}
                      type="button"
                      onClick={() =>
                        setInstructions(instructions === note ? "" : note)
                      }
                      className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                        instructions === note
                          ? "border-[#0C831F] bg-[#F1FBF3] text-[#0C831F]"
                          : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                      }`}
                    >
                      {note}
                    </button>
                  ))}
                </div>
              </div>

              {bill && (
                <div className="rounded-2xl bg-white p-4 text-xs shadow-sm">
                  <h3 className="text-sm font-extrabold text-[#1F1F1F]">
                    Bill details
                  </h3>
                  <div className="mt-2.5 space-y-2 text-[#444444]">
                    <div className="flex justify-between">
                      <span>Items total</span>
                      <span className="font-semibold text-[#1F1F1F]">
                        {formatInr(bill.itemTotalPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Delivery charge</span>
                      <span className="font-semibold text-[#1F1F1F]">
                        {bill.deliveryFeePaise === 0 ? (
                          <span>
                            <span className="mr-1.5 text-zinc-400 line-through">
                              {formatInr(standardDelivery)}
                            </span>
                            <span className="font-extrabold text-[#2563EB]">
                              FREE
                            </span>
                          </span>
                        ) : (
                          formatInr(bill.deliveryFeePaise)
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Handling charge</span>
                      <span className="font-semibold text-[#1F1F1F]">
                        {formatInr(bill.handlingFeePaise)}
                      </span>
                    </div>
                    {bill.needsDeliveryPoint && <p role="status" className="text-amber-800">Estimated total. Add or edit an address using current location to confirm the delivery fee.</p>}
                    {!!bill.distanceChargePaise && <p className="text-xs">Delivery includes {formatInr(bill.distanceChargePaise)} for distance ({(bill.distanceMeters ?? 0)/1000} km).</p>}
                    {!!bill.itemChargePaise && <p className="text-xs">Handling includes {formatInr(bill.itemChargePaise)} for extra units.</p>}
                    {bill.smallCartFeePaise > 0 && (
                      <div className="flex justify-between">
                        <span>Small cart charge</span>
                        <span className="font-semibold text-[#1F1F1F]">
                          {formatInr(bill.smallCartFeePaise)}
                        </span>
                      </div>
                    )}
                    {bill.tipPaise > 0 && (
                      <div className="flex justify-between">
                        <span>Rider tip</span>
                        <span className="font-semibold text-[#1F1F1F]">
                          {formatInr(bill.tipPaise)}
                        </span>
                      </div>
                    )}
                    {bill.discountPaise > 0 && (
                      <div className="flex justify-between text-[#0C831F]">
                        <span>Coupon ({bill.couponCode})</span>
                        <span className="font-extrabold">
                          −{formatInr(bill.discountPaise)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-zinc-100 pt-2.5 text-sm font-extrabold text-[#1F1F1F]">
                      <span>Grand total</span>
                      <span>{formatInr(bill.grandTotalPaise)}</span>
                    </div>
                  </div>
                </div>
              )}

              {!user ? (
                <div className="omino-fade-up rounded-2xl bg-white p-4 shadow-sm sm:p-5">
                  <h3 className="text-sm font-extrabold text-[#1F1F1F]">
                    Login to proceed
                  </h3>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Sign in or create an account using your email address.
                  </p>
                  <form onSubmit={handleAuth} className="mt-3 space-y-2">
                    {authMode === "register" && (
                      <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name (optional)" className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm" />
                    )}
                    {authMode.startsWith("legacy-") ? <input type="tel" required maxLength={10} value={legacyPhone} onChange={(e) => setLegacyPhone(e.target.value.replace(/\\D/g, ""))} placeholder="Existing 10-digit mobile number" className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm" /> : <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" autoComplete="email" className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm" />}
                    {authMode !== "verify" && authMode !== "forgot" && !authMode.startsWith("legacy-") && (
                      <PasswordInput key={authMode} required minLength={authMode === "register" ? 10 : 1} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={authMode === "register" ? "Password (minimum 10 characters)" : "Password"} autoComplete={authMode === "register" ? "new-password" : "current-password"} className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm" />
                    )}
                    {(authMode === "verify" || authMode === "legacy-verify") && (
                      <input inputMode="numeric" maxLength={6} required value={otp} onChange={(e) => setOtp(e.target.value.replace(/\\D/g, ""))} placeholder="6-digit email code" className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm" />
                    )}
                    <button type="submit" disabled={authBusy || (authMode.startsWith("legacy-") ? (authMode === "legacy-phone" ? legacyPhone.length !== 10 : otp.length !== 6) : !email.trim() || (authMode === "verify" ? otp.length !== 6 : authMode === "forgot" ? false : !password))} className="w-full rounded-xl bg-[#0C831F] px-5 py-3 text-xs font-extrabold text-white disabled:opacity-50">
                      {authBusy ? "Please wait..." : authMode === "legacy-phone" ? "Send SMS / WhatsApp OTP" : authMode === "legacy-verify" ? "Verify existing account" : authMode === "verify" ? "Verify email" : authMode === "register" ? "Create account" : authMode === "forgot" ? "Send reset link" : "Login"}
                    </button>
                  </form>
                  <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold text-[#0C831F]">
                    {authMode === "login" ? (
                      <><button type="button" onClick={() => setAuthMode("register")}>Create an account</button><button type="button" onClick={() => setAuthMode("forgot")}>Forgot password?</button><button type="button" onClick={() => setAuthMode("legacy-phone")}>Existing customer? Phone OTP</button></>
                    ) : authMode === "register" || authMode === "forgot" || authMode.startsWith("legacy-") ? (
                      <button type="button" onClick={() => setAuthMode("login")}>Back to login</button>
                    ) : (
                      <button type="button" onClick={() => setAuthMode("register")}>Back</button>
                    )}
                  </div>
                  {authError && (
                    <p className="mt-2 text-xs font-medium text-red-600">
                      {authError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-extrabold text-[#1F1F1F]">
                      Delivering to
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setDeliveryPoint(undefined);
                        setAddingAddress((v) => !v);
                        setEditingAddressId(null);
                        setAddrLabel("Home");
                        setAddrLine1("");
                        setAddrLine2("");
                        setAddrLandmark("");
                        setAddrPincode(pincode);
                      }}
                      className="text-xs font-extrabold text-[#0C831F] hover:underline"
                    >
                      {addingAddress ? "Cancel" : "+ Add new"}
                    </button>
                  </div>

                  {addingAddress || addresses.length === 0 ? (
                    <form onSubmit={handleSaveAddress} className="space-y-2.5">
                      <button type="button" disabled={addrBusy} className="w-full rounded-xl bg-green-50 py-3 text-sm font-bold text-green-800"
                        onClick={async () => {
                          setAddrError(null);
                          setDeliveryPoint(undefined);
                          setAddrBusy(true);
                          try {
                            const {coords} = await new Promise<GeolocationPosition>((ok,fail) =>
                              navigator.geolocation.getCurrentPosition(ok,fail,{enableHighAccuracy:true,maximumAge:0,timeout:15000}));
                            if (coords.accuracy > 500) throw Error("Enable precise location and try again.");
                            const point = {lat:coords.latitude,lng:coords.longitude};
                            const match = await api.checkPoint(point);
                            if (match && !match.serviceable) throw Error(match.message);
                            const postal = await resolveArea(coords);
                            if (postal && !postal.outside) setAddrPincode(postal.pin);
                            setDeliveryPoint(point);
                          } catch (e) {
                            setAddrError(e instanceof Error ? e.message : "Allow location access and try again.");
                          } finally { setAddrBusy(false); }
                        }}>{deliveryPoint ? "Delivery location attached · Refresh" : "Use current location for delivery"}</button>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={addrLabel}
                          onChange={(e) => setAddrLabel(e.target.value)}
                          placeholder="Label (Home/Work)"
                          className="rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:border-[#0C831F] focus:outline-none"
                        />
                        <input
                          type="text"
                          maxLength={6}
                          value={addrPincode}
                          onChange={(e) =>
                            setAddrPincode(e.target.value.replace(/\D/g, ""))
                          }
                          placeholder="Delivery PIN"
                          className="rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:border-[#0C831F] focus:outline-none"
                        />
                      </div>
                      <input
                        type="text"
                        required
                        value={addrLine1}
                        onChange={(e) => setAddrLine1(e.target.value)}
                        placeholder="Flat / House no. / Building"
                        className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:border-[#0C831F] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={addrLine2}
                        onChange={(e) => setAddrLine2(e.target.value)}
                        placeholder="Street / Area (optional)"
                        className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:border-[#0C831F] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={addrLandmark}
                        onChange={(e) => setAddrLandmark(e.target.value)}
                        placeholder="Landmark (optional)"
                        className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs focus:border-[#0C831F] focus:outline-none"
                      />
                      {addrError && (
                        <p className="text-xs font-medium text-red-600">
                          {addrError}
                        </p>
                      )}
                      <button
                        type="submit"
                        disabled={addrBusy}
                        className="w-full rounded-xl bg-zinc-900 py-2 text-xs font-bold text-white hover:bg-zinc-800 disabled:opacity-50"
                      >
                        {addrBusy ? "Saving..." : "Save address"}
                      </button>
                    </form>
                  ) : (
                    <div className="space-y-2">
                      {addresses.map((addr) => (
                        <div
                          key={addr.id}
                          className={`flex items-start justify-between gap-2 rounded-xl border p-2.5 text-xs transition ${
                            selectedAddressId === addr.id
                              ? "border-[#0C831F] bg-[#F7FFF9]"
                              : "border-zinc-200 hover:bg-zinc-50"
                          }`}
                        >
                          <label className="flex flex-1 cursor-pointer items-start gap-2.5">
                            <input
                              type="radio"
                              name="address"
                              checked={selectedAddressId === addr.id}
                              onChange={() => setSelectedAddressId(addr.id)}
                              className="mt-0.5 accent-[#0C831F]"
                            />
                            <div>
                              <div className="font-bold text-zinc-900">
                                {addr.label} · {addr.pincode}
                              </div>
                              <div className="text-zinc-600">
                                {addr.line1}
                                {addr.line2 ? `, ${addr.line2}` : ""}
                                {addr.landmark ? ` (${addr.landmark})` : ""}
                              </div>
                            </div>
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAddressId(addr.id);
                              setDeliveryPoint(undefined);
                              setAddingAddress(true);
                              setAddrLabel(addr.label);
                              setAddrLine1(addr.line1);
                              setAddrLine2(addr.line2);
                              setAddrLandmark(addr.landmark);
                              setAddrPincode(addr.pincode);
                            }}
                            className="shrink-0 font-bold text-[#0C831F] hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pt-2">
                    <fieldset className="mb-4 grid gap-2 text-sm"><legend className="mb-2 font-bold">Who will receive this order?</legend>
                    <input aria-label="Recipient name" placeholder="Recipient name" className="rounded-xl border p-3" maxLength={80} value={recipient.name} onChange={e=>setNameForDelivery(e.target.value)}/>
                    <input aria-label="Recipient mobile" placeholder="10-digit mobile number" className="rounded-xl border p-3" type="tel" value={recipient.phone} onChange={e=>setPhoneForDelivery(e.target.value.replace(/\D/g,"").slice(-10))}/>
                    <small>The rider will call this number at delivery.</small>
                    </fieldset>
                    <h4 className="text-xs font-extrabold text-[#1F1F1F]">Payment method</h4>
                    <div className="mt-2 rounded-2xl border border-[#BFE5C8] bg-[#F1FBF3] p-4">
                      <div className="flex items-center gap-2 text-sm font-extrabold text-[#0C831F]">
                        <span aria-hidden="true">✓</span> Cash on Delivery
                      </div>
                      <p className="mt-1.5 text-xs leading-5 text-zinc-700">
                        To earn your trust, OMINO is starting with Cash on Delivery. Place your order now and pay only when it arrives at your doorstep.
                      </p>
                      <p className="mt-2 text-[11px] font-semibold text-zinc-600">No online payment required.</p>
                    </div>
                  </div>

                  {checkoutError && (
                    <p className="text-xs font-medium text-red-600">
                      {checkoutError}
                    </p>
                  )}
                </div>
              )}

              <div className="rounded-2xl bg-white p-3.5 text-[11px] leading-relaxed text-zinc-500 shadow-sm">
                <span className="font-bold text-zinc-700">
                  Cancellation Policy:
                </span>{" "}
                Orders cannot be cancelled once packed for delivery. In case of
                unexpected delays, a refund will be provided.
              </div>
            </>
          )}
        </div>

        {items.length > 0 && user && bill && (
          <div className="border-t border-zinc-200 bg-white p-3.5">
            <button
              type="button"
              disabled={checkoutBusy || !selectedAddressId || bill.needsDeliveryPoint}
              onClick={handlePlaceOrder}
              className="flex w-full items-center justify-between rounded-xl bg-[#0C831F] px-4 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#096b19] disabled:opacity-50"
            >
              <div className="text-left">
                <div>{formatInr(bill.grandTotalPaise)}</div>
                <div className="text-[10px] font-semibold text-white/80">
                  {totalSavingsPaise > 0
                    ? `TOTAL · SAVING ${formatInr(totalSavingsPaise)}`
                    : "TOTAL"}
                </div>
              </div>
              <span>{checkoutBusy ? "Placing Order..." : "Place Order →"}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
