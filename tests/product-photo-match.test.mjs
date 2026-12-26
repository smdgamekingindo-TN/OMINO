import test from "node:test";
import assert from "node:assert/strict";
import {matchPhotos,photoDetailsError} from "../apps/admin/src/lib/photo-match.ts";

const row = (name,sku="",image="")=>({item:{name},sku,image});
test("matches explicit filename, SKU and name independent of selection order",()=>{
  const {matches,unused}=matchPhotos([
    row("Milk","T500","fresh.jpg"),row("Tea","T500"),row("Brown Bread"),row("Rice"),
  ],["brown bread.webp","other.jpg","t500.png","FRESH.jpg"]);
  assert.deepEqual(matches.map(m=>m.name),["fresh.jpg","t500.png","brown bread.webp",""]);
  assert.deepEqual(unused,["other.jpg"]);
});
test("ambiguous stems and variants never silently share an automatic match",()=>{
  const {matches} = matchPhotos([row("Rice"),row("Milk"),row("Milk"),row("Milk","M2")],["rice.jpg","rice.png","milk.jpeg","M2.webp"]);
  assert.ok(matches.slice(0,3).every(m=>m.error && !m.name));
  assert.equal(matches[3].name,"M2.webp");
});
test("explicit shared images and links win; missing SKU does not guess another variant",()=>{
  const {matches} = matchPhotos([row("A","","a.jpg"),row("B","","a.jpg"),row("A","MISSING"),row("C","","https://example.org/a.jpg")],["a.jpg"]);
  assert.deepEqual(matches.map(m=>m.name),["a.jpg","a.jpg","","https://example.org/a.jpg"]);
});
test("checks the stricter photo API field limits",()=>{
  const item={name:"Tea",unit:"250 g",emoji:"🍵",tint:"#FFF8E1"};
  assert.equal(photoDetailsError(item),"");
  assert.match(photoDetailsError({...item,name:"x".repeat(81)}),/80/);
});
