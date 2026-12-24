"use client";

import {
  Bike,
  Gift,
  Phone,
  Pill,
  ShoppingBag,
  Snowflake,
  Sparkles,
  Utensils,
  Zap,
} from "lucide-react";
import { Artwork } from "@/components/Artwork";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { discountPercent, formatInr, type Category, type Product } from "@omino/shared";
import { api } from "@/lib/api";
import { CartDrawer } from "./CartDrawer";
import { MobileBottomBar } from "./MobileBottomBar";
import { useOmino } from "./OminoProvider";
import { OrdersModal } from "./OrdersModal";
import { PincodeModal } from "./PincodeModal";
import { ProductCard } from "./ProductCard";
import { ProductModal } from "./ProductModal";
import { WebHeader } from "./WebHeader";

type SortMode = "relevance" | "price_asc" | "price_desc" | "discount";
type QuickFilter = "all" | "under_99" | "high_discount";

export function Storefront() {
  const {
    home,
    pincode,
    user,
    orders,
    serviceability,
    loading,
    error,
    toast,
    favorites,
    addComboCrate,
    reorder,
    retryInit,
  } = useOmino();
  const activeOrder =
    orders.find(
      (o) => o.status !== "delivered" && o.status !== "cancelled",
    ) ?? null;

  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [showSaved, setShowSaved] = useState(params.get("saved") === "1");
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState<{
    query: string;
    attempt: number;
    products: Product[] | null;
  } | null>(null);
  const query = search.trim();
  const current = response?.query === query && response.attempt === retry ? response : null;
  const searching = Boolean(query && !current);
  const searchError = current?.products === null;
  const searchResults = useMemo(() => query ? current?.products ?? [] : null, [query, current]);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [conciergeOpen, setConciergeOpen] = useState(false);
  const [conciergeNote, setConciergeNote] = useState("");
  const [conciergePhone, setConciergePhone] = useState("");
  const [conciergeBusy, setConciergeBusy] = useState(false);
  const [conciergeError, setConciergeError] = useState("");
  const [conciergeSent, setConciergeSent] = useState("");

  async function submitConcierge() {
    if (conciergeBusy) return;
    setConciergeSent("");
    const description = conciergeNote.trim();
    const contactPhone = conciergePhone.trim() || user?.phone || "";
    if (description.length < 3) return setConciergeError("Describe your request in at least 3 characters.");
    if (contactPhone.replace(/\D/g, "").length < 6) return setConciergeError("Enter a phone number for the rider.");
    setConciergeBusy(true);
    setConciergeError("");
    try {
      const { request } = await api.createCustomRequest({ description, contactPhone, pincode });
      if (!request?.id) throw new Error("No confirmation received. Check your requests before retrying.");
      setConciergeSent(request.nearbyRidersCount > 0
        ? "Request saved and available to nearby riders."
        : "Request saved. Waiting for a rider in your area.");
      setConciergeNote("");
    } catch (cause) {
      setConciergeError(cause instanceof Error ? cause.message : "Could not send the request.");
    } finally {
      setConciergeBusy(false);
    }
  }


  const [activeParentCategory, setActiveParentCategory] =
    useState<Category | null>(null);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [categoryData, setCategoryData] = useState<{
    category: Category;
    products: Product[];
  } | null>(null);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("relevance");

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [pincodeOpen, setPincodeOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [trackedOrderId, setTrackedOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (!query) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await api.search(query);
        if (active) setResponse({ query, attempt: retry, products: res.products });
      } catch {
        if (active) setResponse({ query, attempt: retry, products: null });
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, retry]);

  async function selectCategory(categoryId: string | null) {
    setSelectedCategoryId(categoryId);
    setSortMode("relevance");
    if (!categoryId) {
      setCategoryData(null);
      setActiveParentCategory(null);
      return;
    }
    const parentMatch = home?.categories.find(
      (c) => c.id === categoryId || c.children?.some((s) => s.id === categoryId),
    );
    if (parentMatch) setActiveParentCategory(parentMatch);

    setCategoryLoading(true);
    try {
      const res = await api.categoryProducts(categoryId);
      setCategoryData(res);
    } finally {
      setCategoryLoading(false);
    }
  }

  const buyAgainProducts = useMemo(() => {
    if (!home || orders.length === 0) return [];
    const catalogById = new Map<string, Product>();
    for (const shelf of home.shelves) {
      for (const p of shelf.products) {
        catalogById.set(p.id, p);
      }
    }
    const seen = new Map<string, Product>();
    for (const order of orders) {
      for (const item of order.items) {
        const prod = catalogById.get(item.productId);
        if (prod && !seen.has(prod.id)) {
          seen.set(prod.id, prod);
        }
      }
    }
    return Array.from(seen.values()).slice(0, 10);
  }, [home, orders]);

  const filteredShelves = useMemo(() => {
    const shelves = home?.shelves ?? [];
    if (quickFilter === "all") return shelves;
    return shelves
      .map((shelf) => ({
        ...shelf,
        products: shelf.products.filter((p) =>
          quickFilter === "under_99"
            ? p.pricePaise <= 9900
            : discountPercent(p.pricePaise, p.mrpPaise) >= 15,
        ),
      }))
      .filter((shelf) => shelf.products.length > 0);
  }, [home, quickFilter]);

  const savedProducts = useMemo(() => {
    if (!home) return [];
    const seen = new Map<string, Product>();
    for (const shelf of home.shelves) {
      for (const p of shelf.products) {
        if (favorites.includes(p.id) && !seen.has(p.id)) {
          seen.set(p.id, p);
        }
      }
    }
    return Array.from(seen.values());
  }, [home, favorites]);

  const sortedProducts = useMemo(() => {
    const items = [...(searchResults ?? categoryData?.products ?? [])];
    if (sortMode === "price_asc") {
      items.sort((a, b) => a.pricePaise - b.pricePaise);
    } else if (sortMode === "price_desc") {
      items.sort((a, b) => b.pricePaise - a.pricePaise);
    } else if (sortMode === "discount") {
      items.sort(
        (a, b) =>
          discountPercent(b.pricePaise, b.mrpPaise) -
          discountPercent(a.pricePaise, a.mrpPaise),
      );
    }
    return items;
  }, [categoryData, searchResults, sortMode]);

  const sortControl = (
    <label className="flex items-center gap-2">
      <span className="text-xs text-zinc-500">Sort by</span>
      <select
        value={sortMode}
        onChange={(e) => setSortMode(e.target.value as SortMode)}
        className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-800 focus:border-[#0C831F] focus:outline-none"
      >
        <option value="relevance">Relevance</option>
        <option value="price_asc">Price (Low to High)</option>
        <option value="price_desc">Price (High to Low)</option>
        <option value="discount">Discount (High to Low)</option>
      </select>
    </label>
  );

  return (
    <div className="min-h-screen bg-[#F6F8FA] pb-28 text-[#14181F] xl:pb-8">
      <WebHeader
        search={search}
        onSearchChange={setSearch}
        onOpenPincode={() => setPincodeOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onOpenOrders={() => {
          setTrackedOrderId(null);
          setOrdersOpen(true);
        }}
        onToggleSaved={() => {
          setShowSaved((v) => !v);
          setSearch("");
          selectCategory(null);
        }}
        showSaved={showSaved}
        onResetHome={() => {
          setSearch("");
          setShowSaved(false);
          selectCategory(null);
        }}
      />

      <main className="omino-page-enter mx-auto max-w-7xl space-y-8 px-4 py-6">
        {activeOrder && (
          <button
            type="button"
            onClick={() => {
              setTrackedOrderId(activeOrder.id);
              setOrdersOpen(true);
            }}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#C6E9CE] bg-[#F1FBF3] px-4 py-3 text-left transition hover:bg-[#E7F8EB]"
          >
            <div className="flex items-center gap-3">
              <span className="relative flex h-3 w-3">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0C831F] opacity-75" />
                <span className="relative inline-flex h-3 w-3 rounded-full bg-[#0C831F]" />
              </span>
              <Bike className="h-5 w-5 text-[#0C831F]" />
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#0C831F]">
                  Live order · {activeOrder.status.replaceAll("_", " ")}
                </div>
                <div className="text-sm font-bold text-[#1F1F1F]">
                  Order #{activeOrder.id.slice(0, 8)} arriving in{" "}
                  {activeOrder.etaMinutes} mins
                </div>
              </div>
            </div>
            <span className="text-xs font-extrabold text-[#0C831F]">
              Track →
            </span>
          </button>
        )}

        {serviceability && !serviceability.serviceable && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <div>
              <span className="font-bold">{serviceability.pincode}:</span>{" "}
              {serviceability.message}
            </div>
            <button
              type="button"
              onClick={() => setPincodeOpen(true)}
              className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-bold text-white"
            >
              Switch pincode
            </button>
          </div>
        )}

        {loading ? (
          <div className="omino-stagger grid grid-cols-2 gap-4 sm:grid-cols-4 md:grid-cols-6">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="h-56 animate-pulse rounded-xl bg-zinc-100"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
            <p className="text-base font-extrabold text-red-800">{error}</p>
            <p className="mt-1 text-xs text-red-600">
              Check your connection and try again.
            </p>
            <button
              type="button"
              onClick={retryInit}
              className="mt-4 rounded-xl bg-[#0C831F] px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-[#096b19]"
            >
              Retry Connection
            </button>
          </div>
        ) : showSaved ? (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[#1F1F1F]">
                Saved Items ({savedProducts.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowSaved(false)}
                className="text-xs font-extrabold text-[#0C831F] hover:underline"
              >
                Back to store
              </button>
            </div>
            {savedProducts.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-12 text-center text-sm text-zinc-500">
                Tap the heart on any product card to save it here for quick reordering.
              </div>
            ) : (
              <div className="omino-stagger grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
                {savedProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onSelect={setSelectedProduct}
                  />
                ))}
              </div>
            )}
          </section>
        ) : searchResults !== null ? (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[#1F1F1F]">
                {searchError ? "Search unavailable" : searching
                  ? "Searching..."
                  : `Showing results for "${search.trim()}" (${searchResults.length})`}
              </h2>
              <button
                type="button"
                onClick={() => setSearch("")}
                className="text-xs font-extrabold text-[#0C831F] hover:underline"
              >
                Clear search
              </button>
            </div>
            {searching ? (
              <div role="status" className="py-8 text-center text-sm">Looking for products…</div>
            ) : searchError ? (
              <div role="alert" className="rounded-xl bg-amber-50 p-5 text-sm">
                Try a shorter search or check your connection.
                <button type="button" className="ml-3 font-bold underline" onClick={() => setRetry(n => n + 1)}>Retry</button>
              </div>
            ) : searchResults.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-12 text-center text-sm text-zinc-500">
                No products matched your search. Try &ldquo;milk&rdquo;,
                &ldquo;atta&rdquo;, or &ldquo;paneer&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
                <div className="col-span-full flex justify-end">{sortControl}</div>
                {sortedProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    onSelect={setSelectedProduct}
                  />
                ))}
              </div>
            )}
          </section>
        ) : selectedCategoryId ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => selectCategory(null)}
                  className="font-bold text-[#0C831F] hover:underline"
                >
                  Home
                </button>
                <span className="text-zinc-400">/</span>
                <span className="font-extrabold text-[#1F1F1F]">
                  {activeParentCategory?.name ?? categoryData?.category.name}
                </span>
              </div>

              {sortControl}
            </div>

            <div className="grid gap-4 md:grid-cols-[220px_1fr]">
              <aside className="rounded-xl border border-[#E8E8E8] bg-white p-2">
                {activeParentCategory && (
                  <>
                    <button
                      type="button"
                      onClick={() => selectCategory(activeParentCategory.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-bold transition ${
                        selectedCategoryId === activeParentCategory.id
                          ? "border-l-4 border-[#0C831F] bg-[#EBF8EE] text-[#0C831F]"
                          : "text-zinc-700 hover:bg-zinc-50"
                      }`}
                    >
                      <span className="text-lg">
                        <Artwork item={activeParentCategory} size={26} />
                      </span>
                      <span>All {activeParentCategory.name}</span>
                    </button>

                    <div className="mt-1 space-y-1">
                      {activeParentCategory.children?.map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => selectCategory(sub.id)}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-semibold transition ${
                            selectedCategoryId === sub.id
                              ? "border-l-4 border-[#0C831F] bg-[#EBF8EE] font-bold text-[#0C831F]"
                              : "text-zinc-700 hover:bg-zinc-50"
                          }`}
                        >
                          <span className="text-base"><Artwork item={sub} size={22} /></span>
                          <span>{sub.name}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </aside>

              <div>
                {categoryLoading ? (
                  <div className="omino-stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    {Array.from({ length: 10 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-56 animate-pulse rounded-xl bg-zinc-100"
                      />
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-base font-extrabold text-[#1F1F1F]">
                        {categoryData?.category.name} (
                        {sortedProducts.length})
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                      {sortedProducts.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          onSelect={setSelectedProduct}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>
        ) : (
          <>
            <section className="omino-fade-up overflow-hidden rounded-2xl bg-gradient-to-r from-[#0C831F] via-[#139427] to-[#23A838] p-6 text-white shadow-md transition-transform duration-300 hover:shadow-lg sm:p-8">
              <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                <div className="max-w-xl">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F8CB46] px-3 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#1C1C1C]">
                    <Zap className="h-3 w-3" /> ONE CLICK · MANY SOLUTIONS · {home?.storeName ?? "OMINO"}
                  </span>
                  <h1 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">
                    Groceries, Medicines, Hot Food &amp; More in 10 mins
                  </h1>
                  <p className="mt-1 text-sm text-white/90">
                    One call or one click for everything you need — fresh farm
                    groceries, urgent pharmacy care, hot meals &amp; daily essentials.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const med = home?.categories.find(
                          (c) => c.slug === "medicines-pharmacy",
                        );
                        if (med) selectCategory(med.id);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-[#0C831F] shadow-sm transition hover:bg-zinc-100"
                    >
                      <Pill className="h-3.5 w-3.5" /> Medicines
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const food = home?.categories.find(
                          (c) => c.slug === "hot-food-meals",
                        );
                        if (food) selectCategory(food.id);
                      }}
                      className="omino-hero-light-button inline-flex items-center gap-1.5 rounded-xl bg-white/95 px-4 py-2 text-xs font-extrabold text-[#14181F] shadow-sm transition hover:bg-white"
                    >
                      <Utensils className="h-3.5 w-3.5" /> Hot Food
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConciergeSent("");
                        setConciergeOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#F8CB46] px-4 py-2 text-xs font-black text-[#14181F] shadow-sm transition hover:brightness-95"
                    >
                      <Phone className="h-3.5 w-3.5" /> 1-Call Concierge
                    </button>
                  </div>
                </div>
                <div className="hidden grid-cols-3 gap-2 rounded-2xl bg-white/10 p-3 backdrop-blur-xs sm:grid">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
                    <ShoppingBag className="h-6 w-6" />
                  </div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
                    <Pill className="h-6 w-6" />
                  </div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
                    <Utensils className="h-6 w-6" />
                  </div>
                </div>
              </div>
            </section>

            {/* One-Click Multi-Vertical Solution Strip */}
            <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E7ECF0] bg-white p-3 shadow-xs">
              <span className="px-2 text-[11px] font-black uppercase tracking-wider text-[#0C831F]">
                One Click Solutions:
              </span>
              {[
                { label: "Groceries", slug: "fruits-veg" },
                { label: "Medicines", slug: "medicines-pharmacy" },
                { label: "Hot Food", slug: "hot-food-meals" },
                { label: "Dairy & Bakery", slug: "dairy" },
                { label: "Personal Care", slug: "personal-care" },
                { label: "Home Needs", slug: "cleaning" },
              ].map((hub) => {
                const cat = home?.categories.find((c) => c.slug === hub.slug);
                return (
                  <button
                    key={hub.slug}
                    type="button"
                    onClick={() => cat && selectCategory(cat.id)}
                    className="rounded-full border border-[#E7ECF0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-bold text-[#14181F] transition hover:border-[#0C831F] hover:bg-[#ECFDF3] hover:text-[#0C831F]"
                  >
                    {hub.label}
                  </button>
                );
              })}
              <Link
                href="/request"
                className="ml-auto inline-flex items-center gap-1 rounded-full bg-[#14181F] px-3.5 py-1.5 text-xs font-extrabold text-[#F8CB46] transition hover:opacity-90"
              >
                <Zap className="h-3.5 w-3.5" /> Custom Request
              </Link>
            </section>

            {home?.banners && home.banners.length > 0 && (
              <section className="grid gap-3 md:grid-cols-3">
                {home.banners.map((banner, idx) => {
                  const targetSlugs = [
                    "medicines-pharmacy",
                    "hot-food-meals",
                    "fruits-veg",
                  ];
                  const targetCat = home.categories.find(
                    (c) => c.slug === targetSlugs[idx],
                  );
                  return (
                    <button
                      key={banner.id}
                      type="button"
                      onClick={() => targetCat && selectCategory(targetCat.id)}
                      className="flex items-center justify-between rounded-2xl p-5 text-left text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                      style={{ backgroundColor: banner.tint }}
                    >
                      <div>
                        <h2 className="text-base font-extrabold">
                          {banner.title}
                        </h2>
                        <p className="mt-0.5 text-xs text-white/85">
                          {banner.subtitle}
                        </p>
                      </div>
                      <span className="text-4xl"><Artwork item={banner} size={64} banner /></span>
                    </button>
                  );
                })}
              </section>
            )}

            {home?.categories && (
              <section className="rounded-2xl border border-[#E7ECF0] bg-white p-4 shadow-xs">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-base font-extrabold tracking-tight text-[#14181F]">
                    Shop by category
                  </h2>
                </div>
                <div className="grid grid-cols-4 gap-3 sm:grid-cols-5">
                  {home.categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => selectCategory(cat.id)}
                      className="group flex flex-col items-center text-center"
                    >
                      <div
                        className="flex h-16 w-full items-center justify-center rounded-2xl border border-black/[0.04] text-3xl transition-transform duration-200 group-hover:scale-105 sm:h-20 sm:text-4xl"
                        style={{ backgroundColor: cat.tint }}
                      >
                        <Artwork item={cat} size={52} />
                      </div>
                      <span className="mt-2 line-clamp-2 text-[11px] font-bold text-[#14181F] sm:text-xs">
                        {cat.name}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="grid gap-2.5 sm:grid-cols-3">
              {[
                {
                  icon: Zap,
                  title: "10-Min Crate Delivery",
                  sub: "Packed fresh at your nearest OMINO store",
                },
                {
                  icon: Snowflake,
                  title: "Cold-Chain Quality",
                  sub: "Temperature-controlled dairy & produce",
                },
                {
                  icon: Gift,
                  title: "Free Delivery ₹199+",
                  sub: "Plus extra savings with OMINO50 & FIRST20",
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="flex items-center gap-3 rounded-2xl border border-[#E7ECF0] bg-white px-4 py-3"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF3] text-lg">
                    <item.icon size={19} color="#0C831F" />
                  </span>
                  <div>
                    <div className="text-xs font-extrabold text-[#14181F]">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[#525C6A]">{item.sub}</div>
                  </div>
                </div>
              ))}
            </section>

            {home?.combos && home.combos.length > 0 && quickFilter === "all" && (
              <section className="omino-fade-up space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-extrabold text-[#14181F]">
                    Curated Combo Crates
                  </h2>
                  <span className="rounded-full bg-[#ECFDF3] px-3 py-1 text-xs font-extrabold text-[#0C831F]">
                    Save 15% on bundles
                  </span>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  {home.combos.map((crate) => (
                    <div
                      key={crate.id}
                      className="flex flex-col justify-between rounded-2xl border border-[#E7ECF0] bg-white p-4 shadow-xs transition hover:border-[#0C831F]/40 hover:shadow-md"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-extrabold text-[#14181F]">
                            {crate.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-[#525C6A]">
                            {crate.subtitle}
                          </p>
                        </div>
                        <span
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-2xl"
                          style={{ backgroundColor: crate.tint }}
                        >
                          <Artwork item={crate} size={36} />
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1">
                        {crate.items.map((item) => (
                          <span
                            key={item.productId}
                            className="rounded-md bg-[#F6F8FA] px-2 py-0.5 text-[10px] font-semibold text-[#525C6A]"
                          >
                            <Artwork item={item} size={16} /> {item.name}
                          </span>
                        ))}
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3">
                        <div className="leading-tight">
                          <span className="text-sm font-extrabold text-[#14181F]">
                            {formatInr(crate.bundlePricePaise)}
                          </span>
                          <span className="ml-1.5 text-xs text-zinc-400 line-through">
                            {formatInr(crate.mrpPaise)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => addComboCrate(crate)}
                          className="rounded-xl bg-[#0C831F] px-4 py-1.5 text-xs font-extrabold text-white transition hover:bg-[#096B19] active:scale-95"
                        >
                          + Add Crate
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {buyAgainProducts.length > 0 && quickFilter === "all" && (
              <div className="space-y-2">
                {orders[0] && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        await reorder(orders[0]);
                        setCartOpen(true);
                      }}
                      className="rounded-xl border border-[#0C831F] bg-[#ECFDF3] px-3.5 py-1.5 text-xs font-extrabold text-[#0C831F] transition hover:bg-[#0C831F] hover:text-white"
                    >
                      ↻ Repeat last order
                    </button>
                  </div>
                )}
                <ShelfRow
                  shelf={{
                    id: "buy-again",
                    title: "Buy it again",
                    products: buyAgainProducts,
                  }}
                  onSeeAll={selectCategory}
                  onSelectProduct={setSelectedProduct}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: "all", label: "All Shelves" },
                  { id: "under_99", label: "Under ₹99" },
                  { id: "high_discount", label: "15%+ Off" },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setQuickFilter(chip.id)}
                  className={`rounded-full border px-4 py-1.5 text-xs font-extrabold transition ${
                    quickFilter === chip.id
                      ? "border-[#0C831F] bg-[#0C831F] text-white shadow-xs"
                      : "border-[#E7ECF0] bg-white text-[#525C6A] hover:border-[#0C831F]/40"
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {filteredShelves.map((shelf) => (
              <ShelfRow
                key={shelf.id}
                shelf={shelf}
                onSeeAll={selectCategory}
                onSelectProduct={setSelectedProduct}
              />
            ))}
          </>
        )}
      </main>



      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#1F1F1F] px-4 py-2.5 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}

      <PincodeModal open={pincodeOpen} onClose={() => setPincodeOpen(false)} />
      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onOrderPlaced={(orderId) => {
          setTrackedOrderId(orderId);
          setOrdersOpen(true);
        }}
      />
      <OrdersModal
        open={ordersOpen}
        onClose={() => setOrdersOpen(false)}
        initialOrderId={trackedOrderId}
        onReorder={() => {
          setOrdersOpen(false);
          setCartOpen(true);
        }}
      />
      <ProductModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onSelectProduct={setSelectedProduct}
      />
      <MobileBottomBar
        onOpenCart={() => setCartOpen(true)}
        savedActive={showSaved}
        onOpenSaved={() => {
          setShowSaved((v) => !v);
          setSearch("");
          selectCategory(null);
        }}
        onResetHome={() => {
          setSearch("");
          setShowSaved(false);
          selectCategory(null);
        }}
      />

      {conciergeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setConciergeOpen(false)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E7ECF0] bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF3] px-3 py-1 text-[11px] font-black uppercase text-[#0C831F]">
                <Sparkles className="h-3 w-3" /> One Call · Many Solutions
              </span>
              <button
                type="button"
                onClick={() => setConciergeOpen(false)}
                className="rounded-lg px-2 py-1 text-sm font-bold text-zinc-500 hover:bg-zinc-100"
              >
                ✕
              </button>
            </div>
            <h2 className="mt-3 text-lg font-black text-[#14181F]">
              OMINO 1-Call & Custom Concierge
            </h2>
            <p className="mt-1 text-xs text-[#525C6A]">
              Need medicines, hot meals, groceries, or urgent errands together?
              Call our 10-min desk or type your list below.
            </p>

            <a
              href="tel:+918045680100"
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0C831F] py-3 text-sm font-extrabold text-white shadow-sm hover:bg-[#096B19]"
            >
              <Phone className="h-4 w-4" /> Call OMINO Express (+91 80 4568 0100)
            </a>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitConcierge();
              }}
              className="mt-4 space-y-2.5 border-t border-zinc-100 pt-4"
            >
              <label className="block text-xs font-bold text-[#14181F]">
                Or send a 1-click custom request:
              </label>
              <textarea
                rows={3} maxLength={500} disabled={conciergeBusy}
                value={conciergeNote}
                onChange={(e) => { setConciergeNote(e.target.value); setConciergeSent(""); }}
                placeholder="e.g. Dolo 650 + 1L Nandini Milk + Veg Biryani Bowl"
                className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-xs focus:border-[#0C831F] focus:outline-none"
              />
              <input type="tel" aria-label="Rider contact phone" placeholder="Phone for rider"
                maxLength={20} disabled={conciergeBusy} value={conciergePhone || user?.phone || ""}
                onChange={e => setConciergePhone(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm" />
              {conciergeError && <p role="alert" className="text-sm text-red-700">{conciergeError}</p>}
              <button
                type="submit" disabled={conciergeBusy}
                className="w-full rounded-xl bg-[#F8CB46] py-2.5 text-xs font-black text-[#14181F] hover:brightness-95"
              >
                {conciergeBusy ? "Sending…" : "Send request"}
              </button>
              {conciergeSent && (
                <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                  {conciergeSent}
                </p>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function ShelfRow({
  shelf,
  onSeeAll,
  onSelectProduct,
}: {
  shelf: {
    id: string;
    title: string;
    categoryId?: string;
    products: Product[];
  };
  onSeeAll: (categoryId: string) => void;
  onSelectProduct: (product: Product) => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [secondsLeft, setSecondsLeft] = useState(2 * 3600 + 14 * 60 + 35);

  useEffect(() => {
    if (shelf.id !== "deals") return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 2 * 3600 + 14 * 60 + 35));
    }, 1000);
    return () => clearInterval(timer);
  }, [shelf.id]);

  const hh = String(Math.floor(secondsLeft / 3600)).padStart(2, "0");
  const mm = String(Math.floor((secondsLeft % 3600) / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  function scrollByAmount(delta: number) {
    rowRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  }

  return (
    <section className="omino-fade-up group/shelf relative space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-xl font-extrabold text-[#1F1F1F]">
            {shelf.title}
          </h2>
          {shelf.id === "deals" && (
            <span className="tabular-nums rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
              <Zap aria-hidden className="inline-block align-middle" size="1.1em" /> Ends in {hh}:{mm}:{ss}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() => scrollByAmount(-420)}
              aria-label={`Scroll ${shelf.title} left`}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200 bg-white text-sm font-bold text-zinc-700 shadow-sm transition hover:border-[#0C831F] hover:text-[#0C831F]"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount(420)}
              aria-label={`Scroll ${shelf.title} right`}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200 bg-white text-sm font-bold text-zinc-700 shadow-sm transition hover:border-[#0C831F] hover:text-[#0C831F]"
            >
              ›
            </button>
          </div>
          {shelf.categoryId && (
            <button
              type="button"
              onClick={() => onSeeAll(shelf.categoryId!)}
              className="text-sm font-bold text-[#0C831F] hover:underline"
            >
              see all
            </button>
          )}
        </div>
      </div>

      <div
        ref={rowRef}
        className="no-scrollbar flex gap-3 overflow-x-auto pb-2"
      >
        {shelf.products.map((product) => (
          <ProductCard
            key={product.id}
            product={product}
            onSelect={onSelectProduct}
            className="w-[172px] shrink-0 sm:w-[184px]"
          />
        ))}
      </div>
    </section>
  );
}
