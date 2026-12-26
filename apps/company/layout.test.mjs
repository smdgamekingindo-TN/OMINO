import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

test("company delivery control fits mobile and desktop and handles a provider outage", () => {
  const dir = mkdtempSync(join(tmpdir(), "omino-layout-"));
  try {
    const read = file => readFileSync(new URL("dist/" + file, import.meta.url), "utf8");
    const site = read("index.html")
      .replace('href="/style.css"', 'href="./style.css"')
      .replace('src="/coverage.js"', 'src="./coverage.js"')
      .replaceAll('src="/', 'src="./');
    for (const file of ["style.css","coverage.js","street.svg"]) writeFileSync(join(dir,file), read(file));
    writeFileSync(join(dir,"site.html"),site);
    const file = join(dir,"test.html");
    // Iframes avoid Chrome's minimum top-level window width.
    writeFileSync(file, `<!doctype html><body><script>
      const widths = [320,360,390,768,1440];
      for (const width of widths) {
        const frame = document.createElement("iframe");
        frame.width = width;
        frame.height = 4000;
        frame.src = "site.html";
        frame.onload = async () => {
          const win = frame.contentWindow;
          const doc = frame.contentDocument;
          const form = doc.querySelector("#coverage");
          const button = form.querySelector("button");
          const h = doc.querySelector("h1");
          if (doc.documentElement.scrollWidth > width || h.scrollWidth > h.clientWidth + 1 ||
              button.offsetHeight < 52 || button.offsetWidth < form.clientWidth - 1) return;
          Object.defineProperty(win.navigator, "geolocation", {value:{
            getCurrentPosition: ok => ok({coords:{latitude:16.989,longitude:82.247,accuracy:20}})
          }});
          win.fetch = async url => {
            if (url.includes("bigdatacloud")) throw Error();
            if (url.includes("photon.")) return {ok:true,json:async()=>({features:[{properties:{countrycode:"in",postcode:"533001"}}]})};
            if (url === "/coverage/533001") return {ok:true,json:async()=>({serviceable:true,pincode:"533001",city:"Kakinada"})};
            throw Error();
          };
          button.click();
          await new Promise(resolve => setTimeout(resolve, 50));
          if (form.querySelector("output").textContent.includes("We deliver to Kakinada")) frame.dataset.passed = width;
        };
        document.body.appendChild(frame);
      }
    </script>`);
    const html = execFileSync("google-chrome",["--headless","--disable-gpu","--allow-file-access-from-files",
      "--user-data-dir="+join(dir,"profile"),"--virtual-time-budget=3000","--dump-dom",pathToFileURL(file).href],
      {encoding:"utf8",timeout:30000});
    for (const width of [320,360,390,768,1440]) assert.ok(html.includes('data-passed="'+width+'"'), "Failed at "+width+"px");
  } finally {
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
});
