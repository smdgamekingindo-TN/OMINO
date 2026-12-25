"use client";

import { useEffect, useRef, useState } from "react";

type Point = { lat: number; lng: number };

declare global {
  interface Window { google?: any; }
}


// Compact, self-contained map icons: rider scooter, customer person, and store.
// SVG data URLs avoid external image hosting and keep map markers consistent.
function mapIcon(maps: any, kind: "rider" | "customer" | "store") {
  const color = kind === "rider" ? "#176B38" : kind === "customer" ? "#243D68" : "#6554D9";
  const glyph = kind === "rider"
    ? '<circle cx="10" cy="29" r="4" fill="none" stroke="white" stroke-width="2.5"/><circle cx="31" cy="29" r="4" fill="none" stroke="white" stroke-width="2.5"/><path d="M10 29h11l5-10h6l4 10M18 29l-5-11h9M26 19l-3-5h-5" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>'
    : kind === "customer"
      ? '<circle cx="21" cy="14" r="5" fill="white"/><path d="M11 32v-4c0-6 4-9 10-9s10 3 10 9v4" fill="white"/>'
      : '<path d="M10 18h22v17H10zM8 18l4-9h18l4 9z" fill="none" stroke="white" stroke-width="2.5"/><path d="M18 35V24h7v11" stroke="white" stroke-width="2" fill="none"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" fill="${color}" stroke="white" stroke-width="3"/><g transform="translate(1 1)">${glyph}</g></svg>`;
  return { url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg), scaledSize: new maps.Size(44, 44), anchor: new maps.Point(22, 22) };
}

let mapsLoader: Promise<any> | null = null;

async function loadGoogleMaps() {
  if (window.google?.maps) return window.google.maps;
  if (!mapsLoader) {
    mapsLoader = (async () => {
      const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
      if (!apiKey) throw new Error("Google Maps is not configured.");
      await new Promise<void>((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>('script[data-omino-google-maps]');
        if (existing) {
          if (window.google?.maps) return resolve();
          existing.addEventListener("load", () => resolve(), { once: true });
          existing.addEventListener("error", () => reject(new Error("Google Maps failed to load.")), { once: true });
          return;
        }
        const script = document.createElement("script");
        script.dataset.ominoGoogleMaps = "true";
        script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
        script.async = true;
        script.defer = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Google Maps failed to load."));
        document.head.appendChild(script);
      });
      return window.google!.maps;
    })().catch((error) => { mapsLoader = null; throw error; });
  }
  return mapsLoader;
}

export function GoogleDeliveryMap({ origin, destination, destinationAddress, live }: {
  origin: Point | null | undefined;
  destination: Point | null | undefined;
  destinationAddress: string;
  live: boolean;
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [routeInfo, setRouteInfo] = useState<string | null>(null);
  const canLocateDestination = Boolean(destination || destinationAddress.trim());

  useEffect(() => {
    if (!mapElement.current || (!origin && !destination && !destinationAddress.trim())) return;
    let cancelled = false;
    setRouteInfo(null);
    setError(null);
    let map: any;
    let originMarker: any;
    let destinationMarker: any;
    let directionsRenderer: any;

    void loadGoogleMaps().then((maps) => {
      if (cancelled || !mapElement.current) return;
      map = new maps.Map(mapElement.current, {
        center: origin ?? destination ?? { lat: 20.5937, lng: 78.9629 },
        zoom: origin || destination ? 14 : 5,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
        clickableIcons: false,
        gestureHandling: "cooperative",
        styles: [
          { featureType: "poi", elementType: "all", stylers: [{ visibility: "off" }] },
          { featureType: "transit", elementType: "all", stylers: [{ visibility: "off" }] },
          { featureType: "administrative", elementType: "labels", stylers: [{ visibility: "off" }] },
          { featureType: "road", elementType: "labels.icon", stylers: [{ visibility: "off" }] },
          { featureType: "landscape", elementType: "labels", stylers: [{ visibility: "off" }] },
        ],
      });

      const showDestination = (point: any) => {
        if (cancelled) return;
        destinationMarker = new maps.Marker({
          map, position: point, title: "Customer delivery address",
          icon: mapIcon(maps, "customer"), zIndex: 3,
        });
        if (origin) {
          originMarker = new maps.Marker({
            map, position: origin, title: live ? "Delivery rider" : "OMINO store",
            icon: mapIcon(maps, live ? "rider" : "store"), zIndex: 2,
          });
          directionsRenderer = new maps.DirectionsRenderer({
            map, suppressMarkers: true, preserveViewport: false,
            polylineOptions: { strokeColor: "#6554D9", strokeOpacity: 0.9, strokeWeight: 5 },
          });
          new maps.DirectionsService().route({
            origin, destination: point, travelMode: maps.TravelMode.DRIVING,
          }, (result: any, status: string) => {
            if (cancelled) return;
            if (status === "OK" && result) {
              directionsRenderer.setDirections(result);
              const leg = result.routes?.[0]?.legs?.[0];
              if (leg?.duration?.text && leg?.distance?.text) setRouteInfo(`${leg.duration.text} · ${leg.distance.text} by road`);
              setError(null);
            }
            else {
              const bounds = new maps.LatLngBounds();
              bounds.extend(origin); bounds.extend(point); map.fitBounds(bounds);
              setError("Route directions are unavailable. Showing both locations instead.");
            }
          });
        } else {
          map.setCenter(point);
          map.setZoom(15);
        }
      };

      if (destination) {
        showDestination(destination);
        setError(null);
        return;
      }

      if (!destinationAddress.trim()) {
        if (origin) {
          originMarker = new maps.Marker({
            map, position: origin, title: live ? "Delivery rider" : "OMINO store",
            icon: mapIcon(maps, live ? "rider" : "store"), zIndex: 2,
          });
          map.setCenter(origin);
          map.setZoom(15);
        }
        setError(null);
        return;
      }

      const geocoder = new maps.Geocoder();
      geocoder.geocode({ address: destinationAddress }, (results: any[], status: string) => {
        if (cancelled) return;
        if (status === "OK" && results?.[0]?.geometry?.location) {
          showDestination(results[0].geometry.location);
          setError(null);
        } else {
          setError("Couldn't locate this delivery address. Check the saved address and Google Maps Geocoding API settings.");
        }
      });
    }).catch((err) => {
      if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load map.");
    });

    return () => {
      cancelled = true;
      if (originMarker) originMarker.setMap(null);
      if (destinationMarker) destinationMarker.setMap(null);
      if (directionsRenderer) directionsRenderer.setMap(null);
    };
  }, [origin?.lat, origin?.lng, destination?.lat, destination?.lng, destinationAddress, live]);

  if (!origin && !destination && !canLocateDestination) {
    return <div className="flex h-60 items-center justify-center bg-[#EEF2F3] px-5 text-center text-xs text-[#64706B]">Rider and delivery location are not available yet.</div>;
  }

  return (
    <div className="relative">
      <div ref={mapElement} className="h-60 w-full bg-[#EEF2F3]" aria-label="Delivery route map" />
      {routeInfo && !error && <div className="absolute inset-x-2 top-2 rounded-lg bg-white/95 px-3 py-2 text-center text-[11px] font-semibold text-[#176B38] shadow" role="status">Estimated route: {routeInfo}</div>}
      {error && <div className="absolute inset-x-2 bottom-2 rounded-lg bg-white/95 px-3 py-2 text-center text-[11px] font-semibold text-amber-800 shadow">{error}</div>}
    </div>
  );
}
