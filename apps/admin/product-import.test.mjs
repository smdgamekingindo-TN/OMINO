import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { ZipWriter, BlobWriter, BlobReader } from "@zip.js/zip.js";
import {readRows,photoSources} from "./src/lib/products.ts";
import {matchPhotos} from "./src/lib/photo-match.ts";

test("workbook and ZIP preserve product, category, price and photo associations", async () => {
  const book = XLSX.utils.book_new();
  const common = {name:"Honey",brand:"Example",priceRupees:39.50,category:"groceries"};
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([
    {...common,unit:"250 g",image:"jar.png"},
    {...common,unit:"500 g",sku:"H500"},
  ]),"Products");
  const file = new File([XLSX.write(book,{bookType:"xlsx",type:"buffer"})],"sample.xlsx");
  const rows = await readRows(file,[{id:"category",slug:"groceries",name:"Groceries"}],[]);
  assert.equal(rows.length,2);
  assert.ok(rows.every(r=>!r.error && r.item.pricePaise===3950 && r.item.categoryId==="category"));
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aWQAAAAASUVORK5CYII=","base64");
  const zip = new ZipWriter(new BlobWriter(),{useWebWorkers:false});
  for (const path of ["photos/h500.png","jar.PNG"]) await zip.add(path,new BlobReader(new Blob([png])));
  const sources = await photoSources([new File([await zip.close()],"pictures.zip")]);
  try {
    const {matches,unused} = matchPhotos(rows,sources.names);
    assert.deepEqual(unused,[]);
    assert.deepEqual(matches.map(m=>m.name),["jar.png","h500.png"]);
    for (const match of matches) {
      const photo = await sources.read(match.name);
      assert.equal(photo.type,"image/png");
      assert.deepEqual(Buffer.from(await photo.arrayBuffer()),png);
    }
    await assert.rejects(sources.read("unknown.jpg"),/No matching/);
  } finally {await sources.close();}
});

test("rejects duplicate photo names and non-image data", async () => {
  await assert.rejects(photoSources([new File([],"TEA.png"),new File([],"tea.png")]),/Duplicate/);
  const sources = await photoSources([new File(["not a picture"],"tea.png")]);
  try { await assert.rejects(sources.read("tea.png"),/JPEG/); }
  finally { await sources.close(); }
});
