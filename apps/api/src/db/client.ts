import { drizzle } from "drizzle-orm/postgres-js";
import { connectDatabase } from "./connection";
import * as schema from "./schema";

const url = process.env.RUNTIME_DATABASE_URL ?? process.env.DATABASE_URL ??
  (process.env.NODE_ENV === "production" ? undefined : "postgres://omino@127.0.0.1:54329/omino");

export const sql = connectDatabase(url, 10);
export const db = drizzle(sql, { schema });
