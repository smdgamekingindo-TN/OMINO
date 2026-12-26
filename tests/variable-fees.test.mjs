import assert from "node:assert/strict";
import test from "node:test";
import {calculateBill,DEFAULT_PRICING_CONFIG} from "../packages/shared/src/pricing.ts";

const rates = {...DEFAULT_PRICING_CONFIG, perKmPaise:800,includedMeters:1000,perItemPaise:200,includedItems:2};
const quote = (items,meters,subtotal=15000,coupon=null,pass=false) =>
  calculateBill(subtotal,coupon,0,pass,rates,{items,meters});
test("included allowances, fractional kilometres, and quantities",()=>{
  const base = calculateBill(15000);
  assert.equal(quote(2,1000).grandTotalPaise,base.grandTotalPaise);
  const extra = quote(5,2500);
  assert.equal(extra.distanceChargePaise,1200);
  assert.equal(extra.itemChargePaise,600);
  assert.equal(extra.grandTotalPaise,base.grandTotalPaise+1800);
  assert.equal(quote(1,1001).distanceChargePaise,1);
  assert.equal(quote(3,undefined).needsDeliveryPoint,true);
});
test("free delivery removes distance but keeps handling, pass waives both",()=>{
  for (const bill of [quote(5,2500,19900),quote(5,2500,15000,"FREEDEL")]) {
    assert.equal(bill.deliveryFeePaise,0);
    assert.equal(bill.distanceChargePaise,0);
    assert.equal(bill.itemChargePaise,600);
  }
  assert.equal(quote(5,2500,15000,null,true).grandTotalPaise,15000);
  assert.equal(quote(5,2500,0).grandTotalPaise,0);
  assert.deepEqual(calculateBill(15000,null,0,false,DEFAULT_PRICING_CONFIG,{items:10,meters:2500}), calculateBill(15000));
});
