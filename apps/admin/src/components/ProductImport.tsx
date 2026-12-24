"use client";

import { useRef, useState } from "react";
import { preparePhoto } from "./AdminPhoto";
import { photoSources, readRows } from "../lib/products";

type Preview = Awaited<ReturnType<typeof readRows>>[number] & { photo?: string };
type Props = {
  categories: Parameters<typeof readRows>[1];
  products: Parameters<typeof readRows>[2];
  save: (path: string, init: RequestInit) => Promise<unknown>;
  refresh: () => Promise<unknown>;
};

export function ProductImport({ categories, products, save, refresh }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Preview[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [finished, setFinished] = useState(false);
  const reset = () => { setRows([]); setMessage(""); setFinished(false); };
  const errors = rows.filter(row => row.error).length;
  const button = "rounded-xl bg-emerald-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50";

  async function preview() {
    const file = sheet.current?.files?.[0];
    if (!file) return setMessage("Choose an Excel or CSV file first.");
    reset();
    setBusy(true);
    try {
      const list: Preview[] = await readRows(file, categories, products);
      if (list.filter(r => r.image).length > 50) throw Error("Split photos into batches of 50.");
      const sources = await photoSources(Array.from(files.current?.files || []));
      try {
        for (const row of list) {
          if (!row.image || row.error) continue;
          setMessage("Checking photo on row " + row.line + "…");
          try {
            row.photo = await preparePhoto(await sources.read(row.image));
          } catch (error) {
            row.error = error instanceof Error && error.message ? error.message + " Check the file or try a ZIP." : "Unable to prepare photo.";
          }
        }
        setRows(list);
        setMessage("");
      } finally {
        await sources.close();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to read spreadsheet.");
    } finally { setBusy(false); }
  }

  async function submit() {
    if (busy || errors || !rows.length || finished) return;
    setBusy(true);
    let created = 0;
    let current = "";
    try {
      for (const row of rows) {
        if (!row.photo) continue;
        current = "row " + row.line;
        setMessage("Saving " + current + " · " + created + " of " + rows.length + " saved");
        await save("/admin/products", { method: "POST", body: JSON.stringify({ ...row.item, imageDataUrl: row.photo }) });
        created++;
      }
      const items = rows.filter(row => !row.photo).map(row => row.item);
      if (items.length) {
        current = "products without photos";
        await save("/admin/products/bulk", { method: "POST", body: JSON.stringify({ items }) });
        created += items.length;
      }
      setMessage("Imported " + created + " products.");
      setRows([]);
    } catch (error) {
      setMessage("Stopped at " + current + ". " + created + " confirmed saved. Check the catalog before retrying unsaved rows. " +
        (error instanceof Error ? error.message : ""));
    } finally {
      setFinished(true);
      try { await refresh(); } catch { setMessage(m => m + " Reload the catalog to check saved products."); } finally { setBusy(false); }
    }
  }

  return <>
    <button type="button" className={button} onClick={() => dialog.current?.showModal()}>Upload Excel / CSV</button>
    <dialog ref={dialog} onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={() => { reset(); if (sheet.current) sheet.current.value = ""; if (files.current) files.current.value = ""; }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,760px)] overflow-auto rounded-2xl bg-white p-5 text-sm text-slate-900 backdrop:bg-slate-950/60">
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Import products</h2>
        <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className="p-2 font-bold">Close</button></div>
      <p className="my-3">Use the first sheet and an exact category name or slug. In the <b>image</b> column, enter a filename like milk.jpg or a direct HTTPS image link. Leave it blank for an emoji. Products go to the oldest active merchant.</p>
      <fieldset disabled={busy} className="grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
        <label>Spreadsheet · up to 500 rows<input ref={sheet} type="file" accept=".xlsx,.xls,.csv" onChange={reset} className="mt-2 block w-full file:mr-2 file:font-bold" /></label>
        <label>Optional ZIP or photos · up to 50<input ref={files} type="file" multiple accept=".zip,.jpg,.jpeg,.png,.webp" onChange={reset} className="mt-2 block w-full file:mr-2 file:font-bold" /></label>
      </fieldset>
      <p className="my-3 text-xs text-slate-600">Preview downloads linked images in your browser. Use trusted links only. Photos up to 8 MB each. ZIP up to 100 MB. Embedded Excel photos are ignored.</p>
      <button type="button" className={button} disabled={busy} onClick={preview}>Preview products</button>
      <p role="status" className="my-3 font-medium">{message}</p>
      {rows.length > 0 && <>
        <p className="mb-2 font-bold">{rows.length} products · {rows.filter(r => r.photo).length} photos · {errors} errors</p>
        <div className="max-h-[38vh] overflow-auto"><table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-100"><tr>{["Row","Photo","Product","Category","Price / MRP","Status"].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{rows.map(r => <tr key={r.line} className="border-b border-slate-100">
            <td className="p-2">{r.line}</td><td>{r.photo ? <img src={r.photo} alt={r.item.name} className="h-12 w-12 object-contain" /> : r.item.emoji}</td>
            <td className="p-2">{r.item.name}<br/>{r.item.brand} · {r.item.unit}</td><td>{r.category}</td>
            <td>₹{r.item.pricePaise/100} / ₹{r.item.mrpPaise/100}</td>
            <td className={r.error ? "text-red-700" : "text-emerald-800"}>{r.error || "Valid"}</td>
          </tr>)}</tbody>
        </table></div>
        <div className="mt-4">{errors ? "Correct the flagged rows and preview again." :
          <button type="button" className={button} disabled={busy || finished} onClick={submit}>Import {rows.length} products</button>}</div>
      </>}
    </dialog>
  </>;
}
