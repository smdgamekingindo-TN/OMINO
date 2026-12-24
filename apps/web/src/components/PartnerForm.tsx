"use client";

import Link from "next/link";
import { useState } from "react";
import { applyForPartnership, partnerFields, type PartnerRole } from "@omino/shared";

export function PartnerForm({ role, base }: {
  role: PartnerRole; base: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  return (
    <main className="partner-auth min-h-screen bg-canvas px-4 py-6 text-ink sm:py-12">
      <section className="partner-panel mx-auto w-full max-w-md rounded-3xl border border-divider bg-white p-6 shadow-xl sm:p-8">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-iris hover:underline">
          <span aria-hidden="true">←</span> Back to sign in
        </Link>
        <p className="mt-6 flex items-center gap-3 text-sm font-black uppercase tracking-widest text-iris">
          <span className="partner-icon" aria-hidden="true" />
          OMINO {role === "merchant" ? "Merchant" : "Rider"}
        </p>
        <h1 className="mt-2 text-2xl font-black tracking-tight">
          {submitted ? "Application received" : role === "merchant" ? "Register your store" : "Register as a rider"}
        </h1>
        {submitted ? (
          <p role="status" className="mt-3 text-sm">You can sign in with your email and password after an OMINO admin approves your application.</p>
        ) : (
          <form className="mt-3 grid gap-4" onSubmit={async event => {
            event.preventDefault();
            if (busy) return;
            const fields = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
            setBusy(true);
            setError("");
            try {
              await applyForPartnership(base, role, fields);
              setSubmitted(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Unable to submit application.");
            } finally {
              setBusy(false);
            }
          }}>
            <p className="text-sm leading-5 text-muted">An admin will review your details before you can sign in.</p>
            {partnerFields(role).map(([field, label]) => (
              <label key={field} className="grid gap-1.5 text-sm font-bold">
                {label}
                <input required name={field}
                  type={field === "password" || field === "email" ? field : field === "phone" ? "tel" : "text"}
                  autoComplete={field === "password" ? "new-password" : field === "email" ? "email" : "off"}
                  className="w-full rounded-xl border border-divider bg-white p-3 text-base font-normal focus:outline-iris" />
              </label>
            ))}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy} className="rounded-xl bg-iris p-3 text-sm font-bold text-white disabled:opacity-50">
              {busy ? "Sending…" : "Submit for approval"}
            </button>
          </form>
        )}
        <p className="mt-6 border-t border-divider pt-5 text-center text-sm text-muted">
          Already approved? <Link href="/" className="font-bold text-iris hover:underline">Sign in</Link>
        </p>
      </section>
    </main>
  );
}
