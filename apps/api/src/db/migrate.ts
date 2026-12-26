import { readFile } from "node:fs/promises";
import { connectDatabase } from "./connection";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to apply database migrations");
}

const client = connectDatabase(databaseUrl, 1);
try {
  const [schema] = await client`SELECT to_regclass('public.riders') IS NOT NULL AS installed`;
  const files = [
    "0013_merchants_and_stockless_catalog.sql",
    "0020_partner_applications.sql",
    "0021_catalog_and_request_images.sql",
    "0022_pricing_config.sql",
    "0029_variable_fees.sql",
    "0023_checkout_pricing.sql",
    "0024_auth_limits.sql",
    "0025_shop.sql",
  ];
  if (schema.installed) {
    files.push(
      "0015_rider_availability.sql",
      "0017_fcm_devices.sql",
      "0017_web_push_subscriptions.sql",
      "0018_rider_accounts.sql",
      "0019_product_image_columns.sql",
      "0026_checkout_requests.sql",
      "0027_notification_read_receipts.sql",
      "0028_delivery_zones.sql",
      "0030_delivery.sql",
    );
  }
  for (const filename of files) {
    const migrationUrl = new URL(`../../drizzle/${filename}`, import.meta.url);
    const migration = await readFile(migrationUrl, "utf8");
    await client.unsafe(migration);
    console.info(`[db] ${filename} applied`);
  }
} finally {
  await client.end();
}
