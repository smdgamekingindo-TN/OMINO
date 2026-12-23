"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatInr, type OrderStatus } from "@omino/shared";
import { AuthHero, PasswordStrength, SuccessCheck } from "@/components/AuthBits";
import { CartDrawer } from "@/components/CartDrawer";
import { OtpInput } from "@/components/OtpInput";
import { LiveOrderTracker } from "@/components/LiveOrderTracker";
import { MobileBottomBar } from "@/components/MobileBottomBar";
import { useOmino } from "@/components/OminoProvider";
import { PincodeModal } from "@/components/PincodeModal";
import { WebHeader } from "@/components/WebHeader";

const STATUS_STEPS: { id: OrderStatus; label: string }[] = [
  { id: "placed", label: "Order placed" },
  { id: "packing", label: "Packing crate" },
  { id: "out_for_delivery", label: "Out for delivery" },
  { id: "delivered", label: "Delivered" },
];

export default function OrdersPage() {
  const {
    user,
    orders,
    addresses,
    logout,
    updateProfile,
    subscribePass,
    saveAddress,
    removeAddress,
    cancelOrder,
    reorder,
    refreshOrders,
    register,
    verifyEmailOtp,
    login,
    forgotPassword,
    requestLegacyEmailMigration,
    verifyLegacyEmailMigration,
    legacyRequestPhoneOtp,
    legacyVerifyPhoneOtp,
  } = useOmino();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [otp, setOtp] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register" | "verify" | "forgot" | "legacy-phone" | "legacy-verify">("login");
  const [legacyPhone, setLegacyPhone] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [devOtp, setDevOtp] = useState("");
  const [migrationEmail, setMigrationEmail] = useState("");
  const [migrationPassword, setMigrationPassword] = useState("");
  const [migrationCode, setMigrationCode] = useState("");
  const [migrationSent, setMigrationSent] = useState(false);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationDevOtp, setMigrationDevOtp] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [errNonce, setErrNonce] = useState(0);
  const [forgotSent, setForgotSent] = useState(false);
  const [nameInput, setNameInput] = useState(user?.name ?? "");
  const [addingAddr, setAddingAddr] = useState(false);
  const [addrLine1, setAddrLine1] = useState("");
  const [addrPin, setAddrPin] = useState("560034");
  const [addrErr, setAddrErr] = useState<string | null>(null);

  const [pincodeOpen, setPincodeOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    setNameInput(user?.name ?? "");
  }, [user?.name]);

  useEffect(() => {
    if (!user) return;
    refreshOrders().catch(() => undefined);
    const timer = setInterval(() => {
      refreshOrders().catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [user, refreshOrders]);

  async function handleAuth(event: React.FormEvent) {
    event.preventDefault();
    setErr(null);
    setAuthBusy(true);
    try {
      if (authMode === "register") {
        const result = await register(email.trim().toLowerCase(), password, fullName.trim() || undefined);
        setDevOtp(result.devOtp ?? "");
        setAuthMode("verify");
      } else if (authMode === "verify") {
        await verifyEmailOtp(email.trim().toLowerCase(), otp.trim());
        setOtp("");
      } else if (authMode === "forgot") {
        await forgotPassword(email.trim().toLowerCase());
        setForgotSent(true);
      } else if (authMode === "legacy-phone") {
        const result = await legacyRequestPhoneOtp(legacyPhone.trim());
        setDevOtp(result.devOtp ?? "");
        setAuthMode("legacy-verify");
      } else if (authMode === "legacy-verify") {
        await legacyVerifyPhoneOtp(legacyPhone.trim(), otp.trim());
        setOtp("");
      } else {
        await login(email.trim().toLowerCase(), password);
      }
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Authentication failed");
      setErrNonce((n) => n + 1);
    } finally {
      setAuthBusy(false);
    }
  }

  function switchAuthMode(next: typeof authMode) {
    setAuthMode(next);
    setErr(null);
    setOtp("");
    setDevOtp("");
    if (next !== "forgot") setForgotSent(false);
  }

  async function handleMigration() {
    setErr(null);
    setMigrationBusy(true);
    try {
      if (!migrationSent) {
        const result = await requestLegacyEmailMigration(migrationEmail.trim().toLowerCase());
        setMigrationDevOtp(result.devOtp ?? "");
        setMigrationSent(true);
      } else {
        await verifyLegacyEmailMigration(
          migrationEmail.trim().toLowerCase(),
          migrationCode.trim(),
          migrationPassword,
        );
        setMigrationSent(false);
        setMigrationCode("");
        setMigrationPassword("");
      }
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Account migration failed");
    } finally {
      setMigrationBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F7FD] pb-28 md:pb-12">
      <WebHeader
        onOpenPincode={() => setPincodeOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onOpenOrders={() => undefined}
      />

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-[#1F1F1F] sm:text-2xl">
              My Orders &amp; Account
            </h1>
            {user && (
              <p className="text-xs text-zinc-500">
                Signed in as {user.email ?? user.phone}
              </p>
            )}
          </div>
          {user && (
            <button
              type="button"
              onClick={logout}
              className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-50"
            >
              Logout
            </button>
          )}
        </div>

        {!user ? (
          <div className="omino-fade-up overflow-hidden rounded-3xl border border-[#E8E5F2] bg-white shadow-[0_18px_50px_rgba(31,24,76,.08)]">
            <AuthHero
              mode={authMode}
              compact={authMode === "verify" || authMode === "legacy-verify" || authMode === "forgot"}
            />
            <div className="p-5 sm:p-6">
              {(authMode === "login" || authMode === "register") && (
                <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#F4F2FC] p-1 text-xs font-extrabold">
                  {(["login", "register"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => switchAuthMode(m)}
                      className={`rounded-xl py-2 transition-all duration-200 ${
                        authMode === m ? "bg-white text-[#6554D9] shadow-sm" : "text-[#706D83] hover:text-[#19172B]"
                      }`}
                    >
                      {m === "login" ? "Login" : "Create account"}
                    </button>
                  ))}
                </div>
              )}

              {authMode === "forgot" ? (
                forgotSent ? (
                  <div className="omino-fade-up space-y-3 text-center">
                    <SuccessCheck
                      tone="violet"
                      title="Reset link sent"
                      message={`If ${email.trim() || "that email"} has an OMINO account, a password reset link is on its way.`}
                    />
                    <button
                      type="button"
                      onClick={() => switchAuthMode("login")}
                      className="w-full rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105"
                    >
                      Back to login
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleAuth} className="omino-fade-up mt-4 space-y-3">
                    <input type="email" autoComplete="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" className="omino-auth-input" />
                    {err && (
                      <p key={errNonce} role="alert" className="omino-shake rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{err}</p>
                    )}
                    <button type="submit" disabled={authBusy || !email.trim()} className="w-full rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105 active:scale-[.985] disabled:opacity-50">
                      {authBusy ? "Sending..." : "Send reset link"}
                    </button>
                    <button type="button" onClick={() => switchAuthMode("login")} className="block w-full text-center text-xs font-bold text-[#6554D9] hover:underline">← Back to login</button>
                  </form>
                )
              ) : authMode === "verify" || authMode === "legacy-verify" ? (
                <form onSubmit={handleAuth} className="omino-fade-up mt-4 space-y-4">
                  <p className="text-center text-xs text-[#706D83]">
                    Code sent to <b className="text-[#19172B]">{authMode === "verify" ? email.trim() : legacyPhone ? `+91 ${legacyPhone}` : "your mobile"}</b>
                  </p>
                  <OtpInput value={otp} onChange={setOtp} disabled={authBusy} invalid={!!err} />
                  {err && (
                    <p key={errNonce} role="alert" className="omino-shake rounded-xl bg-red-50 px-3 py-2 text-center text-xs font-semibold text-red-600">{err}</p>
                  )}
                  {devOtp && (
                    <button type="button" onClick={() => setOtp(devOtp)} className="mx-auto block rounded-full bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-800">
                      Development OTP: {devOtp} · tap to autofill
                    </button>
                  )}
                  <button type="submit" disabled={authBusy || otp.length !== 6} className="w-full rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105 active:scale-[.985] disabled:opacity-50">
                    {authBusy ? "Verifying..." : authMode === "verify" ? "Verify email" : "Verify existing account"}
                  </button>
                  <button type="button" onClick={() => switchAuthMode("login")} className="block w-full text-center text-xs font-bold text-[#6554D9] hover:underline">← Back to login</button>
                </form>
              ) : (
                <form key={authMode} onSubmit={handleAuth} className="omino-fade-up mt-4 space-y-3">
                  {authMode === "register" && (
                    <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name (optional)" autoComplete="name" className="omino-auth-input" />
                  )}
                  {authMode.startsWith("legacy-") ? (
                    <input type="tel" inputMode="numeric" maxLength={10} value={legacyPhone} onChange={(e) => setLegacyPhone(e.target.value.replace(/\D/g, ""))} placeholder="Existing 10-digit mobile number" autoComplete="tel" className="omino-auth-input" />
                  ) : (
                    <input type="email" autoComplete="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" className="omino-auth-input" />
                  )}
                  {authMode === "register" && (
                    <input type="password" autoComplete="new-password" minLength={10} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (minimum 10 characters)" className="omino-auth-input" />
                  )}
                  {authMode === "login" && (
                    <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="omino-auth-input" />
                  )}
                  {authMode === "register" && <PasswordStrength password={password} />}
                  {err && (
                    <p key={errNonce} role="alert" className="omino-shake rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">{err}</p>
                  )}
                  <button type="submit" disabled={authBusy || (authMode === "legacy-phone" && legacyPhone.length !== 10)} className="w-full rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105 active:scale-[.985] disabled:opacity-50">
                    {authBusy ? "Please wait..." : authMode === "register" ? "Create account" : authMode === "legacy-phone" ? "Send migration OTP" : "Login"}
                  </button>
                </form>
              )}

              {(authMode === "login" || authMode === "register") && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs font-bold text-[#6554D9]">
                  {authMode === "login" ? (
                    <>
                      <button type="button" onClick={() => switchAuthMode("forgot")} className="hover:underline">Forgot password?</button>
                      <span className="text-[#D7D1EE]">·</span>
                      <button type="button" onClick={() => switchAuthMode("legacy-phone")} className="hover:underline">Migrate an existing phone account</button>
                    </>
                  ) : (
                    <button type="button" onClick={() => switchAuthMode("login")} className="hover:underline">Already have an account? Login</button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (

          <>
            {!user.email && (
              <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <h2 className="text-sm font-extrabold text-amber-950">Secure your existing account</h2>
                <p className="text-xs text-amber-900">Verify an email and set a password. Your existing orders, wallet and addresses stay on this same account.</p>
                <input type="email" autoCapitalize="none" value={migrationEmail} onChange={(e) => setMigrationEmail(e.target.value)} placeholder="New email address" className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-sm" />
                {migrationSent && (
                  <>
                    <input inputMode="numeric" maxLength={6} value={migrationCode} onChange={(e) => setMigrationCode(e.target.value.replace(/\D/g, ""))} placeholder="6-digit email code" className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-sm" />
                    <input type="password" minLength={10} value={migrationPassword} onChange={(e) => setMigrationPassword(e.target.value)} placeholder="New password (10+ characters)" className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-sm" />
                    {migrationDevOtp && <p className="text-xs font-semibold text-amber-900">Development OTP: {migrationDevOtp}</p>}
                  </>
                )}
                <button type="button" disabled={migrationBusy || !migrationEmail.trim() || (migrationSent && (migrationCode.length !== 6 || migrationPassword.length < 10))} onClick={handleMigration} className="rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">
                  {migrationBusy ? "Please wait..." : migrationSent ? "Verify email and set password" : "Send email verification code"}
                </button>
                {err && <p className="text-xs font-semibold text-red-600">{err}</p>}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#BCEAD0] bg-[#ECFDF3] p-4 shadow-xs">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0C831F]">
                    OMINO Wallet
                  </span>
                  {user.hasOminoPass && (
                    <span className="rounded-full bg-[#F8CB46] px-2 py-0.5 text-[10px] font-black text-[#14181F]">
                      ✨ PASS ACTIVE
                    </span>
                  )}
                </div>
                <div className="tabular-nums text-2xl font-black text-[#14181F]">
                  {formatInr(user.walletBalancePaise)}
                </div>
              </div>
              <p className="text-xs text-zinc-500">Wallet top-ups are temporarily unavailable. Orders currently support Cash on Delivery.</p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (nameInput.trim()) await updateProfile(nameInput.trim());
              }}
              className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Your display name"
                className="flex-1 rounded-xl border border-zinc-300 px-3.5 py-2 text-sm focus:border-[#0C831F] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!nameInput.trim()}
                className="rounded-xl bg-[#0C831F] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50"
              >
                Save profile
              </button>
            </form>

            <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#14181F]">
                  Saved Addresses ({addresses.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setAddingAddr((v) => !v)}
                  className="text-xs font-extrabold text-[#0C831F] hover:underline"
                >
                  {addingAddr ? "Cancel" : "+ Add address"}
                </button>
              </div>
              {addingAddr && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setAddrErr(null);
                    try {
                      await saveAddress({
                        label: "Home",
                        line1: addrLine1.trim(),
                        line2: "",
                        landmark: "",
                        pincode: addrPin.trim(),
                        city: "Bengaluru",
                      });
                      setAddrLine1("");
                      setAddingAddr(false);
                    } catch (err) {
                      setAddrErr(
                        err instanceof Error ? err.message : "Invalid address",
                      );
                    }
                  }}
                  className="flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="text"
                    required
                    value={addrLine1}
                    onChange={(e) => setAddrLine1(e.target.value)}
                    placeholder="Flat / House / Street"
                    className="flex-1 rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    maxLength={6}
                    value={addrPin}
                    onChange={(e) =>
                      setAddrPin(e.target.value.replace(/\D/g, ""))
                    }
                    placeholder="Pincode"
                    className="w-28 rounded-xl border border-zinc-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#0C831F] px-4 py-2 text-xs font-extrabold text-white"
                  >
                    Save
                  </button>
                </form>
              )}
              {addrErr && (
                <p className="text-xs font-semibold text-red-600">{addrErr}</p>
              )}
              {addresses.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {addresses.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-xs"
                    >
                      <div>
                        <div className="font-bold text-zinc-900">
                          {a.label} · {a.pincode}
                        </div>
                        <div className="text-zinc-600">{a.line1}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          setAddrErr(null);
                          try {
                            await removeAddress(a.id);
                          } catch (err) {
                            setAddrErr(
                              err instanceof Error
                                ? err.message
                                : "Cannot delete address",
                            );
                          }
                        }}
                        className="text-[11px] font-bold text-red-500 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {orders.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200 bg-white p-10 text-center shadow-sm">
                <div className="text-4xl">📦</div>
                <p className="mt-2 text-sm font-bold text-zinc-900">
                  No orders placed yet
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Your live deliveries and receipts will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders[0] && (
                  <LiveOrderTracker
                    order={orders[0]}
                    onCancel={() => {
                      cancelOrder(orders[0].id).catch(() => undefined);
                    }}
                    onReorder={async () => {
                      await reorder(orders[0]);
                      setCartOpen(true);
                    }}
                  />
                )}
                {orders.slice(1).map((order) => {
                  const activeIdx = STATUS_STEPS.findIndex(
                    (s) => s.id === order.status,
                  );
                  return (
                    <div
                      key={order.id}
                      className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold uppercase tracking-wider text-[#0C831F]">
                            {order.status === "delivered"
                              ? "Delivered"
                              : `Arriving in ${order.etaMinutes} mins`}
                          </div>
                          <h2 className="text-base font-extrabold text-zinc-900">
                            Order #{order.id.slice(0, 8)}
                          </h2>
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/track?id=${encodeURIComponent(order.id)}`}
                            className="text-xs font-bold text-[#0C831F] hover:underline"
                          >
                            Track →
                          </Link>
                          <span className="rounded-full bg-[#F1FBF3] px-3 py-1 text-xs font-extrabold text-[#0C831F]">
                            {formatInr(order.bill.grandTotalPaise)}
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-4 gap-2">
                        {STATUS_STEPS.map((step, idx) => {
                          const done = idx <= activeIdx;
                          return (
                            <div key={step.id} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full ${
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

                      <div className="mt-4 space-y-1.5 border-t border-zinc-100 pt-3 text-xs text-zinc-700">
                        {order.items.map((item) => (
                          <div
                            key={item.productId}
                            className="flex justify-between"
                          >
                            <span>
                              {item.emoji} {item.name} × {item.quantity}
                            </span>
                            <span className="font-semibold">
                              {formatInr(item.pricePaise * item.quantity)}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3 text-xs text-zinc-500">
                        <span>
                          {order.address.label} · {order.address.pincode}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await reorder(order);
                            setCartOpen(true);
                          }}
                          className="rounded-xl bg-[#0C831F] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#096b19]"
                        >
                          Reorder items
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      <MobileBottomBar onOpenCart={() => setCartOpen(true)} />
      <PincodeModal open={pincodeOpen} onClose={() => setPincodeOpen(false)} />
      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onOrderPlaced={() => refreshOrders()}
      />
    </div>
  );
}
