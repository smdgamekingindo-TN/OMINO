import { and, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { Category, ComboCrate, Product } from "@omino/shared";
import { db } from "../db/client";
import { banners, categories, merchants, products } from "../db/schema";

export function toProduct(row: {
  id: string;
  slug: string;
  name: string;
  brand: string;
  unit: string;
  description: string;
  emoji: string;
  tint: string;
  imageVersion: string | null;
  pricePaise: number;
  mrpPaise: number;
  isDeal: boolean;
  isBestseller: boolean;
  categoryId: string;
  categoryName: string;
  merchantId: string;
  merchantName: string;
}): Product {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    brand: row.brand,
    unit: row.unit,
    description: row.description,
    emoji: row.emoji,
    tint: row.tint,
    imageUrl: row.imageVersion ? `/products/${row.id}/image?v=${row.imageVersion}` : `/art/${row.slug}.svg?v=2`,
    pricePaise: row.pricePaise,
    mrpPaise: row.mrpPaise,
    isDeal: row.isDeal,
    isBestseller: row.isBestseller,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    merchantId: row.merchantId,
    merchantName: row.merchantName,
  };
}

const productSelect = {
  id: products.id,
  slug: products.slug,
  name: products.name,
  brand: products.brand,
  unit: products.unit,
  description: products.description,
  emoji: products.emoji,
  tint: products.tint,
  imageVersion: sql<string | null>`md5(coalesce(${products.imageDriveFileId}, ${products.imageDataUrl}))`,
  pricePaise: products.pricePaise,
  mrpPaise: products.mrpPaise,
  isDeal: products.isDeal,
  isBestseller: products.isBestseller,
  categoryId: products.categoryId,
  categoryName: categories.name,
  merchantId: products.merchantId,
  merchantName: merchants.name,
};

export async function listProducts(
  where?: ReturnType<typeof eq> | ReturnType<typeof and>,
  executor: Pick<typeof db, "select"> = db,
) {
  const rows = await executor
    .select(productSelect)
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .innerJoin(merchants, and(eq(products.merchantId, merchants.id),eq(merchants.isActive,true),eq(merchants.paused,false)))
    .where(where);
  return rows.map(toProduct);
}

export async function getProduct(id: string) {
  const [row] = await db
    .select(productSelect)
    .from(products)
    .innerJoin(categories, eq(products.categoryId, categories.id))
    .innerJoin(merchants, and(eq(products.merchantId, merchants.id),eq(merchants.isActive,true),eq(merchants.paused,false)))
    .where(eq(products.id, id))
    .limit(1);
  if (!row) return null;

  const product = toProduct(row);
  const siblings = await listProducts(eq(products.categoryId, row.categoryId));
  if (siblings.length > 1) {
    product.variants = siblings.slice(0, 4).map((s) => ({
      id: s.id,
      unit: `${s.name.split(" ")[0]} · ${s.unit}`,
      pricePaise: s.pricePaise,
      mrpPaise: s.mrpPaise,
    }));
  }
  return product;
}

export async function comboCrates(): Promise<ComboCrate[]> {
  const all = await listProducts();
  const findByName = (name: string) =>
    all.find((p) => p.name.toLowerCase().includes(name.toLowerCase()));

  const defs = [
    {
      id: "breakfast-crate",
      title: "Morning Breakfast Crate",
      subtitle: "Milk, Bread, Eggs & Butter",
      emoji: "🥐",
      tint: "#ECFDF3",
      names: ["Toned Milk", "Whole Wheat Bread", "Farm Eggs", "Salted Butter"],
    },
    {
      id: "movie-crate",
      title: "Movie Night Munchies",
      subtitle: "Chips, Bhujia, Coke & Chocolate",
      emoji: "🍿",
      tint: "#FEF3C7",
      names: ["Classic Salted Chips", "Aloo Bhujia", "Coca-Cola", "Dairy Milk"],
    },
    {
      id: "quick-meal-crate",
      title: "Midnight Maggi Crate",
      subtitle: "Noodles, Soup & Frozen Peas",
      emoji: "🍜",
      tint: "#FFE4E6",
      names: ["Masala Noodles", "Tomato Soup", "Frozen Peas"],
    },
  ];

  const crates: ComboCrate[] = [];
  for (const def of defs) {
    const matched = def.names
      .map(findByName)
      .filter((p): p is Product => Boolean(p));
    if (matched.length < 2) continue;
    const mrpPaise = matched.reduce((sum, p) => sum + p.mrpPaise, 0);
    const bundlePricePaise = Math.round(mrpPaise * 0.85);
    crates.push({
      id: def.id,
      title: def.title,
      subtitle: def.subtitle,
      emoji: def.emoji,
      tint: def.tint,
      items: matched.map((p) => ({
        productId: p.id,
        name: p.name,
        unit: p.unit,
        emoji: p.emoji,
        pricePaise: p.pricePaise,
      })),
      bundlePricePaise,
      mrpPaise,
    });
  }
  return crates;
}

