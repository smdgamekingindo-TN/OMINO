import { appendFile } from "node:fs/promises";
import { getDriveToken, isBackupDue, listBackups } from "./verify-drive-backup.mjs";

async function main() {
  const output = process.env.GITHUB_OUTPUT;
  if (!output) throw new Error("GITHUB_OUTPUT is required");
  const folderId = process.env.GOOGLE_DRIVE_BACKUP_FOLDER_ID?.trim();
  if (!folderId) throw new Error("Missing GOOGLE_DRIVE_BACKUP_FOLDER_ID");
  const force = process.env.OMINO_FORCE_BACKUP === "true";
  const due = force || isBackupDue(await listBackups(folderId, await getDriveToken()), folderId);
  await appendFile(output, `due=${due}\n`);
  console.log(force ? "Manual force requested."
    : due ? "Backup due: no verified file is less than 72 hours old."
    : "Backup skipped successfully: a verified file is less than 72 hours old.");
}

main().catch(error => {
  console.error("OMINO backup eligibility check failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
