import { z } from "zod";
import { discountPercent } from "./pricing";
import type { HomePayload } from "./types";

const label = z.string().trim().min(1).max(60);
const row = z.object({
  title: label,
  source: z.string().min(1).max(120),
  enabled: z.boolean(),
  endsAt: z.string().datetime().nullable(),
});
const chip = z
  .object({
    label: label.max(28),
    kind: z.enum(["all", "price", "discount"]),
    value: z.number().int().min(0).max(1000000),
  })
  .refine(
    (c) =>
      c.kind === "all" ||
      (c.value > 0 && (c.kind !== "discount" || c.value <= 100)),
    "Enter a positive price in rupees or a discount from 1 to 100.",
  );
export const shopSchema = z
  .object({
    sections: z.array(row).max(20),
    filters: z.array(chip).max(12),
    showCombos: z.boolean(),
    showBuyAgain: z.boolean(),
  })
  .refine(
    (s) =>
      new Set(s.filters.map((f) => f.label.toLowerCase())).size ===
        s.filters.length &&
      s.filters.filter((f) => f.kind === "all").length <= 1,
    "Use unique filter names and only one All button.",
  );
export type Shop = z.infer<typeof shopSchema>;
export type ShopEditorData = {
  revision: number;
  shop: Shop;
  sources: { id: string; name: string }[];
};
export const defaultShop: Shop = {
  sections: [
    { title: "Best sellers", source: "best", enabled: true, endsAt: null },
    { title: "Dairy", source: "category:dairy", enabled: true, endsAt: null },
    {
      title: "Fruits & vegetables",
      source: "category:fruits-veg",
      enabled: true,
      endsAt: null,
    },
    { title: "Snacks", source: "category:snacks", enabled: true, endsAt: null },
    { title: "Drinks", source: "category:drinks", enabled: true, endsAt: null },
  ],
  filters: [],
  showCombos: true,
  showBuyAgain: true,
};

export function shopShelves(
  home: HomePayload | null | undefined,
  selected: string,
) {
  const filter = home?.filters?.find((f) => f.label === selected);
  const shelves = (home?.shelves ?? []).filter((s) => s.id !== "deals");
  if (!filter || filter.kind === "all") return shelves;
  return shelves
    .map((s) => ({
      ...s,
      products: s.products.filter((p) =>
        filter.kind === "price"
          ? p.pricePaise <= filter.value * 100
          : discountPercent(p.pricePaise, p.mrpPaise) >= filter.value,
      ),
    }))
    .filter((s) => s.products.length);
}

export function countdown(end: string, now: number) {
  const seconds = Math.ceil((Date.parse(end) - now) / 1000);
  if (!(seconds > 0)) return "";
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}

// Admin dates are always entered as Indian Standard Time.
export function localEnd(end: string | null) {
  return end
    ? new Date(Date.parse(end) + 19800000)
        .toISOString()
        .slice(0, 16)
        .replace("T", " ")
    : "";
}
export function parseEnd(input: string) {
  if (!input.trim()) return null;
  const date = new Date(input.trim().replace(" ", "T") + ":00+05:30");
  if (
    !Number.isFinite(date.getTime()) ||
    localEnd(date.toISOString()) !== input.trim().replace("T", " ")
  )
    throw Error("Use YYYY-MM-DD HH:mm in IST, or leave the end time blank.");
  return date.toISOString();
}

export function moveRow<T>(rows: T[], index: number, step: number) {
  const copy = [...rows];
  if (index + step >= 0 && index + step < rows.length)
    copy.splice(index + step, 0, ...copy.splice(index, 1));
  return copy;
}