export async function searchProducts(query: string) {
  const terms = [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))];
  if (!terms.length) return [];
  const matches = await listProducts(and(...terms.map((term) => {
    const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
    return or(
      ilike(products.name, like),
      ilike(products.brand, like),
      ilike(products.unit, like),
      ilike(categories.name, like),
      ilike(merchants.name, like),
    );
  })));
  const phrase = terms.join(" ");
  function rank(product: Product) {
    const name = product.name.toLowerCase();
    if (name === phrase) return 0;
    if (name.startsWith(phrase)) return 1;
    if (terms.every(term => name.includes(term))) return 2;
    return 3;
  }
  return matches.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

// Send small, versioned URLs in lists. Fetch the actual image only when displayed.
function imagePath(table: typeof banners | typeof categories, kind: "banners" | "categories") {
  return sql<string | null>`case when ${table.imageDataUrl} is not null then
    '/catalog-images/' || ${kind}::text || '/' || ${table.id}::text || '?v=' || md5(${table.imageDataUrl}) end`;
}

export const categoryFields = {
  id: categories.id, name: categories.name, slug: categories.slug, tint: categories.tint,
  emoji: categories.emoji, parentId: categories.parentId, sortOrder: categories.sortOrder,
  imageUrl: imagePath(categories, "categories"),
};
export const bannerFields = {
  id: banners.id, title: banners.title, subtitle: banners.subtitle, tint: banners.tint,
  emoji: banners.emoji, sortOrder: banners.sortOrder, imageUrl: imagePath(banners, "banners"),
};

export async function productsForCategory(categoryId: string) {
  const [category] = await db
    .select(categoryFields)
    .from(categories)
    .where(eq(categories.id, categoryId))
    .limit(1);
  if (!category) return null;

  const children = await db
    .select(categoryFields)
    .from(categories)
    .where(eq(categories.parentId, category.id));

  const ids = [category.id, ...children.map((child) => child.id)];
  const items = await listProducts(inArray(products.categoryId, ids));
  return {
    category: {
      id: category.id,
      slug: category.slug,
      name: category.name,
      imageUrl: category.imageUrl,
      emoji: category.emoji,
      tint: category.tint,
      parentId: category.parentId,
      children: children.map(
        (child): Category => ({
          id: child.id,
          slug: child.slug,
          name: child.name,
          imageUrl: child.imageUrl,
          emoji: child.emoji,
          tint: child.tint,
          parentId: child.parentId,
        }),
      ),
    } satisfies Category,
    products: items,
  };
}

export async function categoryTree() {
  const rows = await db.select(categoryFields).from(categories).orderBy(categories.sortOrder);
  const parents = rows.filter((row) => !row.parentId);
  return parents.map(
    (parent): Category => ({
      id: parent.id,
      slug: parent.slug,
      name: parent.name,
      imageUrl: parent.imageUrl,
      emoji: parent.emoji,
      tint: parent.tint,
      parentId: null,
      children: rows
        .filter((row) => row.parentId === parent.id)
        .map((child) => ({
          id: child.id,
          slug: child.slug,
          name: child.name,
          imageUrl: child.imageUrl,
          emoji: child.emoji,
          tint: child.tint,
          parentId: child.parentId,
        })),
    }),
  );
}

export async function bestsellers() {
  return listProducts(eq(products.isBestseller, true));
}

export async function deals() {
  return listProducts(eq(products.isDeal, true));
}

export { sql };
