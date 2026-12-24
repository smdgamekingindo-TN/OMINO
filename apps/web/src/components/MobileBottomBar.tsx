"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Heart, Home, LayoutGrid, Package, ShoppingCart, Phone } from "lucide-react";
import { formatInr } from "@omino/shared";
import { useOmino } from "./OminoProvider";

export function MobileBottomBar({
  onOpenCart,
  onOpenSaved,
  onResetHome,
  savedActive = false,
}: {
  onOpenCart: () => void;
  onOpenSaved?: () => void;
  onResetHome?: () => void;
  savedActive?: boolean;
}) {
  const pathname = usePathname();
  const { cart, favorites } = useOmino();
  const itemCount = cart?.itemCount ?? 0;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 xl:hidden">
      {itemCount > 0 && (
        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={onOpenCart}
            className="omino-pop flex w-full items-center justify-between rounded-2xl bg-[#0C831F] px-4 py-3 text-white shadow-xl active:scale-[0.99]"
          >
            <div className="flex items-center gap-2.5 text-left">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15">
                <ShoppingCart className="h-4 w-4" />
              </span>
              <div className="leading-tight">
                <div className="text-[11px] font-bold text-emerald-100">
                  {itemCount} ITEM{itemCount === 1 ? "" : "S"}
                </div>
                <div className="text-sm font-extrabold">
                  {formatInr(cart?.bill.grandTotalPaise ?? 0)}
                </div>
              </div>
            </div>
            <span className="text-xs font-extrabold tracking-wide">
              View Cart →
            </span>
          </button>
        </div>
      )}

      <nav className="grid grid-cols-5 border-t border-zinc-200 bg-white/95 pb-safe backdrop-blur-md">
        {onResetHome ? (
          <button
            type="button"
            onClick={() => {
              onResetHome();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            className={`flex flex-col items-center justify-center py-2 text-[11px] font-bold ${
              pathname === "/" && !savedActive
                ? "text-[#0C831F]"
                : "text-zinc-500"
            }`}
          >
            <Home className="h-4 w-4" />
            <span className="mt-1">Home</span>
          </button>
        ) : (
          <Link
            href="/"
            className={`flex flex-col items-center justify-center py-2 text-[11px] font-bold ${
              pathname === "/" && !savedActive
                ? "text-[#0C831F]"
                : "text-zinc-500"
            }`}
          >
            <Home className="h-4 w-4" />
            <span className="mt-1">Home</span>
          </Link>
        )}

        <Link
          href="/categories"
          className={`flex flex-col items-center justify-center py-2 text-[11px] font-bold ${
            pathname.startsWith("/categories")
              ? "text-[#0C831F]"
              : "text-zinc-500"
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
          <span className="mt-1">Categories</span>
        </Link>

        <a href="tel:+917396019603" aria-label="Call for a custom request" className="flex flex-col items-center justify-center py-2 text-[11px] font-bold text-emerald-700">
          <Phone className="h-4 w-4" />
          <span className="mt-1">Call OMINO</span>
        </a>

        {onOpenSaved ? (
          <button
            type="button"
            onClick={onOpenSaved}
            className={`flex flex-col items-center justify-center py-2 text-[11px] font-bold ${
              savedActive ? "text-rose-600" : "text-zinc-500"
            }`}
          >
            <Heart className={`h-4 w-4 ${favorites.length > 0 ? "fill-rose-500 text-rose-500" : ""}`} />
            <span className="mt-1">Saved ({favorites.length})</span>
          </button>
        ) : (
          <Link
            href="/?saved=1"
            className="flex flex-col items-center justify-center py-2 text-[11px] font-bold text-zinc-500"
          >
            <Heart className={`h-4 w-4 ${favorites.length > 0 ? "fill-rose-500 text-rose-500" : ""}`} />
            <span className="mt-1">Saved ({favorites.length})</span>
          </Link>
        )}

        <Link
          href="/orders"
          className={`flex flex-col items-center justify-center py-2 text-[11px] font-bold ${
            pathname.startsWith("/orders")
              ? "text-[#0C831F]"
              : "text-zinc-500"
          }`}
        >
          <Package className="h-4 w-4" />
          <span className="mt-1">Orders</span>
        </Link>
      </nav>
    </div>
  );
}
