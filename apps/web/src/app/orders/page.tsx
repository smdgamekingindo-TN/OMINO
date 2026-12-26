"use client";
import { PasswordInput } from "@/components/PasswordInput";

import { Package, Sparkles } from "lucide-react";
import { Artwork } from "@/components/Artwork";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatInr, type OrderStatus } from "@omino/shared";
import { CartDrawer } from "@/components/CartDrawer";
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
  const [nameDraft, setNameDraft] = useState<{ id: string; value: string } | null>(null);
  const nameInput = nameDraft && nameDraft.id === user?.id ? nameDraft.value : user?.name ?? "";
  const [addingAddr, setAddingAddr] = useState(false);
  const [addrLine1, setAddrLine1] = useState("");
  const [addrPin, setAddrPin] = useState("560034");
  const [addrErr, setAddrErr] = useState<string | null>(null);

  const [pincodeOpen, setPincodeOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    refreshOrders().catch(() => undefined);
    const timer = setInterval(() => {
      refreshOrders().catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [user, refreshOrders]);

  const [resetSent, setResetSent] = useState(false);
  function switchMode(mode: typeof authMode) {
    setAuthMode(mode);
    setOtp("");
    setDevOtp("");
    setPassword("");
    setErr(null);
    setResetSent(false);
  }

  async function handleAuth(event: React.FormEvent) {
    event.preventDefault();
    if (authBusy) return;
    setResetSent(false);
    setErr(null);
    setAuthBusy(true);
    try {
      if (authMode === "register") {
        const result = await register(email.trim().toLowerCase(), password, fullName.trim() || undefined);
        setDevOtp(result.devOtp ?? "");
        setPassword("");
        setAuthMode("verify");
      } else if (authMode === "verify") {
        await verifyEmailOtp(email.trim().toLowerCase(), otp.trim());
        switchMode("login");
      } else if (authMode === "forgot") {
        await forgotPassword(email.trim().toLowerCase());
        setResetSent(true);
      } else if (authMode === "legacy-phone") {
        const result = await legacyRequestPhoneOtp(legacyPhone.trim());
        setDevOtp(result.devOtp ?? "");
        setAuthMode("legacy-verify");
      } else if (authMode === "legacy-verify") {
        await legacyVerifyPhoneOtp(legacyPhone.trim(), otp.trim());
        switchMode("login");
      } else {
        await login(email.trim().toLowerCase(), password);
        setPassword("");
      }
    } catch (cause) {
      setErr(cause instanceof Error ? cause.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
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
          <div key={authMode} className="omino-auth rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-extrabold text-[#1F1F1F]">
              {authMode === "register" ? "Create your OMINO account" : authMode === "verify" ? "Verify your email" : authMode === "forgot" ? "Reset your password" : authMode.startsWith("legacy-") ? "Existing customer account migration" : "Login to OMINO"}
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              {{
                login: "Sign in to view orders and manage your account.",
                register: "We’ll send a verification code to your email.",
                verify: "Enter the six-digit code from your email.",
                forgot: "Enter your account email to request a reset link.",
                "legacy-phone": "Enter the phone number linked to your orders.",
                "legacy-verify": "Enter the six-digit code sent to your phone.",
              }[authMode]}
            </p>
            <form onSubmit={handleAuth} className="mt-4 space-y-3">
              {authMode === "register" && (
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name (optional)" className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-[#0C831F] focus:outline-none" />
              )}
              {authMode.startsWith("legacy-") ? (
                <input type="tel" maxLength={10} value={legacyPhone} onChange={(e) => setLegacyPhone(e.target.value.replace(/\D/g, ""))} placeholder="Existing 10-digit mobile number" className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-[#0C831F] focus:outline-none" />
              ) : (
                <input type="email" autoComplete="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-[#0C831F] focus:outline-none" />
              )}
              {authMode === "register" && (
                <PasswordInput key={authMode} autoComplete="new-password" minLength={10} required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (minimum 10 characters)" className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-[#0C831F] focus:outline-none" />
              )}
              {authMode === "login" && (
                <PasswordInput key={authMode} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-[#0C831F] focus:outline-none" />
              )}
              {(authMode === "verify" || authMode === "legacy-verify") && (
                <input autoComplete="one-time-code" aria-label="Six-digit verification code" inputMode="numeric" maxLength={6} required value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} placeholder="6-digit verification code" className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-[#0C831F] focus:outline-none" />
              )}
              <button type="submit" aria-busy={authBusy} disabled={authBusy || (authMode.startsWith("legacy-") && legacyPhone.length !== 10) || ((authMode === "verify" || authMode === "legacy-verify") && otp.length !== 6)} className="w-full rounded-xl bg-[#0C831F] px-5 py-2.5 text-sm font-extrabold text-white disabled:opacity-50">
                {authBusy ? "Please wait..." : authMode === "register" ? "Create account" : authMode === "verify" ? "Verify email" : authMode === "forgot" ? "Send reset link" : authMode === "legacy-phone" ? "Send migration OTP" : authMode === "legacy-verify" ? "Verify existing account" : "Login"}
              </button>
            </form>
            {resetSent && <p role="status" className="omino-auth mt-3 text-sm text-green-700">If that account exists, check your email for a reset link.</p>}
            {devOtp && (authMode === "verify" || authMode === "legacy-verify") && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs font-semibold text-amber-800">Development OTP: {devOtp}</p>}
            <div className="mt-4 flex flex-wrap gap-4 text-xs font-bold text-[#0C831F]">
              {authMode === "login" ? (
                <>
                  <button type="button" disabled={authBusy} onClick={() => switchMode("register")}>Create an account</button>
                  <button type="button" disabled={authBusy} onClick={() => switchMode("forgot")}>Forgot password?</button>
                  <button type="button" disabled={authBusy} onClick={() => switchMode("legacy-phone")}>Migrate an existing phone account</button>
                </>
              ) : (
                <button type="button" disabled={authBusy} onClick={() => switchMode("login")}>Back to login</button>
              )}
            </div>
            {err && <p className="mt-2 text-xs font-semibold text-red-600">{err}</p>}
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
                    <PasswordInput  minLength={10} value={migrationPassword} onChange={(e) => setMigrationPassword(e.target.value)} placeholder="New password (10+ characters)" className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2.5 text-sm" />
                    {migrationDevOtp && <p className="text-xs font-semibold text-amber-900">Development OTP: {migrationDevOtp}</p>}
                  </>
                )}
                <button type="button" disabled={migrationBusy || !migrationEmail.trim() || (migrationSent && (migrationCode.length !== 6 || migrationPassword.length < 10))} onClick={handleMigration} className="rounded-xl bg-amber-700 px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50">
                  {migrationBusy ? "Please wait..." : migrationSent ? "Verify email and set password" : "Send email verification code"}
                </button>
                {err && <p className="text-xs font-semibold text-red-600">{err}</p>}
              </div>
            )}
            <p className="text-xs text-zinc-500">Cash on Delivery only. Wallet payments are paused.</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (nameInput.trim()) {
                  await updateProfile(nameInput.trim());
                  setNameDraft(null);
                }
              }}
              className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameDraft({ id: user.id, value: e.target.value })}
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
                <div className="text-4xl"><Package aria-hidden className="inline-block align-middle" size="1.1em" /></div>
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
                              <Artwork item={item} size={16} /> {item.name} × {item.quantity}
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
