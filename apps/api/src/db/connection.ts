import postgres from "postgres";

// Runtime and startup migrations share transport policy, but can use separate roles.
export function connectionSettings(value: string | undefined, production: boolean) {
  if (!value) throw new Error("A database URL is required");
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Invalid database URL"); }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("Expected a PostgreSQL URL");
  const verified = production || url.hostname.endsWith(".neon.tech");
  if (!verified) return { url: value, ssl: undefined };
  // postgres.js parses sslmode independently. Do not let a URL downgrade TLS.
  for (const key of ["ssl", "sslmode", "sslrootcert"]) url.searchParams.delete(key);
  return { url: url.toString(), ssl: { rejectUnauthorized: true, servername: url.hostname } };
}

export function connectDatabase(value: string | undefined, max: number) {
  const { url, ssl } = connectionSettings(value, process.env.NODE_ENV === "production");
  return postgres(url, {
    max,
    connect_timeout: 15,
    idle_timeout: 60,
    ...(ssl ? { ssl } : {}),
  });
}
