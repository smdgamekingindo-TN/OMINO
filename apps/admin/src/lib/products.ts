import * as XLSX from "xlsx";

type Category = { id: string; name: string; slug: string };
type Identity = { name: string; brand: string; unit: string };
const key = (value: string) => value.trim().toLowerCase();
const identity = (p: Identity) => JSON.stringify([p.name, p.brand, p.unit].map(key));

export async function readRows(file: File, categories: Category[], products: Identity[]) {
  if (file.size > 5_000_000) throw Error("Spreadsheet exceeds 5 MB.");
  const book = XLSX.read(await file.arrayBuffer(), { type: "array", sheetRows: 502, sheets: 0 });
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet) throw Error("No worksheet found.");
  const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
  if (range.e.r > 500 || range.e.c > 49) throw Error("Use up to 500 products and 50 columns per sheet.");
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  if (!rows.length) throw Error("No products found in the first worksheet.");
  const seen = new Set(products.map(identity));
  return rows.map((row, index) => {
    const fields = new Map(Object.entries(row).map(([k,v]) => [key(k), String(v ?? "").trim()]));
    const get = (k: string) => fields.get(k) || "";
    const name = get("name"), brand = get("brand") || "OMINO", unit = get("unit") || "1 pc";
    const image = get("image") || get("imageurl") || get("imagefile");
    const hint = key(get("category") || get("categoryslug"));
    const matches = categories.filter(c => key(c.slug) === hint || key(c.name) === hint);
    const category = matches.length === 1 ? matches[0] : undefined;
    const price = get("pricerupees") || get("price");
    const mrp = get("mrprupees") || get("mrp") || price;
    const paise = (value: string) => /^\d{1,8}(\.\d{1,2})?$/.test(value) ? Math.round(Number(value)*100) : 0;
    const pricePaise = paise(price), mrpPaise = paise(mrp);
    const item = { name, brand, unit, pricePaise, mrpPaise, categoryId: category?.id,
      emoji: get("emoji") || "📦", tint: get("tint") || "#EFEDFF", isDeal: mrpPaise > pricePaise };
    const id = identity(item);
    const error = seen.has(id) ? "Duplicate name, brand and unit" :
      !category ? "Use an exact category name or slug" :
      pricePaise < 100 || mrpPaise < pricePaise || mrpPaise > 2147483647 ? "Check price and MRP (₹1 minimum)" :
      name.length < 2 || name.length > (image ? 80 : 120) || brand.length > 60 || unit.length > (image ? 30 : 40) ||
      item.emoji.length > (image ? 8 : 16) || item.tint.length < 4 || item.tint.length > (image ? 16 : 20) ? "Check product details" : "";
    seen.add(id);
    return { item, image, sku:get("sku"), category: category?.name || hint, error, line: Number(row.__rowNum__ ?? index + 1) + 1 };
  });
}

const limit = 8_000_000;
async function boundedFile(stream: ReadableStream<Uint8Array>) {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  await stream.pipeTo(new WritableStream({
    write(chunk: Uint8Array) {
      size += chunk.length;
      if (size > limit) throw Error("Image exceeds 8 MB.");
      chunks.push(new Uint8Array(chunk));
    }
  }));
  const head = new Uint8Array(await new Blob(chunks).slice(0,12).arrayBuffer());
  const tag = String.fromCharCode(...head);
  const type = tag.startsWith("\x89PNG\r\n\x1a\n") ? "image/png" :
    tag.startsWith("\xff\xd8\xff") ? "image/jpeg" :
    tag.startsWith("RIFF") && tag.slice(8) === "WEBP" ? "image/webp" : "";
  if (!type) throw Error("Use a JPEG, PNG or WebP photo.");
  return new File(chunks, "photo", { type });
}

export async function photoSources(files: File[]) {
  const sources = new Map<string, () => Promise<File>>();
  const add = (path: string, read: () => Promise<File>) => {
    const name = key(path.split("/").pop() || "");
    if (sources.has(name)) throw Error("Duplicate filename: " + name);
    sources.set(name, read);
  };
  const close: Array<() => Promise<unknown>> = [];
  try {
    for (const file of files) {
      if (!/\.zip$/i.test(file.name)) {
        add(file.name, () => boundedFile(file.stream()));
        continue;
      }
      if (file.size > 100_000_000) throw Error("ZIP exceeds 100 MB.");
      const { ZipReader, BlobReader } = await import("@zip.js/zip.js");
      const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
      close.push(() => reader.close());
      let count = 0;
      for await (const entry of reader.getEntriesGenerator()) {
        if (++count > 1000) throw Error("Too many ZIP entries.");
        if (entry.directory || entry.filename.startsWith("__MACOSX/") || !/\.(jpe?g|png|webp)$/i.test(entry.filename)) continue;
        add(entry.filename, async () => {
          if (entry.encrypted || entry.uncompressedSize > limit) throw Error("Use unencrypted photos up to 8 MB.");
          const pipe = new TransformStream<Uint8Array, Uint8Array>();
          const [photo] = await Promise.all([boundedFile(pipe.readable),
            entry.getData(pipe.writable, { checkSignature: true }).catch(err => {
              void pipe.writable.abort(err).catch(() => {});
              throw err;
            })]);
          return photo;
        });
      }
    }
    return {
      names: Array.from(sources.keys()),
      async read(name: string) {
        if (/^https:\/\//i.test(name)) {
          const url = new URL(name);
          if (url.username || url.password) throw Error("Use public image links.");
          const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal: AbortSignal.timeout(15000) });
          if (!response.ok || !response.body) throw Error("Image unavailable. Try a ZIP.");
          return boundedFile(response.body);
        }
        const read = sources.get(key(name));
        if (!read) throw Error("No matching photo. Select a file or ZIP, or use a direct HTTPS URL.");
        return read();
      },
      close: () => Promise.all(close.map(fn => fn()))
    };
  } catch (error) {
    await Promise.allSettled(close.map(fn => fn()));
    throw error;
  }
}
