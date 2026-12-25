const MAX_PHOTO_LENGTH = 1_500_000;
const MAX_PHOTO_SIDE = 1400;
const QUALITIES = [0.85, 0.72, 0.55] as const;

function isEncoding(value: string, mime: string) {
  return value.startsWith(`data:${mime};base64,`) && !value.endsWith(",");
}

function fits(value: string, mime: string) {
  return isEncoding(value, mime) && value.length <= MAX_PHOTO_LENGTH;
}

export async function preparePhoto(file: File) {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();

    const canvas = document.createElement("canvas");
    const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(image.width, image.height));
    const redraw = (factor: number) => {
      canvas.width = Math.max(1, Math.round(image.width * factor));
      canvas.height = Math.max(1, Math.round(image.height * factor));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Photo encoding is unavailable");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return context;
    };
    const context = redraw(scale);

    for (const quality of QUALITIES) {
      const webp = canvas.toDataURL("image/webp", quality);
      // Browsers may silently produce PNG when WebP encoding is unsupported.
      if (!isEncoding(webp, "image/webp")) break;
      if (fits(webp, "image/webp")) return webp;
    }

    if (file.type !== "image/jpeg") {
      const png = canvas.toDataURL("image/png");
      if (fits(png, "image/png")) return png;
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      // Downsample transparent fallback images; never flatten them to JPEG.
      if (pixels.some((value, index) => index % 4 === 3 && value < 255)) {
        for (const factor of [0.75, 0.55, 0.4, 0.25]) {
          redraw(scale * factor);
          const smallerPng = canvas.toDataURL("image/png");
          if (fits(smallerPng, "image/png")) return smallerPng;
        }
        throw new Error("Transparent photo exceeds the size limit");
      }
    }

    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const quality of QUALITIES) {
      const jpeg = canvas.toDataURL("image/jpeg", quality);
      if (fits(jpeg, "image/jpeg")) return jpeg;
    }
    throw new Error("Photo exceeds the size limit");
  } finally {
    URL.revokeObjectURL(source);
  }
}
