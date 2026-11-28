// The Backup lines download (backuplines build, 0129): the Console's own store-only ZIP writer
// (apps/admin/src/lib/zip.ts), its minimal XLSX writer (lib/xlsx.ts) and the file names and
// Summary.xlsx of the download (lib/backup-lines.ts). The ZIP is read back here byte by byte.
// Run: node --test scripts/backup-lines.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      // A relative import without an extension is a .ts file.
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const Z = await import("../apps/admin/src/lib/zip.ts");
const X = await import("../apps/admin/src/lib/xlsx.ts");
const B = await import("../apps/admin/src/lib/backup-lines.ts");

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Reads a ZIP the way an unzip tool does: the end record, the central directory, each local header. */
const readZip = (bytes) => {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50, "end record");
  const count = v.getUint16(end + 10, true);
  const dirSize = v.getUint32(end + 12, true);
  const dirAt = v.getUint32(end + 16, true);
  assert.equal(dirAt + dirSize, end, "the directory ends where the end record starts");
  const out = new Map();
  let at = dirAt;
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(at, true), 0x02014b50, "directory entry");
    assert.equal(v.getUint16(at + 8, true) & 0x0800, 0x0800, "UTF-8 names");
    assert.equal(v.getUint16(at + 10, true), 0, "stored");
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    assert.equal(v.getUint32(local, true), 0x04034b50, "local header");
    assert.equal(v.getUint32(local + 14, true), crc, "same CRC in both headers");
    const localName = dec.decode(bytes.subarray(local + 30, local + 30 + v.getUint16(local + 26, true)));
    assert.equal(localName, name);
    const dataAt = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.subarray(dataAt, dataAt + size);
    assert.equal(Z.crc32(data), crc, `CRC of ${name}`);
    out.set(name, data);
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
};

test("CRC-32 and DOS dates", () => {
  assert.equal(Z.crc32(enc.encode("123456789")), 0xcbf43926, "the standard check value");
  assert.equal(Z.crc32(new Uint8Array()), 0);
  // In parts, the same as at once.
  const all = enc.encode("RationMart backup lines");
  assert.equal(Z.crc32(all.subarray(5), Z.crc32(all.subarray(0, 5))), Z.crc32(all));
  // 28 Nov 2026 20:00 UTC is 29 Nov 01:30 in India.
  const { time, date } = Z.dosDateTime(new Date("2026-11-28T20:00:10Z"));
  assert.deepEqual([date >> 9, (date >> 5) & 15, date & 31], [2026 - 1980, 11, 29]);
  assert.deepEqual([time >> 11, (time >> 5) & 63, (time & 31) * 2], [1, 30, 10]);
});

test("the ZIP writer: stored files, UTF-8 names, read back whole", () => {
  const zip = Z.createZip();
  const photo = new Uint8Array(70_000).map((_, i) => (i * 31) % 256);
  zip.add("Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Aashirvaad Atta 5 kg.jpg", photo);
  zip.add("Summary.xlsx", enc.encode("not really a book"));
  zip.add("Line-5 Other details/Batch-01 01 Dec 2026/L5-B01 Haldiram's Bhujia — 200 g.png", enc.encode("₹ and —"));
  assert.equal(zip.count(), 3);
  assert.ok(zip.has("Summary.xlsx"));
  assert.throws(() => zip.add("Summary.xlsx", new Uint8Array(1)), /ZIP_NAME/, "a name twice is refused");
  const bytes = Z.concatBytes(zip.finish());
  const files = readZip(bytes);
  assert.deepEqual([...files.keys()], [
    "Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Aashirvaad Atta 5 kg.jpg",
    "Summary.xlsx",
    "Line-5 Other details/Batch-01 01 Dec 2026/L5-B01 Haldiram's Bhujia — 200 g.png",
  ]);
  assert.deepEqual(files.get("Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Aashirvaad Atta 5 kg.jpg"), photo);
  assert.equal(dec.decode(files.get("Line-5 Other details/Batch-01 01 Dec 2026/L5-B01 Haldiram's Bhujia — 200 g.png")), "₹ and —");
  assert.throws(() => zip.finish(), /ZIP_FINISHED/);

  // Data of another kind (the browser's Blob) with its size and CRC given: only the headers are made here.
  const z2 = Z.createZip();
  const data = enc.encode("photo bytes");
  z2.addStored("a.jpg", data, data.length, Z.crc32(data));
  const parts = z2.finish();
  assert.equal(parts[1], data, "the data part is passed through as it is");
  assert.equal(dec.decode(readZip(Z.concatBytes(parts)).get("a.jpg")), "photo bytes");
  // An empty ZIP is still a valid one.
  assert.equal(readZip(Z.concatBytes(Z.createZip().finish())).size, 0);
});

