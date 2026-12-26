import * as Location from "expo-location";

function joinParts(...parts: (string | undefined | null)[]) {
  const clean = parts.map(p => p?.trim()).filter((p): p is string => Boolean(p));
  return clean.filter((part, i) => clean.findIndex(p => p.toLowerCase() === part.toLowerCase()) === i).join(", ");
}

export function describePlace(place: Location.LocationGeocodedAddress) {
  const city = place.city?.trim() || place.subregion?.trim() || place.district?.trim() || "";
  const street = [place.streetNumber, place.street].filter(Boolean).join(" ");
  const area = joinParts(place.district, place.subregion).split(", ").filter(p => p !== city).join(", ");
  const pin = place.postalCode?.replace(/\D/g, "") || place.formattedAddress?.match(/\b[1-9]\d{5}\b/)?.[0] || "";
  const line1 = joinParts(place.name === place.street && street ? "" : place.name, street) || area || place.formattedAddress?.split(",")[0]?.trim() || city;
  const line2 = joinParts(area === line1 ? "" : area, place.region);
  const details = joinParts(line1, area, city, place.region, pin, place.country);
  return { line1, line2, city, pin: /^[1-9]\d{5}$/.test(pin) ? pin : "", details: place.formattedAddress?.trim() || details };
}

export async function currentPoint() {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== "granted") throw new Error("Allow location access or enter your address manually.");
  if (!(await Location.hasServicesEnabledAsync())) throw new Error("Turn on device location or enter your address manually.");
  const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  if (coords.accuracy != null && coords.accuracy > 500) throw new Error("Enable precise location and try again.");
  return {lat:coords.latitude,lng:coords.longitude};
}

export async function detectAddress(point?: Awaited<ReturnType<typeof currentPoint>>) {
  const deliveryPoint = point ?? await currentPoint();
  const places = await Location.reverseGeocodeAsync({ latitude:deliveryPoint.lat, longitude:deliveryPoint.lng });
  const candidates = places.filter(place => !place.isoCountryCode || place.isoCountryCode.toUpperCase() === "IN").map(describePlace).filter(p => p.details);
  const best = candidates.find(p => p.pin && p.city) ?? candidates.find(p => p.pin) ?? candidates[0];
  if (!best) throw new Error("No address was found here. Enter it manually.");
  return {...best,deliveryPoint};
}
