"use client";

import { Bike } from "lucide-react";
/**
 * Branded OMINO loader: a scooter gliding along a live route with pulsing pins.
 */
export function OminoLoader({
  label = "Loading OMINO",
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-4 ${
        compact ? "py-8" : "py-16"
      }`}
    >
      <div className="relative w-64 max-w-full">
        <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#00663c]">
          <span className="font-black">OMINO</span>
          <span className="rounded-full bg-[#e8faed] px-2 py-0.5 text-[10px] font-black text-[#00663c]">
            Loading
          </span>
        </div>
        <div aria-hidden="true" className="relative mt-3 h-9">
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[#c5e6cf]" />
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full">
            <div className="h-full w-full bg-[repeating-linear-gradient(90deg,#00663c_0_10px,transparent_10px_20px)] bg-[length:20px_100%] opacity-60" />
          </div>
          <div className="omino-scooter-track absolute top-1/2 -translate-y-1/2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#00663c] bg-white text-base shadow-[0_6px_16px_rgba(0,102,60,.35)]">
              <Bike aria-hidden className="inline-block align-middle" size="1.1em" />
            </div>
          </div>
          <span className="absolute -left-1 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 border-[#00663c] bg-white" />
          <span className="absolute -right-1 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-[#b4ed44] ring-4 ring-[#edfacf]" />
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-xs font-bold text-[#496457]">
        <span>{label}</span>
        <span className="inline-flex gap-0.5">
          <span className="omino-loader-dot h-1.5 w-1.5 rounded-full bg-[#00663c]" />
          <span className="omino-loader-dot h-1.5 w-1.5 rounded-full bg-[#00663c] [animation-delay:120ms]" />
          <span className="omino-loader-dot h-1.5 w-1.5 rounded-full bg-[#00663c] [animation-delay:240ms]" />
        </span>
      </div>
    </div>
  );
}
