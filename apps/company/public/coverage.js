const form = document.querySelector("#coverage");
const input = form.querySelector("input");
const result = form.querySelector("output");
const button = form.querySelector("button");
let pending;
input.addEventListener("input", () => {
  pending?.abort();
  result.textContent = "";
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  const pin = input.value;
  const timeout = setTimeout(() => controller.abort(), 15000);
  button.disabled = true;
  result.textContent = "Checking delivery…";
  try {
    const response = await fetch("/coverage/" + pin, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.pincode !== pin || typeof data.serviceable !== "boolean") throw new Error();
    if (input.value !== pin || pending !== controller) return;
    result.textContent = data.serviceable
      ? "We deliver to " + (data.city ? data.city + " · " : "") + pin + (data.etaMinutes ? " in about " + data.etaMinutes + " min." : ".")
      : "We don’t deliver to " + pin + " yet.";
  } catch {
    if (input.value === pin && pending === controller) result.textContent = "Couldn’t check delivery. Please try again.";
  } finally {
    clearTimeout(timeout);
    if (pending === controller) button.disabled = false;
  }
});
