"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { API_URL } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [stage, setStage] = useState<"request" | "reset" | "done">("request");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stage === "reset" && password !== confirm) { setMessage("Passwords do not match."); return; }
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`${API_URL}/merchant/auth/password/${stage === "request" ? "forgot" : "reset"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(stage === "request" ? { email: email.trim() } : { email: email.trim(), code: code.trim(), password }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Request failed. Please try again.");
      if (stage === "request") { setStage("reset"); setMessage("If your active account exists, a code was emailed. Check spam or junk too."); }
      else { setStage("done"); setMessage("Password updated. Sign in with your new password."); }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Please try again."); }
    finally { setBusy(false); }
  }
  return <main className="flex min-h-screen items-center justify-center bg-canvas p-4"><section className="w-full max-w-md rounded-3xl border border-divider bg-white p-6 shadow-xl">
    <h1 className="text-2xl font-black">OMINO Merchant password reset</h1>
    <p className="mt-2 text-sm text-muted">Reset your approved account password using a code sent to your email.</p>
    {stage !== "done" && <form onSubmit={submit} className="mt-6 space-y-3">
      <input required type="email" autoComplete="email" placeholder="Account email" value={email} onChange={e=>setEmail(e.target.value)} disabled={stage==="reset"} className="w-full rounded-xl border border-divider p-3" />
      {stage==="reset" && <>
        <input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit email code" value={code} onChange={e=>setCode(e.target.value)} className="w-full rounded-xl border border-divider p-3" />
        <input required type="password" minLength={8} maxLength={128} autoComplete="new-password" placeholder="New password (at least 8 characters)" value={password} onChange={e=>setPassword(e.target.value)} className="w-full rounded-xl border border-divider p-3" />
        <input required type="password" minLength={8} autoComplete="new-password" placeholder="Confirm new password" value={confirm} onChange={e=>setConfirm(e.target.value)} className="w-full rounded-xl border border-divider p-3" />
      </>}
      <button disabled={busy} className="w-full rounded-xl bg-iris p-3 font-bold text-white disabled:opacity-50">{busy ? "Please wait..." : stage==="request" ? "Send reset code" : "Reset password"}</button>
    </form>}
    {message && <p role="status" className="mt-4 text-sm">{message}</p>}
    {stage==="reset" && <button type="button" onClick={()=>{setStage("request");setMessage("");}} className="mt-4 text-sm font-bold text-iris">Request another code</button>}
    <Link href="/" className="mt-6 block text-center text-sm font-bold text-iris">Back to sign in</Link>
  </section></main>;
}
