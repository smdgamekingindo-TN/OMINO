const form = document.querySelector("#coverage");
const result = form.querySelector("output");
const button = form.querySelector("button");

async function readJSON(url, timeout = 8000, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      ...options, signal: controller.signal, cache: "no-store", credentials: "omit",
      referrerPolicy: "strict-origin",
    });
    if (!response.ok) throw Error();
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function findArea(coords) {
  const lat = coords.latitude.toFixed(4);
  const lon = coords.longitude.toFixed(4);
  const lookups = [
    async () => readJSON("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + lat + "&longitude=" + lon + "&localityLanguage=en"),
    async () => {
      const data = await readJSON("https://photon.komoot.io/reverse?lat=" + lat + "&lon=" + lon + "&radius=0.15&limit=1");
      const place = data.features[0].properties;
      return {countryCode:place.countrycode, postcode:place.postcode, locality:place.district || place.city};
    },
  ];
  for (const lookup of lookups) {
    const place = await lookup().catch(() => null);
    const country = String(place?.countryCode || "").toUpperCase();
    if (country && country !== "IN") return {outside:true};
    const pin = String(place?.postcode || "").replace(/\s/g, "");
    if (country === "IN" && /^[1-9]\d{5}$/.test(pin))
      return {pin, name:place.locality || place.city};
  }
  return null;
}

async function checkArea(event) {
  event.preventDefault();
  form.scrollIntoView({block:"center"});
  if (button.disabled) return;
  if (!navigator.geolocation) {
    result.textContent = "Open this page in a browser with location access.";
    return;
  }
  button.disabled = true;
  result.textContent = "Finding your current location…";
  try {
    const {coords} = await new Promise((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject,
        {enableHighAccuracy:true, timeout:15000, maximumAge:0}));
    if (coords.accuracy > 500) {
      result.textContent = "Location is approximate. Enable precise location and tap Check area again.";
      return;
    }
    result.textContent = "Checking delivery at your location…";
    // Older origins only know postal coverage. A radius-aware origin also
    // refuses postal-only confirmation when zones are active.
    const match = await readJSON("/coverage/location", 15000, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({lat:coords.latitude,lng:coords.longitude}),
    }).catch(() => null);
    if (typeof match?.serviceable === "boolean") {
      result.textContent = match.serviceable
        ? "We deliver to " + match.zoneName + " in about " + match.etaMinutes + " min."
        : "You’re outside our current delivery areas.";
      return;
    }
    const area = await findArea(coords);
    if (area?.outside) {
      result.textContent = "We currently deliver only in Kakinada, India.";
      return;
    }
    if (!area) {
      result.textContent = "Location found, but the address lookup is unavailable. Check your connection and try again.";
      return;
    }
    const data = await readJSON("/coverage/" + area.pin, 30000);
    if (data.pincode !== area.pin || typeof data.serviceable !== "boolean") throw Error();
    if (data.needsLocation) throw Error();
    const name = area.name || data.city || "your area";
    result.textContent = data.serviceable
      ? "We deliver to " + name + (data.etaMinutes ? " in about " + data.etaMinutes + " min." : ".")
      : "We don’t deliver to " + name + " yet.";
  } catch (error) {
    result.textContent = error.code === 1 ? "Allow location in your browser’s site settings, then tap Check area."
      : error.code === 2 || error.code === 3 ? "Turn on device location and tap Check area again."
      : "Location found, but the delivery service is unavailable. Please try again.";
  } finally {
    button.disabled = false;
  }
}

form.addEventListener("submit", checkArea);
document.querySelector("#locate").addEventListener("click", checkArea);