test("the XLSX writer: parts, sheet names, cells", () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(X.columnName), ["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  const used = new Set();
  assert.equal(X.sheetName("Line 1 No photo", used), "Line 1 No photo");
  assert.equal(X.sheetName("Line 1 No photo", used), "Line 1 No photo (2)", "unique");
  assert.equal(X.sheetName("a/b\\c[d]:e*f?g", used), "a b c d e f g", "no characters Excel refuses");
  assert.equal(X.sheetName("x".repeat(40), used).length, 31);
  assert.equal(X.sheetName("", used), "Sheet");
  assert.equal(X.xmlText(`Tom & "Jerry" <b>\u0001`), "Tom &amp; &quot;Jerry&quot; &lt;b&gt;");

  const book = X.xlsx([
    { name: "Summary", rows: [["Line", "Products"], ["Line 1 No photo", 3], [], ["Reason", "Products"], ["a & b", 2]], bold: [3] },
    { name: "Line 4 Description missing", rows: [["Name", "Description"], ["Toor Dal <1 kg>", false], ["Rice", true]], widths: [30, 12] },
  ]);
  const parts = readZip(book);
  for (const f of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) {
    assert.ok(parts.has(f), f);
  }
  const wb = dec.decode(parts.get("xl/workbook.xml"));
  assert.match(wb, /<sheet name="Summary" sheetId="1" r:id="rId1"\/><sheet name="Line 4 Description missing" sheetId="2" r:id="rId2"\/>/);
  assert.match(dec.decode(parts.get("xl/_rels/workbook.xml.rels")), /Id="rId3" Type="[^"]+\/styles" Target="styles.xml"/);
  const s1 = dec.decode(parts.get("xl/worksheets/sheet1.xml"));
  assert.match(s1, /<c r="B2"><v>3<\/v><\/c>/, "numbers are numbers");
  assert.match(s1, /<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Line<\/t><\/is><\/c>/, "header bold");
  assert.match(s1, /<c r="A4" s="1" t="inlineStr">/, "other bold rows");
  assert.match(s1, /a &amp; b/);
  assert.match(s1, /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"\/>/);
  const s2 = dec.decode(parts.get("xl/worksheets/sheet2.xml"));
  assert.match(s2, /Toor Dal &lt;1 kg&gt;/);
  assert.match(s2, /<c r="B2" t="inlineStr"><is><t xml:space="preserve">no<\/t>/);
  assert.match(s2, /<col min="1" max="1" width="30" customWidth="1"\/>/);
  assert.throws(() => X.xlsx([]), /XLSX_EMPTY/);
});

const API = "https://console-api.example.in";
const OWN = "http://127.0.0.1:54321/storage/v1/object/public/product-images/own/images-v1/";
const product = (over) => ({
  product_id: "00000000-0000-4000-8000-000000000001", line: 4, batch: 3, batch_label: "Batch 3 · details missing · 5 Nov 2026",
  batch_at: "2026-11-04T19:00:00Z", name: "Aashirvaad Atta", size: "5 kg", brand: "Aashirvaad", category: "Atta", item_code: "GK02-0001",
  photo: `${OWN}aashirvaad-atta.jpg`, photo_verdict: "fit", photo_reason: "right product", photo_source: "photo_sort", description: false,
  kind: "packed", manufacturer: "ITC Limited", address: "Kolkata", country_of_origin: "India", customer_care: "1800 000 000", best_before: "6 months from packing",
  missing: ["description"], held_word: null, sources: ["https://example.in/atta"], on_active: false, ready: false, ...over,
});

test("names: dates in India time, the ZIP's name, names safe for Windows", () => {
  assert.equal(B.indiaDay("2026-11-04T19:00:00Z"), "05 Nov 2026", "after 18:30 UTC it is the next day in India");
  assert.equal(B.indiaDay("2026-09-01T00:00:00Z"), "01 Sep 2026", "Sep, never Sept");
  assert.equal(B.zipName("dark_store", "2026-11-28T06:00:00Z"), "RationMart-backup-10min-28-Nov-2026.zip");
  assert.equal(B.zipName("godown", "2026-11-28T06:00:00Z"), "RationMart-backup-2day-28-Nov-2026.zip");
  assert.equal(B.zipName("retailer", "2026-11-28T06:00:00Z"), "RationMart-backup-shops-28-Nov-2026.zip");
  assert.equal(B.safeName('Tea: "Gold" 1/2 kg <new>?*|\\'), "Tea Gold 1 2 kg new");
  assert.equal(B.safeName("Dots at the end..."), "Dots at the end");
  assert.equal(B.safeName("CON"), "CON_");
  assert.equal(B.safeName("nul.txt"), "nul.txt_");
  assert.equal(B.safeName("   "), "unnamed");
  assert.equal(B.safeName("a\u0007b\nc"), "a b c");
  assert.equal(Array.from(B.safeName("अ".repeat(200))).length, 150, "at most 150 characters, counted as letters");
  assert.equal(B.lineFolder(4), "Line-4 Description missing");
  assert.equal(B.batchFolder(3, "2026-11-04T19:00:00Z"), "Batch-03 05 Nov 2026");
  assert.equal(B.batchFolder(112, "2026-11-04T19:00:00Z"), "Batch-112 05 Nov 2026");
  assert.equal(B.photoExt(`${OWN}x.JPEG?v=2`), "jpg");
  assert.equal(B.photoExt(`${OWN}x.webp`), "webp");
  assert.equal(B.photoExt(`${OWN}x`, "image/png"), "png");
  assert.equal(B.photoExt(`${OWN}x`), "jpg");
  // Our own storage on this Console's API; another site is never fetched.
  assert.equal(B.ownPhotoUrl(`${OWN}a b.jpg`, API), `${API}/storage/v1/object/public/product-images/own/images-v1/a b.jpg`);
  assert.equal(B.ownPhotoUrl("https://upload.wikimedia.org/x.jpg", API), null);
  assert.equal(B.ownPhotoUrl(`${OWN}../../secret`, API), null);
  assert.equal(B.ownPhotoUrl(null, API), null);
});

test("the photo files: folders by line and batch, the item code when names clash, none for Line 1", () => {
  const list = [
    product({}),
    product({ product_id: "00000000-0000-4000-8000-000000000002", item_code: "GK02-0002" }),
    product({ product_id: "00000000-0000-4000-8000-000000000003", name: "Tata Salt", size: "1 kg", item_code: null }),
    product({ product_id: "00000000-0000-4000-8000-000000000004", line: 1, photo: null, name: "No Photo Dal" }),
    product({ product_id: "00000000-0000-4000-8000-000000000005", line: 3, batch: 12, photo: "https://elsewhere.example/x.jpg", photo_verdict: "not_fit", name: "Elsewhere Ghee" }),
    product({ product_id: "00000000-0000-4000-8000-000000000006", name: "aashirvaad atta", item_code: null, batch: 3 }),
  ];
  const plan = B.planPhotos(list, API);
  assert.deepEqual(plan.map((x) => x.base), [
    "Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Aashirvaad Atta 5 kg GK02-0001",
    "Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Aashirvaad Atta 5 kg GK02-0002",
    "Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Tata Salt 1 kg",
    "Line-3 Photo not fit/Batch-12 05 Nov 2026/L3-B12 Elsewhere Ghee 5 kg",
    "Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 aashirvaad atta 5 kg 00000000",
  ]);
  assert.equal(plan[3].url, null, "a photo elsewhere is not fetched");
  assert.equal(plan[0].url, `${API}/storage/v1/object/public/product-images/own/images-v1/aashirvaad-atta.jpg`);
  // A very long name keeps its prefix and its item code; the whole path stays short.
  const long = B.planPhotos([product({ name: "Very ".repeat(60) }), product({ product_id: "00000000-0000-4000-8000-000000000009", name: "Very ".repeat(60), item_code: "GK09-0009" })], API);
  for (const x of long) {
    const file = x.base.split("/").pop();
    assert.ok(Array.from(file).length <= 150, file);
    assert.match(file, /^L4-B03 Very /);
  }
  assert.match(long[1].base, / GK09-0009$/);
  // Scopes.
  assert.equal(list.filter((p) => B.inScope(p, { kind: "all" })).length, 6);
  assert.equal(list.filter((p) => B.inScope(p, { kind: "line", line: 4 })).length, 4);
  assert.equal(list.filter((p) => B.inScope(p, { kind: "batch", line: 3, batch: 12 })).length, 1);
});

test("what is missing in plain words, and Summary.xlsx", () => {
  assert.equal(B.missingText(product({})), "description");
  assert.equal(B.missingText(product({ photo: null, photo_verdict: null, missing: [] })), "a photo");
  assert.equal(B.missingText(product({ photo_verdict: "not_judged", missing: ["description", "customer_care"] })), "a look at its photo, description, customer care");
  assert.equal(B.missingText(product({ missing: ["banned_word"], held_word: "beer" })), 'a banned word in its name ("beer")');
  assert.equal(B.missingText(product({ line: 5, missing: [], ready: true, description: true })), "Nothing: ready to go back to active");
  assert.equal(B.verdictText(product({ photo_verdict: "not_fit", photo_reason: "blurred" })), "Not fit: blurred");
  assert.equal(B.verdictText(product({ photo: null })), "No photo");

  const products = [
    product({}),
    product({ product_id: "p2", line: 5, batch: 1, batch_at: "2026-11-01T06:00:00Z", description: true, missing: [], ready: true }),
    product({ product_id: "p3", line: 1, batch: 1, batch_at: "2026-11-01T06:00:00Z", photo: null, photo_verdict: null, missing: ["description", "address"] }),
  ];
  const batches = [{ number: 3, label: "Batch 3 · details missing · 5 Nov 2026", created_at: "2026-11-04T19:00:00Z", products: 1 }, { number: 1, label: "Batch 1 · the backup list", created_at: "2026-11-01T06:00:00Z", products: 2 }];
  const files = new Map([["00000000-0000-4000-8000-000000000001", "Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Aashirvaad Atta 5 kg.jpg"]]);
  const sheets = B.summarySheets({ section: "godown", products, batches, photoFiles: files, made: new Date("2026-11-28T06:00:00Z") });
  assert.deepEqual(sheets.map((s) => s.name), ["Summary", "Line 1 No photo", "Line 4 Description missing", "Line 5 Other details"], "a sheet per line with products");
  const rows = sheets[0].rows;
  assert.deepEqual(rows[0], ["RationMart backup lines: 2-day", "Made 28 Nov 2026", "3 products"]);
  assert.deepEqual(rows.find((r) => r[0] === "Line 4 Description missing").slice(2), [1, 0]);
  assert.deepEqual(rows.find((r) => r[0] === "Line 5 Other details").slice(2), [1, 1]);
  assert.deepEqual(rows.find((r) => r[0] === "Line 2 Photo not judged yet").slice(2), [0, 0], "every line counted, empty ones too");
  assert.deepEqual(rows.find((r) => r[0] === "Batch 01"), ["Batch 01", "Batch 1 · the backup list", "01 Nov 2026", 2, 1, 0, 0, 0, 1]);
  assert.deepEqual(rows.find((r) => r[0] === "description"), ["description", 2]);
  assert.deepEqual(rows.find((r) => r[0] === "a photo"), ["a photo", 1]);
  assert.deepEqual(rows.find((r) => r[0] === "Nothing: ready to go back to active"), ["Nothing: ready to go back to active", 1]);
  const line4 = sheets[2].rows;
  assert.deepEqual(line4[0], B.LINE_COLUMNS);
  const r = Object.fromEntries(B.LINE_COLUMNS.map((c, i) => [c, line4[1][i]]));
  assert.equal(r.Line, 4);
  assert.equal(r.Batch, 3);
  assert.equal(r["Batch made"], "05 Nov 2026");
  assert.equal(r["Item code"], "GK02-0001");
  assert.equal(r["Photo file"], "Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Aashirvaad Atta 5 kg.jpg");
  assert.equal(r["Photo verdict"], "Fit: right product");
  assert.equal(r["Verdict from"], "the photo sort (AI)");
  assert.equal(r.Description, "no");
  assert.equal(r["What's missing"], "description");
  assert.equal(r["Research source"], "https://example.in/atta");
  assert.equal(sheets[1].rows[1][B.LINE_COLUMNS.indexOf("Photo file")], "No photo");
  // The whole book is a valid ZIP with one sheet each.
  const parts = readZip(X.xlsx(sheets));
  assert.ok(parts.has("xl/worksheets/sheet4.xml"));
});
