# Restore an OMINO backup into a separate database

Use Node.js 22+ and PostgreSQL 18+ command-line tools. Download the timestamped encrypted `.dump.omino.enc` from the private backup folder without editing it. Provision an **empty database on a different server** from production, preferably a fresh Neon PostgreSQL 18 project that provides the extensions in the archive. Use its **direct** URL, not the pooler URL. Do not allow other writers to use the destination during recovery.

From the repository root in Bash, enter credentials silently. Do not put secrets in flags, shell history, or chat:

```bash
read -rsp 'Original backup encryption key: ' OMINO_BACKUP_ENCRYPTION_KEY; echo
export OMINO_BACKUP_ENCRYPTION_KEY
read -rsp 'Separate target direct PostgreSQL URL: ' OMINO_RESTORE_TARGET_URL; echo
export OMINO_RESTORE_TARGET_URL

node scripts/restore-omino-backup.mjs ./omino-db-TIMESTAMP.dump.omino.enc \
  --source-host CURRENT_PRODUCTION_HOSTNAME \
  --confirm-host EXACT_TARGET_HOSTNAME \
  --confirm-db EXACT_TARGET_DATABASE

unset OMINO_BACKUP_ENCRYPTION_KEY OMINO_RESTORE_TARGET_URL
```

Use the actual current production database hostname (not the Render URL). Confirm the destination hostname literally; include `:<port>` if provided in the URL. The tool rejects the declared source host (including its Neon pooler alias), requires certificate and hostname verification for hosted targets, and refuses a destination containing user objects. It permits preinstalled `plpgsql` and `pg_session_jwt` and their catalog-declared extension members only. Direct URLs may include `channel_binding=require` or `prefer`; other unrecognized connection parameters are refused. It authenticates the encrypted archive before contacting the destination, then restores all available objects and data in a transaction without reproducing source owners or grants. Stock PostgreSQL may lack a Neon extension: use a compatible Neon restore target instead of silently dropping objects. For a synthetic local test only, pass `--allow-loopback`.

On success, review the four reported app-table counts. For deeper validation, check customer checkout, order tracking, merchant and rider workflows with test accounts at the recovery target before considering a separate cutover. Nothing here updates Render, credentials, or traffic, and it does not restore external media stored separately in Drive. If the restore fails inside the transaction, PostgreSQL rolls it back. If the restore commits but validation fails, leave traffic pointed at the current app while you investigate the recovery target.
