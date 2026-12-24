"use client";

import { useState } from "react";
import { API_URL } from "@/lib/api";

export function photoUrl(url: string) {
  return url.startsWith("/") ? API_URL + url : url;
}

export async function preparePhoto(file: File) {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (file.type === "image/png") {
      const png = canvas.toDataURL("image/png");
      if (png.length <= 1_500_000) return png;
    }
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.72, 0.55]) {
      const jpeg = canvas.toDataURL("image/jpeg", quality);
      if (jpeg.length <= 1_500_000) return jpeg;
    }
    throw new Error();
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export function AdminPhoto({ label, current, value, onChange, disabled }: {
  label: string;
  current?: string | null;
  value?: string | null;
  onChange: (value?: string) => void;
  disabled?: boolean;
}) {
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const preview = value || current;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {preview && <img src={photoUrl(preview)} alt={label} className="h-14 max-w-32 rounded-lg object-contain" />}
      <label className="cursor-pointer rounded-lg bg-[#EFEDFF] px-3 py-2 font-bold text-[#5143B8] focus-within:ring-2">
        {processing ? "Preparing…" : (preview ? "Change " : "Choose ") + label}
        <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled}
          onChange={async event => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            input.value = "";
            if (!file || processing) return;
            setError("");
            setProcessing(true);
            input.setCustomValidity("Wait for the photo to finish processing.");
            try {
              const result = await preparePhoto(file);
              if (input.isConnected) onChange(result);
            } catch {
              setError("Choose a smaller, valid JPEG, PNG or WebP image.");
            } finally {
              input.setCustomValidity("");
              setProcessing(false);
            }
          }} />
      </label>
      {value && <button type="button" disabled={disabled || processing} onClick={() => onChange()} className="font-bold text-red-700">Discard photo</button>}
      {error && <span role="alert" className="text-red-700">{error}</span>}
    </div>
  );
}

export function CategoryPhoto({ name, current, save }: {
  name: string;
  current?: string | null;
  save: (image: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 p-2 text-xs" onSubmit={async event => {
      event.preventDefault();
      if (!draft || busy) return;
      setBusy(true);
      setError("");
      try {
        await save(draft);
        setDraft(undefined);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to save photo.");
      } finally {
        setBusy(false);
      }
    }}>
      <strong>{name}</strong>
      <AdminPhoto label="photo" current={current} value={draft} onChange={setDraft} disabled={busy} />
      {draft && <button disabled={busy} className="font-bold text-[#5143B8]">{busy ? "Saving…" : "Save photo"}</button>}
      {error && <span role="alert" className="text-red-700">{error}</span>}
    </form>
  );
}
