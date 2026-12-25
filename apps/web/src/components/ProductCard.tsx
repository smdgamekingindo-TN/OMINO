"use client";

import { Heart } from "lucide-react";
import { Artwork, imageSource } from "@/components/Artwork";
import { useState } from "react";
import { createPendingQuantityAction, discountPercent, displayQuantity, formatInr, type PendingQuantity, type Product } from "@omino/shared";
import { useOmino } from "./OminoProvider";

type Props = {
  product: Product;
  onSelect?: (product: Product) => void;
  className?: string;
  eagerImage?: boolean;
};

export function ProductCard({ product, onSelect, className = "", eagerImage = false }: Props) {
  const { getQty, setItemQty, isFavorite, toggleFavorite } = useOmino();
  const [imgFailed, setImgFailed] = useState(false);
  const [pending, setPending] = useState<PendingQuantity | null>(null);
  const [changeQuantity] = useState(() => createPendingQuantityAction(setPending));
  const busy = pending !== null;
  const qty = displayQuantity(getQty(product.id), pending, product.id);
  const fav = isFavorite(product.id);
  const discount = discountPercent(product.pricePaise, product.mrpPaise);

  return (
    <div
      className={`omino-interactive-card group relative flex min-h-[17rem] flex-col justify-between rounded-2xl border bg-white p-3 transition-all duration-200 ${className}`}
    >
      {discount > 0 && (
        <span className="absolute left-3 top-0 z-10 rounded-b-md bg-[#2563EB] px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-white shadow-sm">
          {discount}% OFF
        </span>
      )}

      <button
        type="button"
        onClick={() => toggleFavorite(product.id)}
        aria-label={fav ? `Remove ${product.name} from saved` : `Save ${product.name}`}
        className="absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-white/85 text-sm shadow-sm backdrop-blur-sm transition hover:scale-110"
      >
        <span className={fav ? "saved-heart text-rose-500" : "text-zinc-400"}>
          <Heart size={18} fill={fav ? "currentColor" : "none"} />
        </span>
      </button>

      <button
        type="button"
        onClick={() => onSelect?.(product)}
        className="text-left focus:outline-none"
      >
        <div
          className="product-art relative flex h-34 w-full items-center justify-center overflow-hidden rounded-xl border border-black/[0.04]"
          style={{
            background: `radial-gradient(circle at 50% 35%, #ffffffaa 0%, ${product.tint} 75%)`,
          }}
        >
          {product.imageUrl && !imgFailed ? (
            <img
              src={imageSource(product.imageUrl)}
              alt={product.name}
              width={272}
              height={272}
              decoding="async"
              loading={eagerImage ? "eager" : "lazy"}
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
            />
          ) : (
            <>
              <span
                role="img"
                aria-label={product.name}
                className="text-5xl drop-shadow-sm transition-transform duration-300 ease-out group-hover:scale-110"
              >
                <Artwork item={product} size={60} fallbackOnly />
              </span>
              <span className="absolute bottom-1.5 left-1.5 rounded-md bg-white/90 px-1.5 py-0.5 text-[9px] font-bold text-zinc-600 shadow-xs">
                {product.brand}
              </span>
            </>
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-1">
          <div className="inline-flex items-center gap-1 rounded-md bg-[#F4F6F9] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#363636]">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#0C831F]" />
            <span>10 MINS</span>
          </div>
        </div>

        <h3 className="mt-1.5 line-clamp-2 min-h-[2.25rem] text-[13px] font-semibold leading-[1.3] text-[#1F1F1F]">
          {product.name}
        </h3>
        <p className="mt-0.5 text-xs text-[#6B7280]">{product.unit}</p>
      </button>

      <div className="mt-3 flex min-h-10 items-center justify-between gap-2" aria-busy={busy}>
        <div className="leading-tight">
          <div className="text-[14px] font-extrabold text-[#1F1F1F]">
            {formatInr(product.pricePaise)}
          </div>
          {product.mrpPaise > product.pricePaise && (
            <div className="text-[11px] text-[#9CA3AF] line-through">
              {formatInr(product.mrpPaise)}
            </div>
          )}
        </div>

        {qty === 0 ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void changeQuantity(product.id, 1, setItemQty)}
            className="min-w-18 rounded-lg px-4 py-1.5 text-xs font-extrabold text-white transition-all duration-150 hover:brightness-110 active:scale-95"
            style={{ backgroundColor: "#00663c", border: "1px solid #00663c", color: "#FFFFFF" }}
          >
            ADD
          </button>
        ) : (
          <div
            key={qty}
            className="omino-pop flex min-w-18 items-center justify-between rounded-lg bg-[#0C831F] text-white shadow-sm"
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => void changeQuantity(product.id, qty - 1, setItemQty)}
              aria-label={`Decrease ${product.name}`}
              className="rounded-l-lg px-2.5 py-1.5 text-xs font-extrabold transition hover:bg-[#096b19] active:scale-90"
            >
              −
            </button>
            <span className="min-w-[1.25rem] text-center text-xs font-extrabold">
              {qty}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void changeQuantity(product.id, qty + 1, setItemQty)}
              aria-label={`Increase ${product.name}`}
              className="rounded-r-lg px-2.5 py-1.5 text-xs font-extrabold transition hover:bg-[#096b19] active:scale-90"
            >
              +
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
