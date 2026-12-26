"use client";
import { api } from "@/lib/api";
import { useState } from "react";
import { loadGoogleMaps } from "./GoogleDeliveryMap";
import { useOmino } from "./OminoProvider";
export function PincodeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { checkPincode } = useOmino();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function locate() {
    if (!navigator.geolocation) return setMessage("Device location is unavailable in this browser.");
    setBusy(true);
    setMessage("Finding your current location…");
    try {
      const { coords } = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject,
          {enableHighAccuracy:true, maximumAge:0, timeout:15000}));
      if (coords.accuracy > 500) return setMessage("Enable precise location and try again.");
      setMessage("Checking your area…");
      const match = await api.checkPoint({lat:coords.latitude,lng:coords.longitude});
      if (match) {
        await checkPincode(match.pincode,match);
        return setMessage(match.message);
      }
      const area = await resolveArea(coords);
      if (!area) return setMessage("Location found. Address lookup is temporarily unavailable.");
      if (area.outside) return setMessage("We currently deliver only in Kakinada, India.");
      const status = await checkPincode(area.pin);
      setMessage(status.serviceable ? "We deliver to " + status.city + "." : "We don’t deliver to this location yet.");
    } catch (error) {
      const code = (error as GeolocationPositionError).code;
      setMessage(code === 1 ? "Allow location access in site settings and try again."
        : code === 2 || code === 3 ? "Turn on device location and try again." : "Unable to check delivery. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  if (!open) return null;
  return (
    <div className="omino-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]">
      <div className="omino-modal-in w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-[#14181F]">Delivery location</h2>
          <button type="button" onClick={onClose} aria-label="Close delivery location" className="rounded-lg px-2 py-1 text-sm font-semibold text-zinc-500 hover:bg-zinc-100">✕</button>
        </div>
        <p role="status" className="my-4 text-sm text-zinc-700">{message || "Check your location with OMINO. For postal coverage we use Google Maps or BigDataCloud."}</p>
        <button type="button" disabled={busy} onClick={locate} className="w-full rounded-xl bg-[#096B39] py-4 font-bold text-white disabled:opacity-60">{busy ? "Checking…" : "Check area"}</button>
      </div>
    </div>
  );
}

type Area = {outside:true} | {outside:false; pin:string};

export async function resolveArea(coords: GeolocationCoordinates): Promise<Area | null> {
  const lat = Number(coords.latitude.toFixed(4));
  const lng = Number(coords.longitude.toFixed(4));
  if (process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const google = loadGoogleMaps().then(maps => new maps.Geocoder().geocode({location:{lat,lng}}));
      const {results} = await Promise.race([google, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("Timeout")), 8000);
      })]);
      for (const result of results) {
        const get = (type:string) => result.address_components.find((part:{types:string[]}) => part.types.includes(type))?.short_name;
        const country = get("country");
        if (country && country !== "IN") return {outside:true};
        const pin = get("postal_code");
        if (country === "IN" && /^[1-9]\d{5}$/.test(pin)) return {outside:false,pin};
      }
    } catch {
      // Some origins have Maps enabled without the Geocoding API.
    } finally { clearTimeout(timer); }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = "https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + lat + "&longitude=" + lng + "&localityLanguage=en";
    const response = await fetch(url, {signal:controller.signal, cache:"no-store", credentials:"omit", referrerPolicy:"strict-origin"});
    if (!response.ok) return null;
    const place = await response.json();
    if (place.countryCode && place.countryCode !== "IN") return {outside:true};
    const pin = String(place.postcode || "").replace(/\s/g,"");
    return place.countryCode === "IN" && /^[1-9]\d{5}$/.test(pin) ? {outside:false,pin} : null;
  } catch {
    return null;
  } finally { clearTimeout(timer); }
}
