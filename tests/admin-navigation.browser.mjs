// Run against the local admin dev server only. No real credentials or API calls.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:3001";
const admin = {name:"Test", email:"admin@example.invalid", role:"admin"};
const pricing = {deliveryFeePaise:1500,handlingFeePaise:300,smallCartFeePaise:500,
  freeDeliveryThresholdPaise:20000,smallCartThresholdPaise:10000};
const fixtures = {
  "/api/admin/auth/me":{admin},
  "/api/admin/overview":{
    stats:{revenuePaise:0,totalOrders:0,activeOrders:0,totalProducts:0},
    orders:[],categories:[],products:[],merchants:[],banners:[],
    serviceAreas:[{pincode:"533001",zones:[]}],
  },
  "/api/admin/pricing":{active:{id:null,version:0,pricing},events:[],history:[]},
};
const browser = await chromium.launch({channel:"chrome",headless:true});
try {
  const page = await browser.newPage({viewport:{width:360,height:800}});
  page.on("pageerror",error=>console.error(error.message));
  await page.addInitScript(()=>sessionStorage.setItem("omino_admin_token","local-fixture"));
  await page.route("**/*",route=>{
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) return route.fulfill({json:fixtures[url.pathname] ?? {}});
    return route.continue();
  });
  await page.goto(origin+"/#charges",{timeout:90000});
  const charges = page.getByRole("button",{name:/^Charges/});
  const areas = page.getByRole("button",{name:/^Delivery areas/});
  await page.getByRole("button",{name:"Save draft"}).waitFor();
  assert.equal(await charges.getAttribute("aria-pressed"),"true");
  await areas.click();
  await page.getByRole("button",{name:"Save new area"}).waitFor();
  assert.equal(new URL(page.url()).hash,"#areas");
  await page.reload();
  await page.getByRole("button",{name:"Save new area"}).waitFor();
  await page.getByRole("button",{name:/Navigation$/}).click();
  await page.getByRole("button",{name:"Broadcasts"}).click();
  assert.equal(new URL(page.url()).hash,"");
  await charges.click();
  await page.getByRole("button",{name:"Save draft"}).waitFor();
  for (const width of [320,360,390,1280]) {
    await page.setViewportSize({width,height:800});
    for (const button of [areas,charges]) {
      const box = await button.boundingBox();
      assert.ok(box && box.x>=0 && box.x+box.width<=width && box.height>=44);
    }
  }
} finally { await browser.close(); }
