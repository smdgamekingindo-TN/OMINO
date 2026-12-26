"use client";

import { matchPhotos, photoDetailsError } from "../lib/photo-match";
import { useRef, useState } from "react";
import { preparePhoto } from "./AdminPhoto";
import { photoSources, readRows } from "../lib/products";

type Preview = Awaited<ReturnType<typeof readRows>>[number] & { photo?: string; photoError?: string; filename?: string };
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
  const [requirePhotos,setRequirePhotos] = useState(false);
  const [unused,setUnused] = useState<string[]>([]);
  const photoCount = rows.filter(row=>row.photo).length;
  const issue = (row:Preview) => row.error || row.photoError || (requirePhotos && !row.photo ? "Choose a photo" : "");
  const reset = () => { setUnused([]); setRows([]); setMessage(""); setFinished(false); };
  const errors = rows.filter(issue).length;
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
        const {matches,unused} = matchPhotos(list,sources.names);
        if (matches.filter(m=>m.name).length>50) throw Error("Split photos into batches of 50.");
        setUnused(unused);
        for (const [i,row] of list.entries()) {
          row.image = matches[i].name;
          row.photoError = matches[i].error;
          if (row.image && !row.error) row.error = photoDetailsError(row.item);
          if (!row.image || row.error) continue;
          setMessage("Checking photo on row " + row.line + "…");
          try {
            row.filename = /^https:/i.test(row.image) ? "Linked image" : row.image;
            row.photo = await preparePhoto(await sources.read(row.image));
          } catch (error) {
            row.photoError = error instanceof Error && error.message ? error.message : "Unable to prepare photo.";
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

  async function changePhoto(row:Preview, file?:File) {
    if (busy || finished || row.error) return;
    setMessage("");
    if (!file) {
      setRows(prev=>prev.map(r=>r===row ? {...r,photo:undefined,filename:"",photoError:""} : r));
      return;
    }
    setBusy(true);
    try {
      if (!row.photo && photoCount>=50) throw Error("Limit each batch to 50 photos.");
      const error = photoDetailsError(row.item);
      if (error) throw Error(error);
      const source = await photoSources([file]);
      try {
        const photo = await preparePhoto(await source.read(file.name));
        setRows(prev=>prev.map(r=>r===row ? {...r,photo,filename:file.name,photoError:""} : r));
      } finally { await source.close(); }
    } catch (e) {
      setMessage("Row " + row.line + " unchanged. " + (e instanceof Error ? e.message : "Choose another photo."));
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
    <button type="button" className={button} onClick={() => dialog.current?.showModal()}>Bulk import with photos</button>
    <dialog ref={dialog} onCancel={event => { if (busy) event.preventDefault(); }}
      onClose={() => { reset(); if (sheet.current) sheet.current.value = ""; if (files.current) files.current.value = ""; }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,760px)] overflow-auto rounded-2xl bg-white p-5 text-sm text-slate-900 backdrop:bg-slate-950/60">
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Import products</h2>
        <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className="p-2 font-bold">Close</button></div>
      <p className="my-3">Use the first Excel sheet or CSV and the exact category name or slug. Products go to the oldest active merchant.</p>
      <div className="mb-4 rounded-xl bg-emerald-50 p-3 text-emerald-950">
        <b>Match your photos</b>
        <p className="mt-1">Enter <code>honey.jpg</code> in the <b>image</b> column or paste a direct HTTPS image link.</p>
        <p className="mt-1">Leave image blank to match the SKU, or the product name if there’s no SKU. For example, SKU <b>HONEY500</b> matches <b>HONEY500.png</b>. SKU is only used for matching.</p>
      </div>
      <fieldset disabled={busy} className="grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2">
        <label>Spreadsheet · up to 500 rows<input ref={sheet} type="file" accept=".xlsx,.xls,.csv" onChange={reset} className="mt-2 block w-full file:mr-2 file:font-bold" /></label>
        <label>Optional ZIP or photos · up to 50<input ref={files} type="file" multiple accept=".zip,.jpg,.jpeg,.png,.webp" onChange={reset} className="mt-2 block w-full file:mr-2 file:font-bold" /></label>
      </fieldset>
      <p className="my-3 text-xs text-slate-600">Preview downloads linked images in your browser. Use trusted links only. Photos up to 8 MB each. ZIP up to 100 MB. Embedded Excel photos are ignored.</p>
      <label className="mb-3 flex items-center gap-2"><input type="checkbox" checked={requirePhotos} disabled={busy} onChange={e=>setRequirePhotos(e.target.checked)} />Require a photo for every product</label>
      <button type="button" className={button} disabled={busy} onClick={preview}>Preview products</button>
      <p role="status" className="my-3 font-medium">{message}</p>
      {rows.length > 0 && <>
        <p className="mb-2 font-bold">{rows.length} products · {photoCount} photos · {rows.length-photoCount} without photos · {errors} errors</p>
        {unused.length>0 && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-amber-900">Unmatched in original selection ({unused.length}): {unused.slice(0,5).join(", ")}{unused.length>5?"…":""}</p>}
        <div className="max-h-[38vh] overflow-auto"><table className="w-full min-w-[590px] text-left text-xs">
          <thead className="sticky top-0 bg-slate-100"><tr>{["Row","Photo","Product","Category","Price / MRP","Status"].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{rows.map(r => <tr key={r.line} className="border-b border-slate-100">
            <td className="p-2">{r.line}</td><td className="max-w-36 p-2">{r.photo ? <img src={r.photo} alt={r.item.name} className="h-12 w-12 object-contain" /> : r.item.emoji}
              {r.filename && <span className="block truncate" title={r.filename}>{r.filename}</span>}
              {!r.error && !finished && <div className="mt-1 flex flex-wrap gap-2">
                <label className="cursor-pointer font-bold text-emerald-800 underline focus-within:ring-2">{r.photo?"Change":"Add photo"}
                  <input type="file" disabled={busy} className="sr-only" aria-label={"Photo for row "+r.line} accept="image/jpeg,image/png,image/webp"
                    onChange={event=>{const file=event.currentTarget.files?.[0]; event.currentTarget.value=""; if(file) void changePhoto(r,file);}}/>
                </label>
                {(r.photo || r.photoError) && <button type="button" disabled={busy} className="underline" onClick={()=>void changePhoto(r)}>{r.photo?"Remove":"Skip photo"}</button>}
              </div>}
            </td>
            <td className="p-2">{r.item.name}<br/>{r.item.brand} · {r.item.unit}</td><td>{r.category}</td>
            <td>₹{r.item.pricePaise/100} / ₹{r.item.mrpPaise/100}</td>
            <td className={issue(r) ? "text-red-700" : "text-emerald-800"}>{issue(r) || (r.photo ? "Ready" : "Emoji only")}</td>
          </tr>)}</tbody>
        </table></div>
        <div className="mt-4">{errors ? "Resolve flagged photos here. For spreadsheet errors, edit the sheet and preview again." :
          <button type="button" className={button} disabled={busy || finished} onClick={submit}>Import {rows.length} products with {photoCount} photos</button>}</div>
      </>}
    </dialog>
  </>;
}
