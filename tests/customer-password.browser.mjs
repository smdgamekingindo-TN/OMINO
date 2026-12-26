import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const browser=await chromium.launch({channel:"chrome",headless:true});
try {
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const origin="http://127.0.0.1:3000";
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin) return route.abort();
    if(!url.pathname.startsWith("/api/")) return route.continue();
    const data = {"/api/home":{shelves:[],categories:[],banners:[],combos:[],filters:[]},
      "/api/cart":{cart:{id:"fixture",items:[],itemCount:0,bill:{itemTotalPaise:0}}},
      "/api/serviceability":{serviceable:true,pincode:"533001",city:"Kakinada"}};
    return route.fulfill({json:data[url.pathname] ?? {}});
  });
  await page.goto(origin+"/orders",{timeout:90000});
  for (const mode of ["login","register"]) {
    const field=page.locator('input[autocomplete="'+(mode==="login"?"current-password":"new-password")+'"]').first();
    await field.waitFor();
    assert.equal(await field.getAttribute("type"),"password");
    await field.fill("fixture-value");
    await page.getByRole("button",{name:"Show password",exact:true}).first().click();
    assert.equal(await field.getAttribute("type"),"text");
    assert.equal(await field.inputValue(),"fixture-value");
    await page.getByRole("button",{name:"Hide password",exact:true}).first().click();
    assert.equal(await field.getAttribute("type"),"password");
    if(mode==="login") await page.getByRole("button",{name:"Create an account",exact:true}).first().click();
  }
} finally {await browser.close();}
