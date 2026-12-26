type Row = { image:string; sku:string; item:{name:string} };
const normalize = (text:string) => text.trim().normalize("NFC").toLowerCase();
const stem = (name:string) => normalize(name.replace(/\.(?:jpe?g|png|webp)$/i,""));

// Never pair by upload order. Only an explicit filename may intentionally
// reuse a photo across variants.
export function matchPhotos(rows:Row[], files:string[]) {
  const byStem = new Map<string,string[]>();
  for (const file of files) {
    const key = stem(file);
    byStem.set(key,[...(byStem.get(key) ?? []),file]);
  }
  const proposed = rows.map(row => {
    if (row.image) return {name:row.image,error:""};
    const matches = byStem.get(normalize(row.sku || row.item.name)) ?? [];
    return matches.length > 1
      ? {name:"",error:"Several photos match. Choose one."}
      : {name:matches[0] ?? "",error:""};
  });
  const counts = new Map<string,number>();
  for (const {name} of proposed) counts.set(normalize(name),(counts.get(normalize(name)) ?? 0)+1);
  const matches = proposed.map((choice,i) =>
    !rows[i].image && choice.name && counts.get(normalize(choice.name))! > 1
      ? {name:"",error:"Multiple rows match this photo. Choose a photo for each variant."} : choice);
  const used = new Set(matches.map(m=>normalize(m.name)));
  return { matches, unused:files.filter(name=>!used.has(normalize(name))) };
}

export function photoDetailsError(item:{name:string; unit:string; emoji:string; tint:string}) {
  return item.name.length>80 || item.unit.length>30 || item.emoji.length>8 || item.tint.length>16
    ? "Photo rows allow 80 characters for name, 30 for unit, 8 for emoji and 16 for tint." : "";
}
