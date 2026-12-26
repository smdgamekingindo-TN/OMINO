"use client";
import { PasswordInput } from "@/components/PasswordInput";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";

function ResetPasswordForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!token) return setError("This password reset link is missing its token.");
    if (password.length < 10) return setError("Use at least 10 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      await api.resetPassword(token, password);
      setMessage("Password updated. You can now return to OMINO and log in.");
      setPassword("");
      setConfirm("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reset password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F6F8FA] px-4 py-10">
      <section className="w-full max-w-md rounded-2xl bg-white p-6 shadow-lg">
        <p className="text-xs font-extrabold tracking-[0.2em] text-emerald-700">OMINO</p>
        <h1 className="mt-3 text-2xl font-extrabold text-zinc-900">Reset your password</h1>
        <p className="mt-2 text-sm text-zinc-500">Choose a new password for your account.</p>
        <form onSubmit={submit} className="omino-auth mt-6 space-y-3">
          <PasswordInput  required minLength={10} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="New password (10+ characters)" className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-emerald-700" />
          <PasswordInput  required minLength={10} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Confirm new password" className="w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-emerald-700" />
          <button disabled={busy || !token} className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? "Updating..." : "Update password"}</button>
        </form>
        {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{error}</p>}
        {message && <p role="status" className="mt-3 text-sm font-semibold text-emerald-700">{message}</p>}
      </section>
    </main>
  );
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<main className="p-10 text-center">Loading...</main>}><ResetPasswordForm /></Suspense>;
}
