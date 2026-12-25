type Source = { width: number; height: number };
type Encoding = "png" | "webp";
type Encode = (format: Encoding, width: number, height: number, quality: number) => Promise<string | undefined>;
const maximumLength = 1_500_000;

export async function prepareMobilePhoto(source: Source, encode: Encode) {
  const { width, height } = source;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new Error("This photo has no usable dimensions.");
  }
  const maxSide = Math.max(width, height);
  function attempt(format: Encoding, side: number, quality: number) {
    const scale = Math.min(1, side / maxSide);
    return encode(format, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), quality);
  }
  function fit(format: Encoding, bytes: string | undefined) {
    if (!bytes) return undefined;
    const matches = format === "webp" ? bytes.startsWith("UklGR") && bytes.slice(11, 16) === "XRUJQ" : bytes.startsWith("iVBORw0KGgo");
    if (!matches) return undefined;
    const url = `data:image/${format};base64,${bytes}`;
    return url.length <= maximumLength ? url : undefined;
  }

  // Native codecs differ by platform. Never label output WebP unless its bytes say WebP.
  for (const [side, quality] of [[1400, 0.8], [1000, 0.65], [720, 0.58]]) {
    try {
      const url = fit("webp", await attempt("webp", side, quality));
      if (url) return url;
    } catch {
      break; // Codec unavailable; a resized PNG fallback preserves transparency.
    }
  }
  for (const side of [1000, 720, 480]) {
    const url = fit("png", await attempt("png", side, 1));
    if (url) return url;
  }
  throw new Error("Choose a smaller photo. The encoded upload limit is 1.5 MB.");
}
