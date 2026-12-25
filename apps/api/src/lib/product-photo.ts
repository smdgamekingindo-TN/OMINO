import { driveImagesConfigured, uploadDriveImage } from "./google-drive";

type StoredPhoto = { imageDataUrl: null; imageDriveFileId: string | null };
type StoredPhotoResult =
  | { ok: true; fields: StoredPhoto }
  | { ok: false; status: 424; message: string };

// Only signed-in admin product handlers call this after validating the image.
// 424 keeps dependency failures from being treated as unhealthy API replicas.
export async function persistProductPhoto(data: string | null | undefined, name: string): Promise<StoredPhotoResult> {
  if (!data) return { ok: true, fields: { imageDataUrl: null, imageDriveFileId: null } };
  if (!driveImagesConfigured()) {
    return { ok: false, status: 424, message: "Product photo storage is not configured. Connect Google Drive before saving a photo." };
  }

  const extension = data.startsWith("data:image/webp;") ? "webp" : data.startsWith("data:image/png;") ? "png" : "jpg";
  try {
    const fileId = await uploadDriveImage(data, `${name.slice(0, 110)}.${extension}`);
    return { ok: true, fields: { imageDataUrl: null, imageDriveFileId: fileId } };
  } catch {
    // Do not log provider bodies or pass OAuth errors through to clients.
    console.warn("[api] Product photo upload failed");
    return { ok: false, status: 424, message: "Google Drive could not save the product photo. Check the Drive connection and try again." };
  }
}
