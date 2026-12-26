import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("public/coverage.js", import.meta.url), "utf8");
async function check({error, accuracy=20, primary, secondary, service, zone, header=false}) {
  const calls = [], handlers = {}, output = {}, button = {};
  const form = {
    querySelector: key => ({output,button})[key],
    addEventListener: (key,fn) => handlers[key] = fn,
    scrollIntoView() {},
  };
  runInNewContext(source, {
    document:{querySelector:() => form}, AbortController, setTimeout, clearTimeout,
    navigator:{geolocation:{getCurrentPosition(ok,fail,options) {
      assert.equal(options.maximumAge,0);
      assert.ok(options.enableHighAccuracy);
      if (error) fail({code:error});
      else ok({coords:{latitude:16.989, longitude:82.247, accuracy}});
    }}},
    async fetch(url,options) {
      if (url === "/coverage/location") {
        assert.equal(options.method, "POST");
        assert.deepEqual(JSON.parse(options.body),{lat:16.989,lng:82.247});
        calls.push(url);
        return {ok:true,json:async()=>zone || {needsPincode:true}};
      }
      calls.push(url);
      const payload = url.startsWith("/coverage/") ? service : url.includes("photon.") ? secondary : primary;
      if (!payload) throw Error("offline");
      return {ok:true,json:async()=>payload};
    }
  });
  await handlers[header ? "click" : "submit"]({preventDefault(){}});
  assert.equal(button.disabled,false);
  return {calls,message:output.textContent};
}

const primary = {postcode:"533 001",countryCode:"IN"};
const service = {pincode:"533001",city:"Kakinada",serviceable:true,etaMinutes:10};
test("no manual PIN, current location checks delivery from either control", async () => {
  assert.doesNotMatch(readFileSync(new URL("index.html",import.meta.url),"utf8"), /<input|enter.*pin code/i);
  for (const header of [true,false]) {
    const {calls,message} = await check({primary,service,header});
    assert.match(calls[1],/latitude=16.9890&longitude=82.2470/);
    assert.equal(calls[2],"/coverage/533001");
    assert.match(message,/Kakinada.*10 min/);
  }
});
test("fallback uses nearby postcode after missing postcode or network error", async () => {
  for (const first of [undefined,{countryCode:"IN",city:"Kakinada"}]) {
    const secondary = {features:[{properties:{countrycode:"in",postcode:"533002"}}]};
    const {calls,message} = await check({primary:first,secondary,service:{pincode:"533002",serviceable:false}});
    assert.equal(calls[3],"/coverage/533002");
    assert.match(message,/yet/);
  }
});
test("permission denial, timeout and inaccurate location never make requests", async () => {
  for (const args of [{error:1},{error:3},{accuracy:1500}]) {
    const {calls,message} = await check(args);
    assert.equal(calls.length,0);
    assert.match(message,/location/i);
  }
});
test("outside India, offline and mismatched results never promise delivery", async () => {
  assert.match((await check({primary:{countryCode:"US"}})).message,/only in Kakinada/);
  assert.match((await check({})).message,/address lookup/);
  for (const data of [undefined,{...service,pincode:"533002"}])
    assert.match((await check({primary,service:data})).message,/delivery service is unavailable/);
});
test("configured radii skip third-party address lookup entirely",async () => {
  for (const serviceable of [true,false]) {
    const {calls,message} = await check({zone:{serviceable,zoneName:"Shop A",etaMinutes:12}});
    assert.deepEqual(calls,["/coverage/location"]);
    assert.match(message,serviceable ? /Shop A.*12 min/ : /outside/);
  }
});
