type Point = { lat: number; lng: number };

// Web Mercator coordinates in a single world tile, before applying zoom.
function project({lat, lng}: Point) {
  const radians = Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180;
  return {x: (lng + 180) / 360, y: (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2};
}

export function deliveryViewport(origin: Point, destination: Point | undefined, width: number, height: number, delta=0, follow=false, pan={x:0,y:0}) {
  const a = project(origin);
  const b = destination ? project(destination) : a;
  const dx = b.x - a.x - Math.round(b.x - a.x);
  const dy = b.y - a.y;
  let zoom = 17;
  while (zoom > 0 && (Math.abs(dx) * 256 * 2 ** zoom > width - 88 ||
                       Math.abs(dy) * 256 * 2 ** zoom > height - 88)) zoom--;
  zoom=Math.max(1,Math.min(19,(follow?16:zoom)+delta));
  const count = 2 ** zoom;
  const scale = 256 * count;
  const rider = {left: (width - (follow?0:dx*scale))/2+pan.x, top: (height-(follow?0:dy*scale))/2+pan.y};
  function pixel(p:Point){
    const d=project(p);
    return {left:rider.left+(d.x-a.x-Math.round(d.x-a.x))*scale, top:rider.top+(d.y-a.y)*scale};
  }
  const customer = destination ? pixel(destination) : undefined;
  const left = a.x * scale - rider.left;
  const top = a.y * scale - rider.top;
  const tiles = [];
  for (let x = Math.floor(left / 256); x * 256 < left + width; x++) {
    for (let y = Math.max(0, Math.floor(top / 256)); y < count && y * 256 < top + height; y++) {
      const column = ((x % count) + count) % count;
      tiles.push({key: [zoom,x,y].join('/'), url: 'https://tile.openstreetmap.org/' + [zoom,column,y].join('/') + '.png',
        left: Math.round(x * 256 - left), top: Math.round(y * 256 - top)});
    }
  }
  return {tiles, rider, customer,pixel};
}
