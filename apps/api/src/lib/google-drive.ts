import { randomUUID } from "node:crypto";

type DriveToken = { value: string; expiresAt: number };
let cachedToken: DriveToken | null = null;

export function driveImagesConfigured() {
  return ["GOOGLE_DRIVE_CLIENT_ID", "GOOGLE_DRIVE_CLIENT_SECRET", "GOOGLE_DRIVE_REFRESH_TOKEN", "GOOGLE_DRIVE_FOLDER_ID"]
    .every(name => Boolean(process.env[name]?.trim()));
}

function driveConfig() {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim();
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim();
  if (!clientId || !clientSecret || !refreshToken || !folderId) {
    throw Object.assign(
      new Error("Google Drive image storage is not configured. Set GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN and GOOGLE_DRIVE_FOLDER_ID."),
      { status: 503 },
    );
  }
  return { clientId, clientSecret, refreshToken, folderId };
}

async function accessToken(signal?: AbortSignal): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const config = driveConfig();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(8_000)]) : AbortSignal.timeout(8_000),
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const payload = await response.json().catch(() => ({})) as {
    access_token?: string; expires_in?: number; error_description?: string;
  };
  if (!response.ok || !payload.access_token) {
    cachedToken = null;
    throw Object.assign(new Error(payload.error_description ?? "Google Drive authorization failed"), { status: 502 });
  }
  cachedToken = {
    value: payload.access_token,
    expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000,
  };
  return cachedToken.value;
}

function parseImageDataUrl(dataUrl: string) {
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw Object.assign(new Error("Product image must be a valid JPEG, PNG, WEBP or GIF"), { status: 400 });
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) {
    throw Object.assign(new Error("Product image must be smaller than 5 MB"), { status: 400 });
  }
  return { mimeType: match[1], bytes };
}

export async function uploadDriveImage(dataUrl: string, fileName: string): Promise<string> {
  const config = driveConfig();
  const { mimeType, bytes } = parseImageDataUrl(dataUrl);
  const signal = AbortSignal.timeout(20_000);
  const token = await accessToken(signal);
  const boundary = `omino_drive_${randomUUID().replace(/-/g, "")}`;
  const metadata = JSON.stringify({
    name: fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120),
    mimeType,
    parents: [config.folderId],
  });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id", {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
      "Content-Length": String(body.length),
    },
    body,
  });
  const result = await response.json().catch(() => ({})) as { id?: string; error?: { message?: string } };
  if (!response.ok || !result.id) {
    throw Object.assign(new Error(result.error?.message ?? "Google Drive image upload failed"), { status: 502 });
  }
  return result.id;
}

export async function downloadDriveImage(fileId: string): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  const token = await accessToken();
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
    signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw Object.assign(new Error(detail || "Google Drive image could not be loaded"), { status: 502 });
  }
  const contentType = response.headers.get("content-type") ?? "application/octet-stream";
  if (!/^image\/(jpeg|png|webp|gif)$/.test(contentType)) {
    throw Object.assign(new Error("Stored Drive file is not a supported image"), { status: 415 });
  }
  return { bytes: await response.arrayBuffer(), contentType };
}

export async function uploadDriveMedia(bytes: Uint8Array, mimeType: string, fileName: string): Promise<string> {
  const config = driveConfig();
  const token = await accessToken();
  const boundary = `omino_drive_media_${randomUUID().replace(/-/g, "")}`;
  const metadata = JSON.stringify({
    name: fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120),
    mimeType,
    parents: [config.folderId],
  });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    Buffer.from(bytes),
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id", {
    signal: AbortSignal.timeout(20_000),
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
      "Content-Length": String(body.length),
    },
    body,
  });
  const result = await response.json().catch(() => ({})) as { id?: string; error?: { message?: string } };
  if (!response.ok || !result.id) {
    throw Object.assign(new Error(result.error?.message ?? "Google Drive media upload failed"), { status: 502 });
  }
  return result.id;
}

export async function downloadDriveMedia(fileId: string): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  const token = await accessToken();
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
    signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw Object.assign(new Error("Stored chat media could not be loaded"), { status: 502 });
  }
  return {
    bytes: await response.arrayBuffer(),
    contentType: response.headers.get("content-type") ?? "application/octet-stream",
  };
}
