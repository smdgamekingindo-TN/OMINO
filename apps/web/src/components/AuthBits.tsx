"use client";

import type { ReactNode } from "react";

const TITLES: Record<string, { title: string; subtitle: string; emoji: string }> = {
  login: { title: "Welcome back", subtitle: "Login to track orders and checkout faster.", emoji: "👋" },
  register: { title: "Join OMINO", subtitle: "Create an account in a few seconds.", emoji: "✨" },
  verify: { title: "Check your inbox", subtitle: "Enter the 6-digit code we sent to your email.", emoji: "📬" },
  forgot: { title: "Reset password", subtitle: "We will email you a secure reset link.", emoji: "🔐" },
  "legacy-phone": { title: "Migrate your account", subtitle: "Verify your existing mobile number to continue.", emoji: "📱" },
  "legacy-verify": { title: "Verify your number", subtitle: "Enter the OTP sent to your mobile number.", emoji: "📲" },
};

/** Animated gradient hero used at the top of OMINO login / OTP screens. */
export function AuthHero({
  mode,
  compact = false,
  right,
}: {
  mode: string;
  compact?: boolean;
  right?: ReactNode;
}) {
  const meta = TITLES[mode] ?? TITLES.login;
  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br from-[#6554D9] via-[#7A6BE6] to-[#FF806E] omino-gradient-anim text-white ${
        compact ? "px-6 pb-8 pt-6" : "px-6 pb-10 pt-8"
      }`}
    >
      <div className="omino-blob pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/15 blur-2xl" />
      <div className="omino-blob pointer-events-none absolute -bottom-16 -left-8 h-44 w-44 rounded-full bg-[#17152B]/25 blur-2xl [animation-delay:-5s]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:radial-gradient(circle_at_1px_1px,#fff_1px,transparent_0)] [background-size:18px_18px]" />
      <div className="relative flex items-start justify-between gap-3">
        <div>
          {!compact && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.18em] backdrop-blur-sm">
              OMINO · {meta.emoji}
            </span>
          )}
          <h2 className={`font-black tracking-tight ${compact ? "mt-1 text-xl" : "mt-3 text-2xl"}`}>
            {meta.title}
          </h2>
          <p className="mt-1 max-w-sm text-xs text-white/85">{meta.subtitle}</p>
        </div>
        {right}
      </div>
    </div>
  );
}

/** Four-level password strength meter for signup and reset flows. */
export function PasswordStrength({ password }: { password: string }) {
  if (!password) return null;
  let score = 0;
  if (password.length >= 10) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  const meta = [
    { label: "Too short", color: "bg-red-400", text: "text-red-600" },
    { label: "Weak", color: "bg-amber-400", text: "text-amber-600" },
    { label: "Good", color: "bg-[#FF806E]", text: "text-[#d9584a]" },
    { label: "Strong", color: "bg-[#6554D9]", text: "text-[#6554D9]" },
    { label: "Excellent", color: "bg-emerald-500", text: "text-emerald-600" },
  ][score];
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
              i < Math.max(score, 1) ? meta.color : "bg-[#ECE9F6]"
            }`}
          />
        ))}
      </div>
      <p className={`text-[11px] font-bold ${meta.text}`}>
        Password strength: {meta.label} · use 10+ characters with letters, numbers and a symbol.
      </p>
    </div>
  );
}

/** Animated success badge with a drawn check mark and burst ring. */
export function SuccessCheck({
  title,
  message,
  tone = "green",
}: {
  title: string;
  message?: string;
  tone?: "green" | "violet";
}) {
  const bg = tone === "green" ? "bg-emerald-500" : "bg-[#6554D9]";
  const ring = tone === "green" ? "bg-emerald-400/40" : "bg-[#6554D9]/35";
  return (
    <div className="flex flex-col items-center py-4 text-center">
      <div className="relative flex h-16 w-16 items-center justify-center">
        <span className={`omino-burst absolute inset-0 rounded-full ${ring}`} />
        <span className={`omino-success-pop relative flex h-16 w-16 items-center justify-center rounded-full ${bg} shadow-lg`}>
          <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path className="omino-check-path" d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
      </div>
      <h3 className="mt-3 text-base font-black text-[#19172B]">{title}</h3>
      {message && <p className="mt-1 max-w-xs text-xs text-[#706D83]">{message}</p>}
    </div>
  );
}
