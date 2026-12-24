import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import vm from "node:vm";

test("all three web and Android links can be set independently", async () => {
  const dir = await mkdtemp(join(tmpdir(), "omino-site-"));
  try {
    for (const path of ["public", "build.mjs", "index.html", "links.json"]) {
      await cp(new URL(path, import.meta.url), join(dir, path), {recursive:true});
    }
    const env = {};
    const build = () => spawnSync(process.execPath, ["build.mjs"], {cwd:dir,env,encoding:"utf8"});
    assert.equal(build().status, 0);
    const read = () => readFile(join(dir, "dist/index.html"), "utf8");
    const original = await read();
    assert.equal(original.includes("{{"), false);
    assert.equal((original.match(/class="download"/g) || []).length, 3);
    for (const role of ["CUSTOMER","RIDER","MERCHANT"]) {
      env["OMINO_" + role + "_WEB_URL"] = "https://example.org/" + role;
      env["OMINO_" + role + "_ANDROID_URL"] = "https://example.org/" + role + ".apk";
    }
    assert.equal(build().status, 0);
    const html = await read();
    for (const value of Object.values(env)) assert.ok(html.includes('href="' + value + '"'));
    env.OMINO_RIDER_WEB_URL = "http://example.org/";
    assert.notEqual(build().status, 0);
  } finally {
    await rm(dir, {recursive:true,force:true});
  }
});

test("delivery checker handles available, unavailable and offline results", async () => {
  const input = {value:"533001",addEventListener(){}}, output = {}, button = {};
  let submit;
  const form = { reportValidity:()=>true, querySelector:k=>({input,output,button})[k],
    addEventListener:(_,fn)=>{ submit = fn; } };
  let payload;
  vm.runInNewContext(await readFile(new URL("public/coverage.js", import.meta.url),"utf8"), {
    document:{querySelector:()=>form}, AbortController, setTimeout, clearTimeout,
    fetch:async path=>{
      if (path !== "/coverage/533001" || !payload) throw new Error();
      return {ok:true,json:async()=>payload};
    }
  });
  for (const [data,expected] of [
    [{pincode:"533001",serviceable:true,city:"Kakinada",etaMinutes:30},/Kakinada.*30 min/],
    [{pincode:"533001",serviceable:false},/yet/],
    [null,/try again/]
  ]) {
    payload=data;
    await submit({preventDefault(){}});
    assert.match(output.textContent,expected);
    assert.equal(button.disabled,false);
  }
});
