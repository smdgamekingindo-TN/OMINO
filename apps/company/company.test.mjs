import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("all three web and Android links can be set independently", async () => {
  const dir = await mkdtemp(join(tmpdir(), "omino-site-"));
  try {
    for (const path of ["public", "build.mjs", "index.html", "links.json", "privacy-policy.html", "terms-and-conditions.html"]) {
      await cp(new URL(path, import.meta.url), join(dir, path), {recursive:true});
    }
    const env = {};
    const build = () => spawnSync(process.execPath, ["build.mjs"], {cwd:dir,env,encoding:"utf8"});
    const assertBuild = () => { const result = build(); assert.equal(result.status, 0, result.stderr); };
    assertBuild();
    const read = () => readFile(join(dir, "dist/index.html"), "utf8");
    const original = await read();
    assert.equal(original.includes("{{"), false);
    assert.equal((original.match(/class="download"/g) || []).length, 3);
    assert.match(original, /<img class="scene"[^>]*width="600" height="432"/);
    for (const role of ["customer", "rider", "merchant"]) {
      assert.ok(original.includes(`https://github.com/smdgamekingindo-TN/OMINO/releases/latest/download/omino-${role}.apk`));
    }
    for (const role of ["CUSTOMER","RIDER","MERCHANT"]) {
      env["OMINO_" + role + "_WEB_URL"] = "https://example.org/" + role;
      env["OMINO_" + role + "_ANDROID_URL"] = "https://example.org/" + role + ".apk";
    }
    assertBuild();
    const html = await read();
    for (const value of Object.values(env)) assert.ok(html.includes('href="' + value + '"'));
    env.OMINO_RIDER_WEB_URL = "http://example.org/";
    assert.notEqual(build().status, 0);
  } finally {
    await rm(dir, {recursive:true,force:true});
  }
});

