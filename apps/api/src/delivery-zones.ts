import { z } from "zod";
import { deliveryPointSchema } from "@omino/shared";

export const zonesSchema = z.array(deliveryPointSchema.extend({
  name: z.string().trim().min(1).max(60),
  radiusKm: z.number().min(0.05).max(100),
})).max(50);

type Point = z.infer<typeof deliveryPointSchema>;
type Zones = z.infer<typeof zonesSchema>;

// Great-circle distance in km. A point on the boundary is included.
export function matchZone(zones: Zones, point: Point) {
  let nearest: (Zones[number] & {meters:number}) | undefined;
  const rad = Math.PI / 180;
  for (const zone of zones) {
    const a = Math.sin((point.lat-zone.lat)*rad/2)**2 +
      Math.cos(point.lat*rad)*Math.cos(zone.lat*rad)*Math.sin((point.lng-zone.lng)*rad/2)**2;
    const km = 12742 * Math.asin(Math.sqrt(Math.min(1,a)));
    if (km <= zone.radiusKm && (!nearest || km*1000 < nearest.meters)) nearest = {...zone,meters:km*1000};
  }
  return nearest;
}
