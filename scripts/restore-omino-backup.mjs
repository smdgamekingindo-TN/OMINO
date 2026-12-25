import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const REQUIRED_TABLES = ["users", "orders", "order_items", "products"];
export const EMPTY_SQL = `
WITH allowed_extensions AS (
  SELECT oid FROM pg_extension WHERE extname IN ('plpgsql','pg_session_jwt')
), member AS (
  SELECT d.classid, d.objid FROM pg_depend d
  JOIN allowed_extensions e ON e.oid = d.refobjid
  WHERE d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e' AND d.objsubid = 0
), outside_system_schema AS (
  SELECT oid FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','pg_toast')
)
SELECT NOT EXISTS (
  SELECT 1 FROM outside_system_schema n WHERE n.oid <> 'public'::regnamespace
    AND NOT EXISTS (SELECT 1 FROM member m WHERE m.classid = 'pg_namespace'::regclass AND m.objid = n.oid)
  UNION ALL SELECT 1 FROM pg_class c JOIN outside_system_schema n ON n.oid = c.relnamespace
    WHERE NOT EXISTS (SELECT 1 FROM member m WHERE m.classid = 'pg_class'::regclass AND m.objid = c.oid)
  UNION ALL SELECT 1 FROM pg_proc p JOIN outside_system_schema n ON n.oid = p.pronamespace
    WHERE NOT EXISTS (SELECT 1 FROM member m WHERE m.classid = 'pg_proc'::regclass AND m.objid = p.oid)
  UNION ALL SELECT 1 FROM pg_type t JOIN outside_system_schema n ON n.oid = t.typnamespace
    WHERE NOT EXISTS (SELECT 1 FROM member m WHERE m.classid = 'pg_type'::regclass AND m.objid = t.oid)
  UNION ALL SELECT 1 FROM pg_extension e WHERE NOT EXISTS (SELECT 1 FROM allowed_extensions a WHERE a.oid = e.oid)
  UNION ALL SELECT 1 FROM pg_largeobject_metadata
)`;
const COUNT_SQL = REQUIRED_TABLES.map(table =>
  `SELECT '${table}', count(*)::text FROM public.${table}`
).join(" UNION ALL ");

const canonicalHost = value => value.toLowerCase().replace(/\.$/, "").replace(/-pooler(?=\.)/, "");
const hostname = value => /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(value);
const loopback = new Set(["localhost","127.0.0.1","[::1]"]);

export function authorizeTarget(raw, { sourceHost, confirmHost, confirmDb, allowLoopback = false } = {}) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("Set OMINO_RESTORE_TARGET_URL to a valid PostgreSQL connection URL."); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.username || !url.hostname || url.hash ||
      !/^\/[a-zA-Z0-9_-]+$/.test(url.pathname) ||
      (!hostname(url.hostname) && !loopback.has(url.hostname)) ||
      [...url.searchParams.keys()].some(key => !["sslmode", "channel_binding"].includes(key)) ||
      ["sslmode", "channel_binding"].some(key => url.searchParams.getAll(key).length > 1)) {
    throw new Error("Use a direct PostgreSQL URL with an explicit username and simple database name; only sslmode and channel_binding are accepted.");
  }
  const host = url.hostname.toLowerCase();
  const db = url.pathname.slice(1);
  const port = url.port || "5432";
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error("Invalid target port.");
  if (!sourceHost || !hostname(sourceHost) || canonicalHost(sourceHost) === canonicalHost(host))
    throw new Error("Supply the actual production hostname with --source-host and restore to a different server.");
  if (!loopback.has(host) && (!host.includes(".") || /^\d+(?:\.\d+)+$/.test(host) || /-pooler(?=\.)/.test(host)))
    throw new Error("Use a direct hosted database hostname, not a pooler, IP address, or local alias.");
  if (confirmHost !== (url.port ? `${host}:${port}` : host) || confirmDb !== db)
    throw new Error("Target host and database did not match --confirm-host and --confirm-db.");
  const mode = url.searchParams.get("sslmode");
  const binding = url.searchParams.get("channel_binding");
  if ((binding && !["require", "prefer"].includes(binding)) || (binding && loopback.has(host)))
    throw new Error("Hosted channel_binding must be require or prefer, and is not used for loopback.");
  if (loopback.has(host)) {
    if (!allowLoopback || (mode && mode !== "disable")) throw new Error("Loopback requires --allow-loopback and no TLS option other than disable.");
  } else if (mode && !["require", "verify-ca", "verify-full"].includes(mode)) {
    throw new Error("Hosted targets require verified TLS.");
  }
  let user, password;
  try { user = decodeURIComponent(url.username); password = decodeURIComponent(url.password); }
  catch { throw new Error("Invalid encoding in target connection credentials."); }
  if (!/^[a-zA-Z0-9_.@-]+$/.test(user) || password.includes("\0") || (!loopback.has(host) && !password))
    throw new Error("Supply a plain database username and a password for a hosted target.");
  return {
    PGHOST: host.replace(/^\[|\]$/g, ""),
    PGPORT: port,
    PGDATABASE: db,
    PGUSER: user,
    PGPASSWORD: password,
    PGCONNECT_TIMEOUT: "10",
    PGAPPNAME: "omino-recovery",
    PGSSLMODE: loopback.has(host) ? "disable" : "verify-full",
    ...(!loopback.has(host) ? { PGSSLROOTCERT: "system", PGCHANNELBINDING: binding ?? "prefer" } : {}),
  };
}

