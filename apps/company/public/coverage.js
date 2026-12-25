const form = document.querySelector("#coverage");
const input = form.querySelector("input");
const result = form.querySelector("output");
const button = form.querySelector("button");
let pending;
let attempt = 0;
input.addEventListener("input", () => {
  attempt++;
  pending?.abort();
  result.textContent = "";
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  attempt++;
  if (!form.reportValidity()) return;
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  const pin = input.value;
  const timeout = setTimeout(() => controller.abort(), 15000);
  button.disabled = true;
  result.textContent = "Checking delivery…";
  try {
    const response = await fetch("/coverage/" + pin, {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.pincode !== pin || typeof data.serviceable !== "boolean")
      throw new Error();
    if (input.value !== pin || pending !== controller) return;
    result.textContent = data.serviceable
      ? "We deliver to " +
        (data.city ? data.city + " · " : "") +
        pin +
        (data.etaMinutes ? " in about " + data.etaMinutes + " min." : ".")
      : "We don’t deliver to " + pin + " yet.";
  } catch {
    if (input.value === pin && pending === controller)
      result.textContent = "Couldn’t check delivery. Please try again.";
  } finally {
    clearTimeout(timeout);
    if (pending === controller) button.disabled = false;
  }
});

document.querySelector("#locate").addEventListener("click", (event) => {
  event.preventDefault();
  form.scrollIntoView({ block: "center" });
  const current = ++attempt;
  pending?.abort();
  button.disabled = false;
  const fallback = (message) => {
    if (attempt !== current) return;
    result.textContent = message + " Enter your PIN code to check delivery.";
    input.focus({ preventScroll: true });
  };
  if (!navigator.geolocation) return fallback("Location is unavailable.");
  result.textContent = "Finding your location…";
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      if (attempt !== current) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const params = new URLSearchParams({
          latitude: coords.latitude.toFixed(4),
          longitude: coords.longitude.toFixed(4),
          localityLanguage: "en",
        });
        const res = await fetch(
          "https://api.bigdatacloud.net/data/reverse-geocode-client?" + params,
          {
            signal: controller.signal,
            cache: "no-store",
            referrerPolicy: "no-referrer",
            credentials: "omit",
          },
        );
        if (!res.ok) throw Error();
        const place = await res.json();
        if (attempt !== current) return;
        const pin = String(place.postcode ?? "").trim();
        if (place.countryCode !== "IN" || !/^[1-9]\d{5}$/.test(pin))
          return fallback("We couldn’t identify an Indian PIN code.");
        input.value = pin;
        form.requestSubmit();
      } catch {
        fallback("We couldn’t identify your area.");
      } finally {
        clearTimeout(timeout);
      }
    },
    (error) =>
      fallback(
        error.code === 1
          ? "Location access denied."
          : "Couldn’t get a GPS fix.",
      ),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
  );
});
