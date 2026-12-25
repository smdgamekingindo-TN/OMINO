# OMINO encrypted PostgreSQL backups

OMINO keeps PostgreSQL as its live database. Google Drive stores **encrypted backup files**, not live orders or customer records. Product images continue using the existing image folder/integration.

## GitHub Actions secrets

Add these repository Actions secrets before running the workflow:

| Secret | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection URL for the OMINO database |
| `OMINO_BACKUP_ENCRYPTION_KEY` | Base64-encoded 32-byte key |
| `GOOGLE_DRIVE_CLIENT_ID` | OAuth client ID |
| `GOOGLE_DRIVE_CLIENT_SECRET` | OAuth client secret |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | OAuth refresh token with permission to list, create, read and update backup-file metadata |
| `GOOGLE_DRIVE_BACKUP_FOLDER_ID` | Dedicated Google Drive folder ID for backups |

Generate a key locally (do not commit or send it in chat):

```bash
openssl rand -base64 32
```

Keep a separate offline copy of the key in a password manager or other secure recovery location. If this key is lost, encrypted backups cannot be decrypted. Do not store the key in Google Drive beside the backups.

The OAuth identity must have access to the dedicated backup folder. Use the same OAuth app for backup and verification so both can read the private upload-verification marker. Render image credentials and GitHub backup secrets are configured separately. Keep the folder private, separate from product photos, and do not put the backup key in Drive.

## Schedule and manual run

GitHub checks every six hours and creates a new timestamped encrypted file when the last verified backup is at least 72 hours old, or when none exists. A normal scheduled gap is about 72–78 hours plus runner or upload delays. A recent verified copy causes a normal skip. Use **GitHub → Actions → OMINO Encrypted Database Backup → Run workflow** with the **force** input to create a fresh file immediately.

The workflow fails if any required secret is missing, `pg_dump` fails, encryption fails, Google Drive rejects the upload, or the uploaded object fails verification. It never uploads the plaintext dump. Temporary local dump files are removed when the job finishes.

After upload, the script fetches the Drive file metadata and verifies its ID, name, size, MD5 checksum, parent backup folder, and non-trashed state. Only after the checks pass does the script mark the Drive file as verified. Unmarked files, including backups made before this change, remain in Drive but do not postpone a new backup.

## Decrypt and restore

Download an encrypted backup from the private Drive folder, then decrypt it locally:

```bash
read -rs -p 'Backup key: ' OMINO_BACKUP_ENCRYPTION_KEY; printf '\n'
export OMINO_BACKUP_ENCRYPTION_KEY
node scripts/decrypt-db-backup.mjs omino-db-backup.dump.omino.enc omino-restore.dump
unset OMINO_BACKUP_ENCRYPTION_KEY
```

The decrypt script authenticates the AES-256-GCM tag before writing plaintext and refuses to overwrite an existing output file. Restore only to the intended PostgreSQL database after reviewing the target:

```bash
pg_restore --dbname="$STAGING_DATABASE_URL" --no-owner --no-privileges omino-restore.dump
```

A restore should first be tested against a separate staging database. Keep the encryption key and database credentials out of shell history and logs. CI also runs `scripts/backup-restore-drill.mjs`: it creates isolated temporary PostgreSQL databases, writes sample rows, dumps and encrypts the source database, decrypts the backup with the production decryption script, restores it into the separate target database, and verifies the restored rows. The drill uses a generated test key and never connects to the production database.

## Security and current limits

- Encryption: AES-256-GCM with a fresh random 96-bit nonce per backup; the authentication tag is verified during decryption.
- Upload integrity: the stored Drive object is checked against the local encrypted file's byte size and MD5 checksum after upload. MD5 is used only for transfer-integrity comparison, not as the encryption or authentication mechanism.
- Transport: HTTPS to Google OAuth and Drive APIs; use a PostgreSQL provider connection URL with TLS enabled.
- The backup includes PostgreSQL data and schema in PostgreSQL custom dump format. It does not include Google Drive product-image objects themselves; those remain separate Drive assets referenced by database IDs.
- This workflow does not configure Supabase. The currently deployed Render API was previously connected to Neon, not an OMINO Supabase project. Do not point it at another project's database.
- Automatic Drive retention/deletion is not enabled. The CI restore drill validates the dump/encryption/decryption/restore path against temporary test databases; it does not validate live Google Drive credentials or restore production data. Keep the Drive folder private and maintain an independent copy of the encryption key.


## Backup retention audit (dry run)

Run the retention audit manually from the repository root:

```bash
GOOGLE_DRIVE_BACKUP_FOLDER_ID='your-folder-id' \\
GOOGLE_DRIVE_CLIENT_ID='your-client-id' \\
GOOGLE_DRIVE_CLIENT_SECRET='your-client-secret' \\
GOOGLE_DRIVE_REFRESH_TOKEN='your-refresh-token' \\
node scripts/backup-retention-audit.mjs
```

The audit lists only encrypted OMINO backup-shaped files in the configured folder. Its default policy marks files older than 30 days as candidates while always protecting the newest 7 valid backups. Override the policy with `OMINO_BACKUP_RETENTION_DAYS` and `OMINO_BACKUP_MINIMUM_KEEP`. It paginates Drive results and skips malformed dates, trashed files, and unrelated files. **This is intentionally report-only: the script contains no Drive delete request and cannot delete backups.** CI tests the selection rules using synthetic metadata; it does not access live Drive data. Review actual Drive inventory and restore health before any future deletion feature is designed.


## Automated Drive backup health verification

The **OMINO Backup Health Check** runs daily at 21:00 UTC (02:30 IST) and can be run manually. It checks the newest marked backup is no older than 84 hours, compares the encrypted file size and transfer checksum, authenticates it with AES-256-GCM, and restores it into an isolated PostgreSQL 18 service database. It checks restored user tables and never connects to production. The 84-hour limit allows a margin for scheduling delays; it does not change the 72-hour backup threshold. Older unmarked files can still be restored manually with the matching key.

## Failure notifications and recovery

The health check writes a failure summary to GitHub Actions. Review the run and fix the cause before relying on backups; no issue, Drive deletion, or production database change is performed automatically. A green synthetic drill is not proof that the live database can be backed up with the configured credentials. Before rollout, require one successful real upload followed by its isolated restore check.
