"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { PasswordStrength, SuccessCheck } from "@/components/AuthBits";
import { OminoLoader } from "@/components/OminoLoader";

function ResetPasswordForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [errorNonce, setErrorNonce] = useState(0);
  const [done, setDone] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!token) {
      setError("This password reset link is missing its token.");
      setErrorNonce((n) => n + 1);
      return;
    }
    if (password.length < 10) {
      setError("Use at least 10 characters.");
      setErrorNonce((n) => n + 1);
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      setErrorNonce((n) => n + 1);
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword(token, password);
      setMessage("Password updated. You can now return to OMINO and log in.");
      setDone(true);
      setPassword("");
      setConfirm("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reset password.");
      setErrorNonce((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F7F6FC] px-4 py-10">
      <div className="omino-blob pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-[#6554D9]/15 blur-3xl" />
      <div className="omino-blob pointer-events-none absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-[#FF806E]/20 blur-3xl [animation-delay:-6s]" />

      <section className="omino-modal-in relative w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-[0_24px_70px_rgba(31,24,76,.16)]">
        <div className="omino-gradient-anim relative overflow-hidden bg-gradient-to-br from-[#6554D9] via-[#7A6BE6] to-[#FF806E] px-6 pb-8 pt-7 text-white">
          <div className="omino-blob pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/20 blur-2xl" />
          <div className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:radial-gradient(circle_at_1px_1px,#fff_1px,transparent_0)] [background-size:18px_18px]" />
          <div className="relative flex items-center gap-2">
            <span className="omino-float flex h-10 w-10 items-center justify-center rounded-2xl bg-white/20 text-xl backdrop-blur-sm">
              🔐
            </span>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/80">OMINO Security</p>
              <h1 className="text-xl font-black tracking-tight">Reset your password</h1>
            </div>
          </div>
        </div>

        <div className="p-6">
          {done ? (
            <div className="omino-fade-up space-y-4 text-center">
              <SuccessCheck title="Password updated" message={message} />
              <Link
                href="/orders"
                className="block w-full rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-4 py-3 text-center text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105"
              >
                Login with new password
              </Link>
            </div>
          ) : (
            <>
              <p className="text-sm text-[#706D83]">
                Choose a strong new password for your account. You will use it the next time you log in.
              </p>
              {!token && (
                <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                  This page needs the full reset link from your email (it contains a secure token).
                </p>
              )}
              <form onSubmit={submit} className="mt-5 space-y-3">
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={10}
                    autoComplete="new-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="New password (10+ characters)"
                    className="omino-auth-input pr-16"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[#6554D9] hover:underline"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <PasswordStrength password={password} />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="Confirm new password"
                  className="omino-auth-input"
                />
                {confirm && password !== confirm && (
                  <p className="text-[11px] font-bold text-amber-600">Passwords do not match yet.</p>
                )}
                {error && (
                  <p
                    key={errorNonce}
                    role="alert"
                    className="omino-shake rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-600"
                  >
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy || !token || password.length < 10}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#6554D9] to-[#7A6BE6] px-4 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(101,84,217,.35)] transition hover:brightness-105 active:scale-[.985] disabled:opacity-50"
                >
                  {busy && <span className="omino-spin h-4 w-4 rounded-full border-2 border-white/40 border-t-white" />}
                  {busy ? "Updating password..." : "Update password"}
                </button>
              </form>
              {message && !done && (
                <p role="status" className="mt-3 text-sm font-semibold text-emerald-700">{message}</p>
              )}
              <p className="mt-4 text-center text-xs text-[#706D83]">
                <Link href="/" className="font-bold text-[#6554D9] hover:underline">← Back to OMINO</Link>
              </p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#F7F6FC]">
          <OminoLoader label="Preparing secure reset" />
        </main>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
