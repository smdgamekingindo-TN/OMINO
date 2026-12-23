"use client";

import { useEffect, useRef } from "react";

/**
 * Six-box animated OTP input with paste, arrow-key and auto-advance support.
 */
export function OtpInput({
  value,
  onChange,
  length = 6,
  disabled = false,
  invalid = false,
  autoFocus = true,
  ariaLabel = "One-time password",
}: {
  value: string;
  onChange: (next: string) => void;
  length?: number;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  ariaLabel?: string;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");

  useEffect(() => {
    if (autoFocus) {
      const timer = setTimeout(() => refs.current[Math.min(value.length, length - 1)]?.focus(), 60);
      return () => clearTimeout(timer);
    }
  }, [autoFocus, length]);

  function commit(nextDigits: string[]) {
    const next = nextDigits.join("").replace(/\D/g, "").slice(0, length);
    onChange(next);
    const focusAt = Math.min(next.length, length - 1);
    refs.current[focusAt]?.focus();
  }

  return (
    <div className="flex items-center justify-center gap-2" role="group" aria-label={ariaLabel}>
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={idx === 0 ? "one-time-code" : "off"}
          pattern="[0-9]*"
          maxLength={1}
          disabled={disabled}
          aria-label={`Digit ${idx + 1} of ${length}`}
          aria-invalid={invalid || undefined}
          value={digit}
          data-filled={digit !== ""}
          className={`omino-otp-box ${digit ? "omino-otp-pop" : ""} ${
            invalid ? "!border-red-400" : ""
          }`}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const typed = e.target.value.replace(/\D/g, "");
            if (!typed) {
              const next = [...digits];
              next[idx] = "";
              commit(next);
              return;
            }
            // Multi-digit input (autofill / SMS code) fills forward.
            const next = [...digits];
            const chars = typed.slice(0, length - idx).split("");
            chars.forEach((ch, offset) => {
              if (idx + offset < length) next[idx + offset] = ch;
            });
            commit(next);
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace") {
              e.preventDefault();
              const next = [...digits];
              if (next[idx]) {
                next[idx] = "";
                commit(next);
              } else if (idx > 0) {
                next[idx - 1] = "";
                onChange(next.join(""));
                refs.current[idx - 1]?.focus();
              }
            } else if (e.key === "ArrowLeft" && idx > 0) {
              refs.current[idx - 1]?.focus();
            } else if (e.key === "ArrowRight" && idx < length - 1) {
              refs.current[idx + 1]?.focus();
            }
          }}
          onPaste={(e) => {
            e.preventDefault();
            const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
            if (!pasted) return;
            onChange(pasted);
            refs.current[Math.min(pasted.length, length - 1)]?.focus();
          }}
        />
      ))}
    </div>
  );
}
