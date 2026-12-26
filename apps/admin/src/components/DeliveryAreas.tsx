"use client";
import { useState } from "react";

export type Zone = {name:string; lat:number; lng:number; radiusKm:number};
const rad = Math.PI / 180;
const empty = {name:"",lat:16.989,lng:82.247,radiusKm:2};

export function DeliveryAreas({initial,save}:{initial:Zone[];save:(zones:Zone[])=>Promise<void>}) {
  const [zones,setZones] = useState(initial);
  const [index,setIndex] = useState(-1);
  const [draft,setDraft] = useState(empty);
  const [zoom,setZoom] = useState(13);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const count = 2**zoom;
  const scale = count*256;
  const x = (draft.lng+180)/360*scale;
  const y = (1-Math.asinh(Math.tan(draft.lat*rad))/Math.PI)/2*scale;
  const radius = draft.radiusKm*scale/(40030.2*Math.cos(draft.lat*rad));
  const tiles = [];
  for (let i=Math.floor((x-256)/256); i*256<x+256; i++) {
    for (let j=Math.floor((y-160)/256); j*256<y+160; j++) {
      if (j<0 || j>=count) continue;
      const key = [zoom,(i+count)%count,j].join("/");
      tiles.push(<image key={key} href={"https://tile.openstreetmap.org/"+key+".png"}
        x={Math.round(i*256-x+256)} y={Math.round(j*256-y+160)} width="256" height="256"/>);
    }
  }
  function move(lat:number,lng:number) {
    setDraft(prev=>({...prev,lat:+Math.max(-85,Math.min(85,lat)).toFixed(6),lng:+(((lng+540)%360)-180).toFixed(6)}));
  }
  async function persist(next:Zone[]) {
    setBusy(true);
    try {
      await save(next);
      setZones(next);
      setIndex(-1);
      setDraft(empty);
      setMessage(next.length ? "Delivery areas saved." : "Postal coverage restored.");
    } catch(e) { setMessage(e instanceof Error ? e.message : "Could not save areas."); }
    finally {setBusy(false);}
  }
  const control = "rounded-xl border border-zinc-300 px-3 py-2 text-sm font-bold";
  return <section className="space-y-4 rounded-2xl bg-white p-4 text-zinc-900">
    <h2 className="text-xl font-bold">Delivery areas</h2>
    <p className="text-sm">{zones.length ? "Delivery is available inside any saved circle. Postal boundaries do not apply." :
      "Serving PIN 533001. Saving the first circle switches delivery to distance checks. Existing addresses will need a delivery location."}</p>
    <fieldset disabled={busy} className="space-y-3">
      {zones.map((zone,i)=><div key={i} className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto">{zone.name} · {zone.radiusKm} km</strong>
        <button className={control} onClick={()=>{setDraft(zone);setIndex(i);setMessage("");}}>Edit</button>
        <button className={control} onClick={()=>{
          if (confirm(zones.length===1 ? "Remove the last area and restore delivery throughout PIN 533001?" : "Remove this area?"))
            void persist(zones.filter((_,n)=>n!==i));
        }}>Remove</button>
      </div>)}
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <p className="mb-2 text-sm">Tap the map to move the centre. The green circle shows the delivery radius.</p>
          <svg viewBox="0 0 512 320" className="w-full cursor-crosshair rounded-xl bg-slate-100" aria-label="Delivery area preview"
            onClick={event=>{
              const rect=event.currentTarget.getBoundingClientRect();
              const px=x+512*(event.clientX-rect.left)/rect.width-256;
              const py=y+320*(event.clientY-rect.top)/rect.height-160;
              move(Math.atan(Math.sinh(Math.PI*(1-2*py/scale)))/rad,px/scale*360-180);
            }}>
            {tiles}
            <circle cx="256" cy="160" r={radius} fill="#138854" fillOpacity=".18" stroke="#00663c" strokeWidth="2"/>
            <circle cx="256" cy="160" r="6" fill="#00663c" stroke="white" strokeWidth="2"/>
          </svg>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button aria-label="Zoom out" className={control} onClick={()=>setZoom(Math.max(6,zoom-1))}>−</button>
            <button aria-label="Zoom in" className={control} onClick={()=>setZoom(Math.min(18,zoom+1))}>+</button>
            <a className="ml-auto text-xs underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>
          </div>
        </div>
        <form className="grid content-start gap-3" onSubmit={event=>{
          event.preventDefault();
          if (!draft.name.trim()) return setMessage("Enter an area name.");
          const next=zones.slice();
          next[index<0 ? zones.length : index]={...draft,name:draft.name.trim()};
          void persist(next);
        }}>
          <label className="grid gap-1">Area name<input className={control} required maxLength={60} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
          <label className="grid gap-1">Radius in kilometres<input className={control} type="number" required min=".05" max="100" step=".01" value={draft.radiusKm || ""} onChange={e=>setDraft({...draft,radiusKm:Number(e.target.value)})}/></label>
          <div className="grid grid-cols-2 gap-2">
            {(["lat","lng"] as const).map(key=><label className="grid gap-1" key={key}>{key==="lat"?"Latitude":"Longitude"}
              <input type="number" required step="any" min={key==="lat"?-85:-180} max={key==="lat"?85:180} className={control+" min-w-0"}
                value={draft[key]} onChange={e=>{const n=Number(e.target.value);if(Math.abs(n)<=(key==="lat"?85:180))setDraft({...draft,[key]:n});}}/>
            </label>)}
          </div>
          <button type="button" className={control} onClick={()=>{
            if (!navigator.geolocation) return setMessage("Location unavailable. Select the centre on the map.");
            navigator.geolocation.getCurrentPosition(p=>move(p.coords.latitude,p.coords.longitude),
              ()=>setMessage("Allow device location or select the centre on the map."),{enableHighAccuracy:true,timeout:12000});
          }}>Use my location as centre</button>
          <button className="rounded-xl bg-emerald-800 p-3 font-bold text-white">{busy?"Saving…":index<0?"Save new area":"Save changes"}</button>
          {index>=0 && <button type="button" onClick={()=>{setIndex(-1);setDraft(empty);}}>Cancel edit</button>}
        </form>
      </div>
    </fieldset>
    <p role="status">{message}</p>
  </section>;
}
