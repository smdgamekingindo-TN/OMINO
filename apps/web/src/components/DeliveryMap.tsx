"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { LatLng, Order } from "@omino/shared";

const TILE_SIZE = 256;

/**
 * Built-in pincode centroids used only as a map-centering fallback while
 * geocoding runs or when the user is offline. Real order coordinates from the
 * API always win; live rider GPS always wins for the rider marker.
 */
const PINCODE_FALLBACK: Record<string, LatLng> = {
  "533001": { lat: 16.9891, lng: 82.2475 },
  "533002": { lat: 16.9786, lng: 82.238 },
  "533003": { lat: 17.002, lng: 82.224 },
  "560034": { lat: 12.9352, lng: 77.6245 },
  "560038": { lat: 12.9719, lng: 77.6412 },
  "560095": { lat: 12.9484, lng: 77.6229 },
  "560102": { lat: 12.9121, lng: 77.6446 },
  "110001": { lat: 28.6304, lng: 77.2177 },
};
const DEFAULT_CENTER: LatLng = { lat: 16.9891, lng: 82.2475 };

function project(lat: number, lng: number, zoom: number) {
  const scale = TILE_SIZE * 2 ** zoom;
  const clamped = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) * scale,
  };
}

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) % 100000;
  }
  return hash;
}

/** Approximate store position near the destination when the API has no store coordinates yet. */
function approximateStore(destination: LatLng, seed: string): LatLng {
  const angle = ((hashString(seed) % 360) * Math.PI) / 180;
  const latOffset = Math.cos(angle) * 0.011;
  const lngOffset = (Math.sin(angle) * 0.012) / Math.max(0.3, Math.cos((destination.lat * Math.PI) / 180));
  return { lat: destination.lat + latOffset, lng: destination.lng + lngOffset };
}

function quadraticPoint(a: LatLng, control: LatLng, b: LatLng, t: number): LatLng {
  const u = 1 - t;
  return {
    lat: u * u * a.lat + 2 * u * t * control.lat + t * t * b.lat,
    lng: u * u * a.lng + 2 * u * t * control.lng + t * t * b.lng,
  };
}

const geocodeCache = new Map<string, LatLng | null>();

