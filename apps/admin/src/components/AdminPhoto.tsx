"use client";

import { useState } from "react";
import { API_URL } from "@/lib/api";
import { preparePhoto } from "@/lib/prepare-photo";

export { preparePhoto };

export function photoUrl(url: string) {
  return url.startsWith("/") ? API_URL + url : url;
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
