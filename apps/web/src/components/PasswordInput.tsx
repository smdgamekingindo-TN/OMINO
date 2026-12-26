"use client";

import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordInput(props: Omit<ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  const label = props.placeholder?.startsWith("Confirm") ? "confirmation password" : "password";
  return (
    <span className="relative block w-full">
      <input {...props} type={visible ? "text" : "password"} autoCorrect="off" autoCapitalize="none"
        spellCheck={false} style={{...props.style, paddingRight:48}} />
      <button type="button" aria-label={(visible ? "Hide " : "Show ") + label}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-xl text-zinc-600 focus-visible:outline-emerald-700"
        onMouseDown={event=>event.preventDefault()} onClick={()=>setVisible(value=>!value)}>
        <Icon size={19} aria-hidden="true" />
      </button>
    </span>
  );
}
