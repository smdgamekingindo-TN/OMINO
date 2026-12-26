import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryViewport} from '../packages/shared/src/deliveryViewport.ts';

const rider = {lat:16.989, lng:82.247};
test('Kakinada delivery icons stay on visible tiles across screen sizes', () => {
  for (const width of [280,360,390,768,1440]) {
    const view = deliveryViewport(rider, {lat:17.024,lng:82.258}, width, 240);
    assert.ok(view.customer.left > view.rider.left);
    assert.ok(view.customer.top < view.rider.top);
    for (const {left,top} of [view.customer,view.rider]) {
      assert.ok(left >= 43 && left <= width - 43 && top >= 43 && top <= 197);
      assert.ok(view.tiles.some(t => left >= t.left && left < t.left+256 && top >= t.top && top < t.top+256));
    }
  }
});

test('missing customer GPS leaves a centered rider and no invented destination', () => {
  const view = deliveryViewport(rider, undefined, 360, 240);
  assert.deepEqual(view.rider,{left:180,top:120});
  assert.equal(view.customer,undefined);
});

test('coincident locations and date-line crossings use bounded tile coordinates', () => {
  const here = deliveryViewport(rider,rider,360,240);
  assert.deepEqual(here.customer,here.rider);
  const view = deliveryViewport({lat:0,lng:179.999},{lat:0,lng:-179.999},360,240);
  assert.ok(view.customer.left > view.rider.left);
  for (const tile of view.tiles) {
    const [z,x,y] = tile.url.slice(tile.url.indexOf('org/')+4,-4).split('/').map(Number);
    assert.ok(z > 10 && x >= 0 && y >= 0 && x < 2**z && y < 2**z);
  }
});

test('camera follows the rider, pans and projects the route at the selected zoom',()=>{
  const end={lat:17.024,lng:82.258};
  const fit=deliveryViewport(rider,end,360,280);
  const follow=deliveryViewport(rider,end,360,280,1,true,{x:20,y:-10});
  assert.deepEqual(follow.rider,{left:200,top:130});
  assert.deepEqual(follow.pixel(end),follow.customer);
  assert.ok(follow.customer.left-follow.rider.left>fit.customer.left-fit.rider.left);
});