async function geocodeIndia(query: string): Promise<LatLng | null> {
  if (typeof window === "undefined" || !query.trim()) return null;
  const key = query.trim().toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key) ?? null;
  try {
    const stored = window.localStorage.getItem(`omino_geo:${key}`);
    if (stored) {
      const parsed = JSON.parse(stored) as LatLng;
      if (Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) {
        geocodeCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(query)}`,
      { signal: controller.signal, headers: { Accept: "application/json" } },
    );
    clearTimeout(timer);
    if (!res.ok) throw new Error("geocode failed");
    const rows = (await res.json()) as Array<{ lat: string; lon: string }>;
    if (!rows.length) {
      geocodeCache.set(key, null);
      return null;
    }
    const point = { lat: Number(rows[0].lat), lng: Number(rows[0].lon) };
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
    geocodeCache.set(key, point);
    try {
      window.localStorage.setItem(`omino_geo:${key}`, JSON.stringify(point));
    } catch {
      // ignore storage errors
    }
    return point;
  } catch {
    return null;
  }
}

type MapMarker = {
  x: number;
  y: number;
};

/**
 * Blinkit-style delivery map built from plain OpenStreetMap/CARTO tile images.
 * It does not use an iframe, an API key or a third-party script, so it keeps
 * working on any production host (including strict frame policies and the
 * Capacitor Android shell).
 */
export function DeliveryMap({
  order,
  className = "",
}: {
  order: Order;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 260 });
  const [geocodedDest, setGeocodedDest] = useState<LatLng | null>(null);
  const [tileFailed, setTileFailed] = useState(false);
  const [zoomOffset, setZoomOffset] = useState(0);
  const [liveTick, setLiveTick] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const tracking = order.tracking;
  const realDest = tracking?.customerCoords ?? geocodedDest;
  const addressQuery = [
    order.address.line1,
    order.address.landmark,
    order.address.city,
    order.address.pincode,
    "India",
  ]
    .filter(Boolean)
    .join(", ");
  const fallbackCenter = PINCODE_FALLBACK[order.address.pincode] ?? DEFAULT_CENTER;

  useEffect(() => {
    if (tracking?.customerCoords) return;
    let active = true;
    (async () => {
      const fromAddress = await geocodeIndia(addressQuery);
      if (!active) return;
      if (fromAddress) {
        setGeocodedDest(fromAddress);
        return;
      }
      const fromPincode = await geocodeIndia(`${order.address.pincode}, India`);
      if (active && fromPincode) setGeocodedDest(fromPincode);
    })();
    return () => {
      active = false;
    };
  }, [addressQuery, order.address.pincode, tracking?.customerCoords]);

  const destination = realDest ?? fallbackCenter;
  const store = useMemo(
    () => tracking?.storeCoords ?? approximateStore(destination, order.id || order.address.pincode),
    [destination, order.id, order.address.pincode, tracking?.storeCoords],
  );
  const realRider = tracking?.riderCoords ?? null;
  const riderIsLive = Boolean(tracking?.riderLocationLive && realRider);

  const progress = Math.min(100, Math.max(0, tracking?.progressPercent ?? 14));
  const baseT = order.status === "delivered" ? 1 : Math.min(0.92, Math.max(0.06, progress / 100));

  // When no live GPS is available, simulate a smooth ride along the route while
  // the order is out for delivery so the map still feels alive.
  useEffect(() => {
    if (riderIsLive || order.status !== "out_for_delivery") {
      setLiveTick(0);
      return;
    }
    const timer = setInterval(() => {
      setLiveTick((v) => (v >= 16 ? 0 : v + 1));
    }, 1400);
    return () => clearInterval(timer);
  }, [order.status, riderIsLive]);

  const t = riderIsLive
    ? baseT
    : order.status === "delivered"
      ? 1
      : Math.min(0.96, baseT + (order.status === "out_for_delivery" ? liveTick * 0.008 : 0));

  const control = useMemo(() => {
    const midLat = (store.lat + destination.lat) / 2;
    const midLng = (store.lng + destination.lng) / 2;
    const dLat = destination.lat - store.lat;
    const dLng = destination.lng - store.lng;
    return { lat: midLat + dLng * 0.18, lng: midLng - dLat * 0.18 };
  }, [store, destination]);

  const rider = riderIsLive && realRider ? realRider : quadraticPoint(store, control, destination, t);

  const layout = useMemo(() => {
    const points: LatLng[] = [store, destination, rider];
    let zoom = 17;
    for (; zoom >= 11; zoom -= 1) {
      const projected = points.map((p) => project(p.lat, p.lng, zoom));
      const xs = projected.map((p) => p.x);
      const ys = projected.map((p) => p.y);
      const width = Math.max(...xs) - Math.min(...xs);
      const height = Math.max(...ys) - Math.min(...ys);
      if (width <= size.w * 0.74 && height <= size.h * 0.56) break;
    }
    zoom = Math.max(11, Math.min(18, zoom + zoomOffset));
    const worldTiles = 2 ** zoom;
    const projected = points.map((p) => project(p.lat, p.lng, zoom));
    const minX = Math.min(...projected.map((p) => p.x));
    const maxX = Math.max(...projected.map((p) => p.x));
    const minY = Math.min(...projected.map((p) => p.y));
    const maxY = Math.max(...projected.map((p) => p.y));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const originX = centerX - size.w / 2;
    const originY = centerY - size.h / 2;

    const toScreen = (p: LatLng): MapMarker => {
      const px = project(p.lat, p.lng, zoom);
      return { x: px.x - originX, y: px.y - originY };
    };

    const startTileX = Math.floor(originX / TILE_SIZE);
    const endTileX = Math.floor((originX + size.w) / TILE_SIZE);
    const startTileY = Math.floor(originY / TILE_SIZE);
    const endTileY = Math.floor((originY + size.h) / TILE_SIZE);
    const tiles: Array<{ key: string; src: string; left: number; top: number }> = [];
    for (let tx = startTileX; tx <= endTileX; tx += 1) {
      for (let ty = startTileY; ty <= endTileY; ty += 1) {
        if (ty < 0 || ty >= worldTiles) continue;
        const wrappedX = ((tx % worldTiles) + worldTiles) % worldTiles;
        const sub = ["a", "b", "c", "d"][Math.abs(tx + ty) % 4];
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          src: `https://${sub}.basemaps.cartocdn.com/light_all/${zoom}/${wrappedX}/${ty}@2x.png`,
          left: tx * TILE_SIZE - originX,
          top: ty * TILE_SIZE - originY,
        });
      }
    }

    const storePt = toScreen(store);
    const destPt = toScreen(destination);
    const controlPt = toScreen(control);
    const riderPt = toScreen(rider);
    const routePath = `M ${storePt.x.toFixed(1)} ${storePt.y.toFixed(1)} Q ${controlPt.x.toFixed(1)} ${controlPt.y.toFixed(1)} ${destPt.x.toFixed(1)} ${destPt.y.toFixed(1)}`;

    // Completed part of the route ends at the rider position.
    const samples = 24;
    let donePath = `M ${storePt.x.toFixed(1)} ${storePt.y.toFixed(1)}`;
    const startScreen = storePt;
    for (let i = 1; i <= samples; i += 1) {
      const cur = quadraticPoint(store, control, destination, (i / samples) * t);
      const sp = toScreen(cur);
      donePath += ` L ${sp.x.toFixed(1)} ${sp.y.toFixed(1)}`;
    }
    if (t <= 0.001) donePath = `M ${startScreen.x} ${startScreen.y}`;

    return { zoom, tiles, storePt, destPt, riderPt, routePath, donePath };
  }, [size.w, size.h, store, destination, rider, control, t, zoomOffset]);

  const approx = !tracking?.customerCoords || !tracking?.storeCoords;

  return (
    <div
      ref={containerRef}
      className={`omino-map relative w-full overflow-hidden rounded-2xl border border-[#E7E3F5] bg-[#EEF1F5] ${className || "h-64 sm:h-72"}`}
    >
      {/* Tile layer */}
      <div
        className="absolute inset-0"
        style={{ filter: "saturate(0.85) contrast(1.02)" }}
        aria-hidden
      >
        {!tileFailed &&
          layout.tiles.map((tile) => (
            <img
              key={tile.key}
              src={tile.src}
              alt=""
              draggable={false}
              loading="eager"
              decoding="async"
              onError={() => setTileFailed(true)}
              className="omino-tile pointer-events-none absolute select-none"
              style={{
                width: TILE_SIZE,
                height: TILE_SIZE,
                left: tile.left,
                top: tile.top,
                maxWidth: "none",
              }}
            />
          ))}
        {tileFailed && (
          <div
            className="absolute inset-0 bg-[#EEF1F5]"
            style={{
              backgroundImage:
                "linear-gradient(#dfe5ec 1px, transparent 1px), linear-gradient(90deg, #dfe5ec 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />
        )}
      </div>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/25 via-transparent to-black/10" />

      {/* Route layer */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        <defs>
          <linearGradient id="ominoRouteGradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6554D9" />
            <stop offset="100%" stopColor="#FF806E" />
          </linearGradient>
        </defs>
        <path d={layout.routePath} fill="none" stroke="#ffffff" strokeWidth="7" strokeLinecap="round" opacity="0.9" />
        <path d={layout.routePath} fill="none" stroke="#cfc9f1" strokeWidth="3.5" strokeLinecap="round" strokeDasharray="2 9" className="omino-route-flow" />
        <path d={layout.donePath} fill="none" stroke="url(#ominoRouteGradient)" strokeWidth="4.5" strokeLinecap="round" />
      </svg>

      {/* Store marker */}
      <div
        className="omino-marker-drop absolute z-10 -translate-x-1/2 -translate-y-full"
        style={{ left: layout.storePt.x, top: layout.storePt.y }}
      >
        <div className="flex flex-col items-center">
          <div className="flex h-9 w-9 items-center justify-center rounded-2xl border-2 border-white bg-[#19172B] text-base shadow-[0_8px_20px_rgba(25,23,43,.35)]">
            🏪
          </div>
          <div className="mt-0.5 h-2 w-2 rotate-45 border-b-2 border-r-2 border-white bg-[#19172B]" />
        </div>
      </div>

      {/* Destination marker */}
      <div
        className="omino-marker-drop absolute z-10 -translate-x-1/2 -translate-y-full [animation-delay:120ms]"
        style={{ left: layout.destPt.x, top: layout.destPt.y }}
      >
        <div className="relative flex flex-col items-center">
          <span className="omino-pulse-ring absolute -bottom-1 left-1/2 h-8 w-8 -translate-x-1/2 rounded-full bg-[#FF806E]/40" />
          <div className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#FF806E] text-base shadow-[0_8px_20px_rgba(255,128,110,.45)]">
            🏠
          </div>
          <div className="relative mt-0.5 h-2 w-2 rotate-45 border-b-2 border-r-2 border-white bg-[#FF806E]" />
        </div>
      </div>

      {/* Rider marker */}
      <div
        className="absolute z-20 -translate-x-1/2 -translate-y-full transition-all duration-1000 ease-out"
        style={{ left: layout.riderPt.x, top: layout.riderPt.y }}
      >
        <div className="relative flex flex-col items-center">
          {order.status !== "delivered" && order.status !== "cancelled" && (
            <span className="omino-pulse-ring absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#6554D9]/35" />
          )}
          <div
            className={`relative flex h-11 w-11 items-center justify-center rounded-full border-[3px] border-white bg-[#6554D9] text-xl shadow-[0_10px_24px_rgba(101,84,217,.5)] ${
              riderIsLive ? "omino-rider-bob" : order.status === "out_for_delivery" ? "omino-float" : ""
            }`}
          >
            {order.status === "delivered" ? "📦" : "🛵"}
          </div>
          <div className="mt-0.5 h-2 w-2 rotate-45 border-b-[3px] border-r-[3px] border-white bg-[#6554D9]" />
        </div>
      </div>

      {/* Top chips */}
      <div className="pointer-events-none absolute left-3 top-3 z-30 flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider shadow-sm backdrop-blur ${
            riderIsLive
              ? "bg-[#0C831F] text-white"
              : "bg-white/90 text-[#19172B]"
          }`}
        >
          {riderIsLive ? (
            <>
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
              </span>
              Live GPS
            </>
          ) : (
            <>🗺️ {order.status === "delivered" ? "Route complete" : "Route preview"}</>
          )}
        </span>
        {approx && order.status !== "delivered" && (
          <span className="rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold text-[#706D83] shadow-sm backdrop-blur">
            Approx. location
          </span>
        )}
      </div>
      <div className="absolute right-3 top-3 z-30 flex flex-col gap-1.5">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => setZoomOffset((z) => Math.min(2, z + 1))}
          className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/95 text-base font-black text-[#19172B] shadow-md backdrop-blur transition hover:bg-white active:scale-90"
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => setZoomOffset((z) => Math.max(-2, z - 1))}
          className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/95 text-base font-black text-[#19172B] shadow-md backdrop-blur transition hover:bg-white active:scale-90"
        >
          −
        </button>
      </div>

      {/* Bottom sheet overlay */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-30 flex items-end justify-between gap-2">
        <div className="omino-glass-panel flex min-w-0 items-center gap-2 rounded-xl px-3 py-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFEDFF] text-base">
            {order.status === "delivered" ? "🎉" : "⚡"}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[11px] font-black text-[#19172B]">
              {order.status === "delivered"
                ? "Delivered to your doorstep"
                : order.status === "out_for_delivery"
                  ? "Rider is on the way"
                  : order.status === "packing"
                    ? "Your crate is being packed"
                    : "Order received at store"}
            </div>
            <div className="truncate text-[10px] font-semibold text-[#706D83]">
              {order.tracking?.storeName ?? "OMINO Store"} → {order.address.label}
            </div>
          </div>
        </div>
        <span className="rounded-lg bg-white/85 px-2 py-1 text-[9px] font-semibold text-[#706D83] backdrop-blur">
          © OpenStreetMap · CARTO
        </span>
      </div>
    </div>
  );
}
