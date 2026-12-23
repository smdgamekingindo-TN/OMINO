"use client";

/**
 * Branded OMINO loader: a scooter gliding along a live route with pulsing pins.
 */
export function OminoLoader({
  label = "Packing your OMINO experience...",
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
        <div className="flex items-center justify-between text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#6554D9]">
          <span className="omino-float">OMINO</span>
          <span className="rounded-full bg-[#EFEDFF] px-2 py-0.5 text-[10px] font-black text-[#6554D9]">
            10 mins
          </span>
        </div>
        <div className="relative mt-3 h-9">
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[#E7E3F7]" />
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full">
            <div className="h-full w-full bg-[repeating-linear-gradient(90deg,#6554D9_0_10px,transparent_10px_20px)] bg-[length:20px_100%] opacity-60" />
          </div>
          <div className="omino-scooter-track absolute top-1/2 -translate-y-1/2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-[#6554D9] bg-white text-base shadow-[0_6px_16px_rgba(101,84,217,.35)]">
              🛵
            </div>
          </div>
          <span className="absolute -left-1 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 border-[#6554D9] bg-white" />
          <span className="absolute -right-1 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-[#FF806E] ring-4 ring-[#FFE4DF]" />
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-xs font-bold text-[#706D83]">
        <span>{label}</span>
        <span className="inline-flex gap-0.5">
          <span className="omino-dot h-1.5 w-1.5 rounded-full bg-[#6554D9]" />
          <span className="omino-dot h-1.5 w-1.5 rounded-full bg-[#6554D9] [animation-delay:120ms]" />
          <span className="omino-dot h-1.5 w-1.5 rounded-full bg-[#6554D9] [animation-delay:240ms]" />
        </span>
      </div>
    </div>
  );
}
