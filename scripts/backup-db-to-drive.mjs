import { createHash, randomBytes, createCipheriv } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { multipartBody } from "./backup-multipart.mjs";
import { pipeline } from "node:stream/promises";
import { BACKUP_VERIFIED_PROPERTY, BACKUP_VERIFIED_VALUE, getDriveToken } from "./verify-drive-backup.mjs";

const run = promisify(execFile);
const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

function encryptionKey() {
  const encoded = required("OMINO_BACKUP_ENCRYPTION_KEY");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) {
    throw new Error("OMINO_BACKUP_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  }
  return key;
}

async function md5File(path) {
  const hash = createHash("md5");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function verifyDriveUpload({ fileId, fileName, fileSize, expectedMd5, folderId, token }) {
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`);
  url.searchParams.set("fields", "id,name,size,md5Checksum,parents,trashed");
  url.searchParams.set("supportsAllDrives", "true");

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const metadata = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(metadata.error?.message ?? "Google Drive upload verification failed");
  }

  const valid =
    metadata.id === fileId &&
    metadata.name === fileName &&
    Number(metadata.size) === fileSize &&
    metadata.md5Checksum?.toLowerCase() === expectedMd5 &&
    metadata.parents?.includes(folderId) &&
    metadata.trashed === false;

  if (!valid) {
    throw new Error("Google Drive backup verification failed: stored file metadata or MD5 checksum did not match");
  }
  console.log(`Google Drive verified encrypted backup: ${metadata.name} (${metadata.size} bytes, MD5 ${metadata.md5Checksum})`);
}

async function markBackupVerified(fileId, token) {
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`);
  url.searchParams.set("fields", "id,appProperties");
  url.searchParams.set("supportsAllDrives", "true");
  const result = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ appProperties: { [BACKUP_VERIFIED_PROPERTY]: BACKUP_VERIFIED_VALUE } }),
  });
  const marked = await result.json().catch(() => ({}));
  if (!result.ok || marked.id !== fileId || marked.appProperties?.[BACKUP_VERIFIED_PROPERTY] !== BACKUP_VERIFIED_VALUE) {
    throw new Error("Verified backup metadata could not be marked in Google Drive");
  }
}

async function main() {
  const databaseUrl = required("DATABASE_URL");
  const folderId = required("GOOGLE_DRIVE_BACKUP_FOLDER_ID");
  const key = encryptionKey();
  const tempDir = await mkdtemp(join(tmpdir(), "omino-backup-"));
  const dumpPath = join(tempDir, "database.dump");
  const encryptedPath = join(tempDir, "database.dump.omino.enc");

  try {
    console.log("Creating PostgreSQL custom-format dump...");
    await run("pg_dump", ["--dbname", databaseUrl, "--format=custom", "--no-owner", "--no-privileges", "--file", dumpPath], {
      maxBuffer: 10 * 1024 * 1024,
    });

    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    await writeFile(encryptedPath, Buffer.concat([Buffer.from("OMINO-DB-BACKUP-V1\n"), nonce]));
    await pipeline(createReadStream(dumpPath), cipher, createWriteStream(encryptedPath, { flags: "a" }));
    await appendFile(encryptedPath, cipher.getAuthTag());

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fileName = `omino-db-${timestamp}.dump.omino.enc`;
    const metadata = Buffer.from(JSON.stringify({
      name: fileName,
      mimeType: "application/octet-stream",
      parents: [folderId],
      description: "AES-256-GCM encrypted OMINO PostgreSQL backup",
    }));
    const boundary = `omino_backup_${randomBytes(18).toString("hex")}`;
    const prefix = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`),
      metadata,
      Buffer.from(`\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
    ]);
    const suffix = Buffer.from(`\r\n--${boundary}--`);
    const fileSize = (await stat(encryptedPath)).size;
    const expectedMd5 = await md5File(encryptedPath);
    const body = multipartBody(prefix, createReadStream(encryptedPath), suffix);
    const token = await getDriveToken();
    const response = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,size,md5Checksum",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
          "Content-Length": String(prefix.length + fileSize + suffix.length),
        },
        // Node's fetch requires duplex for a streamed request body.
        body,
        duplex: "half",
      },
    ).catch(() => { throw new Error("Google Drive upload request failed while sending encrypted backup"); });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.id) {
      throw new Error(result.error?.message ?? "Google Drive backup upload failed");
    }

    await verifyDriveUpload({
      fileId: result.id,
      fileName,
      fileSize,
      expectedMd5,
      folderId,
      token,
    });
    await markBackupVerified(result.id, token);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("OMINO backup failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