function safeEnv() {
  return Object.fromEntries(["PATH","SystemRoot","TMPDIR","TEMP","TMP","LANG"].flatMap(k =>
    process.env[k] === undefined ? [] : [[k, process.env[k]]]
  ));
}

function run(executable, args, env, phase) {
  const r = spawnSync(executable, args, { env, encoding: "utf8", maxBuffer: 20 * 1024 * 1024, timeout: 60 * 60 * 1000 });
  if (r.error || r.status !== 0) throw new Error(`${phase} failed${r.error?.code === "ENOENT" ? " (required executable not found)" : ""}; no subprocess output was printed.`);
  return r.stdout;
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { "source-host": {type:"string"}, "confirm-host": {type:"string"}, "confirm-db": {type:"string"}, "allow-loopback": {type:"boolean"} },
    allowPositionals: true,
  });
  if (positionals.length !== 1) throw new Error("Usage: node scripts/restore-omino-backup.mjs <backup.enc> --source-host HOST --confirm-host HOST --confirm-db DATABASE");
  const target = authorizeTarget(process.env.OMINO_RESTORE_TARGET_URL, {
    sourceHost: values["source-host"], confirmHost: values["confirm-host"],
    confirmDb: values["confirm-db"], allowLoopback: values["allow-loopback"],
  });
  const key = process.env.OMINO_BACKUP_ENCRYPTION_KEY;
  if (!key) throw new Error("Set the original OMINO_BACKUP_ENCRYPTION_KEY in the environment.");
  const env = safeEnv(), pgEnv = { ...env, ...target };
  for (const tool of ["pg_restore","psql"]) {
    const version = run(tool, ["--version"], env, `${tool} version check`);
    const major = Number(/\(PostgreSQL\)\s+(\d+)/.exec(version)?.[1]);
    if (!(major >= 18)) throw new Error(`Use ${tool} from PostgreSQL 18 or later.`);
  }
  const query = (sql, phase) => run("psql", ["-X","-A","-t","-F","\t","--no-password","-v","ON_ERROR_STOP=1","-c",sql], pgEnv, phase).trim();
  const directory = await mkdtemp(join(tmpdir(), "omino-recovery-"));
  try {
    const dump = join(directory, "database.dump");
    const decrypt = fileURLToPath(new URL("./decrypt-db-backup.mjs", import.meta.url));
    run(process.execPath, [decrypt, resolve(positionals[0]), dump], { ...env, OMINO_BACKUP_ENCRYPTION_KEY: key }, "Backup authentication/decryption");
    const toc = run("pg_restore", ["--list", dump], env, "Archive inspection");
    for (const table of REQUIRED_TABLES) {
      if (!new RegExp(`^\\d+;[ \\t]+\\d+[ \\t]+\\d+[ \\t]+TABLE[ \\t]+public[ \\t]+${table}[ \\t]+`, "m").test(toc))
        throw new Error(`Archive is missing required OMINO table: ${table}.`);
    }
    if (query(EMPTY_SQL, "Target emptiness check") !== "t")
      throw new Error("Target database is not empty. Nothing was restored.");
    run("pg_restore", ["--no-password","--single-transaction","--exit-on-error","--no-owner","--no-privileges","--dbname",target.PGDATABASE,dump], pgEnv, "Transactional PostgreSQL restore");
    let counts;
    try { counts = query(COUNT_SQL, "Post-restore count validation").split("\n").sort(); }
    catch { throw new Error("Restore committed but table counts could not be retrieved. Do not enable traffic."); }
    if (counts.length !== REQUIRED_TABLES.length || !counts.every((row, i) => new RegExp(`^${[...REQUIRED_TABLES].sort()[i]}\\t\\d+$`).test(row)))
      throw new Error("Restore committed but required table counts did not validate. Do not enable traffic.");
    console.log("Restore committed and required table counts verified (no records printed):");
    for (const row of counts) console.log(row.replace("\t", ": "));
    console.log("No app or hosting configuration was changed.");
  } finally { await rm(directory, { recursive: true, force: true }); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {
    // parseArgs may include a supplied value in its message. Never echo it.
    console.error(error?.code?.startsWith("ERR_PARSE_ARGS") ? "Invalid arguments. Supply only the documented flags and encrypted backup path." :
      error instanceof Error ? error.message : "Restore failed.");
    process.exitCode = 1;
  });
}
