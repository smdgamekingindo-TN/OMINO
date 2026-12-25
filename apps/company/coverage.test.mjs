import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function setup() {
  const handlers = {};
  const input = {
    value: "",
    focus() {},
    addEventListener: (k, fn) => (handlers[k] = fn),
  };
  const output = {};
  const button = {};
  const form = {
    querySelector: (k) => ({ input, output, button })[k],
    reportValidity: () => true,
    addEventListener: input.addEventListener,
    scrollIntoView() {},
    requestSubmit() {
      this.submitted = handlers.submit({ preventDefault() {} });
    },
  };
  const calls = [];
  const locator = {
    getCurrentPosition(success, failure) {
      Object.assign(handlers, { success, failure });
    },
  };
  runInNewContext(
    readFileSync(new URL("public/coverage.js", import.meta.url), "utf8"),
    {
      document: { querySelector: (k) => (k === "#coverage" ? form : input) },
      navigator: { geolocation: locator },
      AbortController,
      URLSearchParams,
      setTimeout,
      clearTimeout,
      fetch: async (url) => {
        calls.push(url);
        return {
          ok: true,
          json: async () =>
            url.startsWith("/coverage/")
              ? { pincode: url.slice(-6), serviceable: true, city: "Kakinada" }
              : { countryCode: "IN", postcode: "533001" },
        };
      },
    },
  );
  assert.equal(handlers.success, undefined);
  handlers.click({ preventDefault() {} });
  return { handlers, input, output, calls, form };
}

test("location click checks the detected PIN", async () => {
  const { handlers, input, output, calls, form } = setup();
  await handlers.success({ coords: { latitude: 16.9, longitude: 82.2 } });
  await form.submitted;
  assert.equal(input.value, "533001");
  assert.equal(calls[1], "/coverage/533001");
  assert.match(output.textContent, /Kakinada/);
});
test("permission denial keeps manual delivery checks available", async () => {
  const { handlers, input, output, calls, form } = setup();
  handlers.failure({ code: 1 });
  assert.match(output.textContent, /denied/);
  input.value = "533002";
  handlers.input();
  form.requestSubmit();
  await form.submitted;
  assert.deepEqual(calls, ["/coverage/533002"]);
});
test("late GPS results cannot replace typed PINs", async () => {
  const { handlers, input, calls } = setup();
  input.value = "533003";
  handlers.input();
  await handlers.success({ coords: { latitude: 16.9, longitude: 82.2 } });
  assert.deepEqual(calls, []);
  assert.equal(input.value, "533003");
});
