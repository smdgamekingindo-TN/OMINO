"use client";

import { useEffect, useState } from "react";
import { formatInr } from "@omino/shared";
import { AuthHero, PasswordStrength, SuccessCheck } from "./AuthBits";
import { LiveOrderTracker } from "./LiveOrderTracker";
import { useOmino } from "./OminoProvider";
import { OtpInput } from "./OtpInput";

export function OrdersModal({
  open,
  onClose,
  initialOrderId,
  onReorder,
}: {
  open: boolean;
  onClose: () => void;
  initialOrderId?: string | null;
  onReorder?: () => void;
}) {
  const {
    user,
    orders,
    logout,
    updateProfile,
    cancelOrder,
    reorder,
    refreshOrders,
    refreshOrder,
    register,
    verifyEmailOtp,
    login,
    legacyRequestPhoneOtp,
    legacyVerifyPhoneOtp,
    forgotPassword,
    requestLegacyEmailMigration,
    verifyLegacyEmailMigration,
  } = useOmino();

  const [selectedId, setSelectedId] = useState<string | null>(
    initialOrderId ?? null,
  );
  const [nameInput, setNameInput] = useState(user?.name ?? "");
  const [savingName, setSavingName] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [legacyPhone, setLegacyPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [otp, setOtp] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register" | "verify" | "forgot" | "legacy-phone" | "legacy-verify">("login");
  const [migrationEmail, setMigrationEmail] = useState("");
  const [migrationPassword, setMigrationPassword] = useState("");
  const [migrationCode, setMigrationCode] = useState("");
  const [migrationSent, setMigrationSent] = useState(false);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationDevOtp, setMigrationDevOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [errNonce, setErrNonce] = useState(0);
  const [forgotSent, setForgotSent] = useState(false);
  const [devOtp, setDevOtp] = useState("");
  const [celebrate, setCelebrate] = useState(false);

  function showCelebration() {
    setCelebrate(true);
    setTimeout(() => setCelebrate(false), 1400);
  }

  function switchMode(next: typeof authMode) {
    setAuthMode(next);
    setErr(null);
    setOtp("");
    if (next !== "forgot") setForgotSent(false);
  }

  useEffect(() => {
    if (initialOrderId) setSelectedId(initialOrderId);
  }, [initialOrderId]);

  useEffect(() => {
    setNameInput(user?.name ?? "");
  }, [user?.name]);

  useEffect(() => {
    if (!open || !user) return;
    refreshOrders().catch(() => undefined);
  }, [open, user, refreshOrders]);

  const activeOrder =
    orders.find((o) => o.id === selectedId) ?? orders[0] ?? null;

  useEffect(() => {
    if (!open || !activeOrder || activeOrder.status === "delivered") return;
    const timer = setInterval(() => {
      refreshOrder(activeOrder.id).catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [open, activeOrder, refreshOrder]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (authMode === "register") {
        const result = await register(email.trim(), password, fullName.trim() || undefined);
        setDevOtp(result.devOtp ?? "");
        setOtp("");
        setAuthMode("verify");
      } else if (authMode === "legacy-phone") {
        const result = await legacyRequestPhoneOtp(legacyPhone.trim());
        setDevOtp(result.devOtp ?? "");
        setOtp("");
        setAuthMode("legacy-verify");
      } else if (authMode === "legacy-verify") {
        await legacyVerifyPhoneOtp(legacyPhone.trim(), otp.trim());
        setOtp("");
        showCelebration();
      } else if (authMode === "forgot") {
        await forgotPassword(email.trim());
        setForgotSent(true);
      } else if (authMode === "verify") {
        await verifyEmailOtp(email.trim(), otp.trim());
        setOtp("");
        showCelebration();
      } else {
        await login(email.trim(), password);
        showCelebration();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Authentication failed");
      setErrNonce((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="omino-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
      <div className="omino-modal-in relative flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        {celebrate && (
          <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-white/85 backdrop-blur-sm">
            <div className="omino-success-pop flex flex-col items-center">
              <span className="relative flex h-16 w-16 items-center justify-center">
                <span className="omino-burst absolute inset-0 rounded-full bg-[#6554D9]/40" />
                <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-[#6554D9] shadow-lg">
                  <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path className="omino-check-path" d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </span>
              </span>
              <p className="mt-2 text-sm font-black text-[#19172B]">You are signed in!</p>
            </div>
          </div>
        )}
        {user ? (
          <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
            <div>
              <h2 className="text-lg font-bold text-zinc-900">Account &amp; Orders</h2>
              <p className="text-xs text-zinc-500">Signed in as {user.email ?? user.phone}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={logout}
                className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Logout
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-2.5 py-1 text-sm font-bold text-zinc-500 hover:bg-zinc-100"
              >
                ✕
              </button>
            </div>
          </div>
        ) : (
          <div className="relative">
            <AuthHero
              mode={authMode}
              compact={authMode === "verify" || authMode === "legacy-verify" || authMode === "forgot"}
              right={
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close login"
                  className="rounded-full bg-white/20 px-2.5 py-1 text-sm font-bold text-white backdrop-blur-sm transition hover:bg-white/30"
                >
                  ✕
                </button>
              }
            />
          </div>
        )}

        <div className={`flex-1 overflow-y-auto omino-scroll-thin ${user ? "p-6" : "p-5 sm:p-6"}`}>
          {user && !user.email && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <h3 className="text-sm font-bold text-zinc-900">Secure your existing account</h3>
              <p className="mt-1 text-xs text-zinc-600">Verify an email and set a password. Your existing orders, wallet and addresses stay on this same account.</p>
              <form className="mt-3 space-y-2" onSubmit={async (e) => {
                e.preventDefault(); setMigrationBusy(true); setErr(null);
                try {
                  if (!migrationSent) {
                    const result = await requestLegacyEmailMigration(migrationEmail.trim());
                    setMigrationDevOtp(result.devOtp ?? ""); setMigrationSent(true);
                  } else {
                    await verifyLegacyEmailMigration(migrationEmail.trim(), migrationCode.trim(), migrationPassword);
                    setMigrationSent(false);
                  }
                } catch (error) { setErr(error instanceof Error ? error.message : "Account migration failed"); }
                finally { setMigrationBusy(false); }
              }}>
                <input type="email" required value={migrationEmail} onChange={(e) => setMigrationEmail(e.target.value)} placeholder="New email address" className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
                {migrationSent && <>
                  <input inputMode="numeric" maxLength={6} required value={migrationCode} onChange={(e) => setMigrationCode(e.target.value.replace(/\\D/g, ""))} placeholder="6-digit email code" className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
                  <input type="password" minLength={10} required value={migrationPassword} onChange={(e) => setMigrationPassword(e.target.value)} placeholder="New password (10+ characters)" className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
                  {migrationDevOtp && <p className="text-xs text-amber-800">Development OTP: {migrationDevOtp}</p>}
                </>}
                <button disabled={migrationBusy || !migrationEmail.trim() || (migrationSent && (migrationCode.length !== 6 || migrationPassword.length < 10))} className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{migrationBusy ? "Please wait..." : migrationSent ? "Verify and migrate account" : "Send verification code"}</button>
              </form>
            </div>
          )}

          {!user ? (
            <div className="space-y-4">
              {(authMode === "login" || authMode === "register") && (
                <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#F4F2FC] p-1 text-xs font-extrabold">
                  {(["login", "register"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => switchMode(m)}
                      className={`rounded-xl py-2 transition-all duration-200 ${
                        authMode === m
                          ? "bg-white text-[#6554D9] shadow-sm"
                          : "text-[#706D83] hover:text-[#19172B]"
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
                      onClick={() => switchMode("login")}
                      className="w-full rounded-xl bg-[#6554D9] px-5 py-2.5 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:bg-[#5141C5]"
                    >
                      Back to login
                    </button>
                  </div>
                ) : (
                  <form key="forgot" onSubmit={handleAuth} className="omino-fade-up space-y-3">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address"
                      autoComplete="email"
                      className="omino-auth-input"
                    />
                    {err && (
                      <p key={errNonce} role="alert" className="omino-shake rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">
                        {err}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={busy || !email.trim()}
                      className="w-full rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105 disabled:opacity-50"
                    >
                      {busy ? "Sending..." : "Send reset link"}
                    </button>
                    <button type="button" onClick={() => switchMode("login")} className="w-full text-center text-xs font-bold text-[#6554D9] hover:underline">
                      ← Back to login
                    </button>
                  </form>
                )
              ) : authMode === "verify" || authMode === "legacy-verify" ? (
                <form key={authMode} onSubmit={handleAuth} className="omino-fade-up space-y-4">
                  <p className="text-center text-xs text-[#706D83]">
                    Code sent to <b className="text-[#19172B]">{authMode === "verify" ? email.trim() : legacyPhone ? `+91 ${legacyPhone}` : "your mobile"}</b>
                  </p>
                  <OtpInput value={otp} onChange={setOtp} disabled={busy} invalid={!!err} />
                  {otp.length === 6 && !busy && (
                    <p className="text-center text-[11px] font-bold text-emerald-600">Code ready · tap Verify to continue</p>
                  )}
                  {err && (
                    <p key={errNonce} role="alert" className="omino-shake rounded-xl bg-red-50 px-3 py-2 text-center text-xs font-semibold text-red-600">
                      {err}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={busy || otp.length !== 6}
                    className="w-full rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105 disabled:opacity-50"
                  >
                    {busy ? "Verifying..." : authMode === "verify" ? "Verify email" : "Verify existing account"}
                  </button>
                  <button type="button" onClick={() => switchMode(authMode === "verify" ? "register" : "legacy-phone")} className="w-full text-center text-xs font-bold text-[#6554D9] hover:underline">
                    ← Back
                  </button>
                </form>
              ) : (
                <form key={authMode} onSubmit={handleAuth} className="omino-fade-up space-y-3">
                  {authMode === "register" && (
                    <input
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your name (optional)"
                      autoComplete="name"
                      className="omino-auth-input"
                    />
                  )}
                  {authMode === "legacy-phone" ? (
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={legacyPhone}
                      onChange={(e) => setLegacyPhone(e.target.value.replace(/\D/g, ""))}
                      placeholder="Existing 10-digit mobile number"
                      autoComplete="tel"
                      className="omino-auth-input"
                    />
                  ) : (
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address"
                      autoComplete="email"
                      className="omino-auth-input"
                    />
                  )}
                  {authMode !== "legacy-phone" && (
                    <input
                      type="password"
                      required
                      minLength={authMode === "register" ? 10 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={authMode === "register" ? "Password (minimum 10 characters)" : "Password"}
                      autoComplete={authMode === "register" ? "new-password" : "current-password"}
                      className="omino-auth-input"
                    />
                  )}
                  {authMode === "register" && <PasswordStrength password={password} />}
                  {err && (
                    <p key={errNonce} role="alert" className="omino-shake rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">
                      {err}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={busy || (authMode === "legacy-phone" ? legacyPhone.length !== 10 : authMode === "register" ? !email.trim() || !password : !email.trim() || !password)}
                    className="w-full rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-5 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105 active:scale-[.985] disabled:opacity-50"
                  >
                    {busy
                      ? "Please wait..."
                      : authMode === "legacy-phone"
                        ? "Send SMS / WhatsApp OTP"
                        : authMode === "register"
                          ? "Create account"
                          : "Login"}
                  </button>
                </form>
              )}

              {(authMode === "login" || authMode === "register") && (
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs font-bold text-[#6554D9]">
                  {authMode === "login" ? (
                    <>
                      <button type="button" onClick={() => switchMode("forgot")} className="hover:underline">
                        Forgot password?
                      </button>
                      <span className="text-[#D7D1EE]">·</span>
                      <button type="button" onClick={() => switchMode("legacy-phone")} className="hover:underline">
                        Existing customer? Phone OTP
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => switchMode("login")} className="hover:underline">
                      Already have an account? Login
                    </button>
                  )}
                </div>
              )}
              {devOtp && (authMode === "verify" || authMode === "legacy-verify") && (
                <button
                  type="button"
                  onClick={() => setOtp(devOtp)}
                  className="mx-auto block rounded-full bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-800"
                >
                  Development OTP: {devOtp} · tap to autofill
                </button>
              )}
            </div>
          ) : orders.length === 0 ? (
            <div className="space-y-4">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!nameInput.trim()) return;
                  setSavingName(true);
                  try {
                    await updateProfile(nameInput.trim());
                  } finally {
                    setSavingName(false);
                  }
                }}
                className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3"
              >
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Your name (optional)"
                  className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs focus:border-[#0C831F] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingName || !nameInput.trim()}
                  className="rounded-lg bg-[#0C831F] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  {savingName ? "Saving..." : "Save name"}
                </button>
              </form>
              <div className="py-8 text-center">
                <div className="text-4xl">📦</div>
                <p className="mt-2 text-sm font-semibold text-zinc-900">
                  No orders yet
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Your placed orders and live delivery tracking will appear here.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!nameInput.trim()) return;
                  setSavingName(true);
                  try {
                    await updateProfile(nameInput.trim());
                  } finally {
                    setSavingName(false);
                  }
                }}
                className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3"
              >
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Your name"
                  className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs focus:border-[#0C831F] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingName || !nameInput.trim()}
                  className="rounded-lg bg-[#0C831F] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  {savingName ? "Saving..." : "Save name"}
                </button>
              </form>
              {activeOrder && (
                <LiveOrderTracker
                  order={activeOrder}
                  reordering={reordering}
                  cancelling={cancelling}
                  onCancel={async () => {
                    setCancelling(true);
                    try {
                      await cancelOrder(activeOrder.id);
                    } finally {
                      setCancelling(false);
                    }
                  }}
                  onReorder={async () => {
                    setReordering(true);
                    try {
                      await reorder(activeOrder);
                      onReorder?.();
                    } finally {
                      setReordering(false);
                    }
                  }}
                />
              )}

              {orders.length > 1 && (
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Past orders
                  </h4>
                  <div className="mt-2 space-y-2">
                    {orders.map((ord) => (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => setSelectedId(ord.id)}
                        className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-xs transition ${
                          activeOrder?.id === ord.id
                            ? "border-emerald-600 bg-emerald-50/40"
                            : "border-zinc-200 hover:bg-zinc-50"
                        }`}
                      >
                        <div>
                          <div className="font-bold text-zinc-900">
                            #{ord.id.slice(0, 8)} ·{" "}
                            {ord.status.replaceAll("_", " ")}
                          </div>
                          <div className="text-zinc-500">
                            {ord.items.length} item
                            {ord.items.length === 1 ? "" : "s"} ·{" "}
                            {ord.address.label} ({ord.address.pincode})
                          </div>
                        </div>
                        <span className="font-bold text-zinc-900">
                          {formatInr(ord.bill.grandTotalPaise)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
