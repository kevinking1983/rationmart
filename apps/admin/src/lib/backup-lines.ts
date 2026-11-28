// The Backup lines tab's words, file names and Summary.xlsx (backuplines build, 0129). Plain functions
// (no browser, no network) so scripts/backup-lines.test.mjs checks them; lib/backup-download.ts fetches
// the photos and puts the ZIP together.

import type { BackupLine, BackupLineProduct, BackupLinesBatch, BackupMissing, DefaultListSection } from "@ration/api";

import type { Sheet } from "./xlsx";

export const LINES: BackupLine[] = [1, 2, 3, 4, 5];

/** Each line's short name (also its folder in the download) and what it means, in one plain sentence. */
export const BACKUP_LINES: Record<BackupLine, { name: string; means: string }> = {
  1: { name: "No photo", means: "These need a photo first, with or without a description." },
  2: { name: "Photo not judged yet", means: "Nobody has judged the photo fit for the approvals (Play, Cashfree) yet, so it needs a look first." },
  3: { name: "Photo not fit", means: "The photo is not fit for the approvals (Play, Cashfree): it needs a better one." },
  4: { name: "Description missing", means: "The photo is fit; the description is missing (anything else missing is listed too)." },
  5: { name: "Other details", means: "Photo and description are fine; something else is missing or needs a check, or it is ready to go back." },
};

/** What a product lacks, in plain words, in the order the Console lists them. */
export const MISSING_WORDS: Record<BackupMissing, string> = {
  description: "description",
  manufacturer: "manufacturer or packer",
  address: "maker's address",
  customer_care: "customer care",
  country_of_origin: "country of origin",
  best_before: "best before",
  net_quantity: "net quantity",
  mrp: "MRP",
  price: "price",
  licence_check: "a licence check",
  banned_word: "a banned word in its name",
  medicine_otc: "the OTC mark (a medicine)",
  inactive: "it is off sale in the catalogue",
};

/** The photo's part of what is missing (null: the photo is fine). */
export const photoNeed = (p: Pick<BackupLineProduct, "photo" | "photo_verdict">): string | null =>
  !p.photo ? "a photo" : p.photo_verdict === "not_fit" ? "a photo fit for the approvals" : p.photo_verdict === "not_judged" ? "a look at its photo" : null;

/** Everything a product still needs, in plain words ("a photo, description, customer care"). */
export const missingWords = (p: Pick<BackupLineProduct, "photo" | "photo_verdict" | "missing" | "held_word">): string[] => {
  const out: string[] = [];
  const photo = photoNeed(p);
  if (photo) out.push(photo);
  for (const m of p.missing) out.push(m === "banned_word" && p.held_word ? `a banned word in its name ("${p.held_word}")` : MISSING_WORDS[m] ?? m);
  return out;
};

export const missingText = (p: Parameters<typeof missingWords>[0]): string => {
  const w = missingWords(p);
  return w.length ? w.join(", ") : "Nothing: ready to go back to active";
};

export const VERDICT_WORDS = { fit: "Fit", not_fit: "Not fit", not_judged: "Not judged yet" } as const;
export const VERDICT_SOURCE_WORDS = { photo_sort: "the photo sort (AI)", batch_label: "its batch (the photo sort, AI)", person: "a person" } as const;

/** The photo verdict in words for the sheet: "Not fit: blurred" or "No photo". */
export const verdictText = (p: Pick<BackupLineProduct, "photo" | "photo_verdict" | "photo_reason">): string =>
  !p.photo || !p.photo_verdict ? "No photo" : `${VERDICT_WORDS[p.photo_verdict]}${p.photo_reason ? `: ${p.photo_reason}` : ""}`;

// ---------------------------------------------------------------------------------------------
// Dates and names
// ---------------------------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** India's date as "05 Nov 2026" (worked out by hand: browsers spell September differently). */
export const indiaDay = (at: Date | string): string => {
  const d = new Date(new Date(at).getTime() + 330 * 60_000);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

export const SECTION_FILE: Record<DefaultListSection, string> = { dark_store: "10min", godown: "2day", retailer: "shops" };
export const SECTION_SWITCH: Record<DefaultListSection, string> = { dark_store: "10 min", godown: "2-day", retailer: "Shops" };

/** RationMart-backup-10min-05-Nov-2026.zip */
export const zipName = (section: DefaultListSection, at: Date | string = new Date()): string =>
  `RationMart-backup-${SECTION_FILE[section]}-${indiaDay(at).replace(/ /g, "-")}.zip`;

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * A file or folder name Windows (and every other system) accepts: none of \/:*?"<>| or control
 * characters, no dot or space at the end, not a reserved name (CON, NUL...), at most `max` characters.
 */
export const safeName = (name: string, max = 150): string => {
  let s = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const chars = Array.from(s);
  if (chars.length > max) s = chars.slice(0, max).join("").trim();
  s = s.replace(/[. ]+$/, "");
  if (!s) s = "unnamed";
  if (WINDOWS_RESERVED.test(s)) s = `${s}_`;
  return s;
};

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "Line-4 Description missing" */
export const lineFolder = (line: BackupLine): string => `Line-${line} ${BACKUP_LINES[line].name}`;
/** "Batch-03 05 Nov 2026" */
export const batchFolder = (batch: number, at: Date | string): string => `Batch-${pad2(batch)} ${indiaDay(at)}`;
/** "L4-B03" */
export const filePrefix = (line: BackupLine, batch: number): string => `L${line}-B${pad2(batch)}`;

const EXTS: Record<string, string> = { jpg: "jpg", jpeg: "jpg", png: "png", webp: "webp", gif: "gif", avif: "avif" };
const TYPE_EXTS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

/** The photo's extension from its link, else from the type the server answered, else jpg. */
export const photoExt = (url: string, contentType?: string | null): string => {
  const m = /\.([a-z0-9]{3,4})(?:$|[?#])/i.exec(url.split("?")[0] ?? "");
  const fromUrl = m ? EXTS[m[1].toLowerCase()] : undefined;
  return fromUrl ?? TYPE_EXTS[(contentType ?? "").split(";")[0].trim().toLowerCase()] ?? "jpg";
};

const STORAGE = "/storage/v1/object/public/product-images/";

/**
 * A photo in our own storage, as a link on this Console's API (the stored link may name another host:
 * the test system, the preview). null: the photo is somewhere else, and is never fetched.
 */
export const ownPhotoUrl = (photo: string | null, apiUrl: string): string | null => {
  if (!photo) return null;
  const at = photo.indexOf(STORAGE);
  if (at < 0) return null;
  const key = photo.slice(at + STORAGE.length).split(/[?#]/)[0];
  if (!key || key.split("/").some((p) => p === ".." || p === "")) return null;
  return `${apiUrl.replace(/\/$/, "")}${STORAGE}${key}`;
};

/** What goes into one download: everything, one line, or one batch of one line. */
export type BackupScope = { kind: "all" } | { kind: "line"; line: BackupLine } | { kind: "batch"; line: BackupLine; batch: number };

export const inScope = (p: Pick<BackupLineProduct, "line" | "batch">, scope: BackupScope): boolean =>
  scope.kind === "all" || (p.line === scope.line && (scope.kind === "line" || p.batch === scope.batch));

export interface PlannedPhoto {
  product_id: string;
  /** The path in the ZIP without its extension: "Line-4 Description missing/Batch-03 05 Nov 2026/L4-B03 Aashirvaad Atta 5 kg". */
  base: string;
  /** Where to fetch it (our own storage), or null (Line 1, or a photo elsewhere). */
  url: string | null;
}

/**
 * The photo files of a download, one per product with a photo (Line 1 has none). Two products whose
 * names would match in the same folder get their item code added (else a number), compared as Windows
 * does, ignoring case.
 */
export const planPhotos = (products: BackupLineProduct[], apiUrl: string): PlannedPhoto[] => {
  const rows = products
    .filter((p) => p.line !== 1 && p.photo)
    .map((p) => {
      const folder = `${safeName(lineFolder(p.line), 60)}/${safeName(batchFolder(p.batch, p.batch_at), 40)}`;
      const file = `${filePrefix(p.line, p.batch)} ${p.name} ${p.size}`;
      return { p, folder, file };
    });
  const key = (folder: string, file: string) => `${folder}/${safeName(file)}`.toLowerCase();
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(key(r.folder, r.file), (seen.get(key(r.folder, r.file)) ?? 0) + 1);
  const taken = new Set<string>();
  return rows.map(({ p, folder, file }) => {
    // The item code is kept whole: the name gives way to it when the file name runs long.
    const code = ` ${p.item_code ?? p.product_id.slice(0, 8)}`;
    let name = (seen.get(key(folder, file)) ?? 0) > 1 ? `${safeName(file, 150 - code.length)}${code}` : safeName(file);
    for (let n = 2; taken.has(`${folder}/${name}`.toLowerCase()); n++) name = `${safeName(file, 140)} (${n})`;
    taken.add(`${folder}/${name}`.toLowerCase());
    return { product_id: p.product_id, base: `${folder}/${name}`, url: ownPhotoUrl(p.photo, apiUrl) };
  });
};

// ---------------------------------------------------------------------------------------------
// Summary.xlsx
// ---------------------------------------------------------------------------------------------

export const LINE_COLUMNS = [
  "Line", "Batch", "Batch made", "Name", "Size", "Brand", "Category", "Item code", "Photo file", "Photo verdict", "Verdict from",
  "Description", "Manufacturer or packer", "Address", "Country of origin", "Customer care", "Best before", "What's missing", "Research source",
];
const LINE_WIDTHS = [6, 7, 12, 40, 10, 18, 22, 12, 60, 40, 22, 11, 28, 40, 16, 28, 20, 50, 40];

/**
 * The workbook: sheet Summary (counts per line, per batch and per reason), then one sheet per line
 * that has products in the download. photoFiles: each product's file in the ZIP, or why it has none.
 */
export const summarySheets = ({ section, products, batches, photoFiles, made = new Date() }: {
  section: DefaultListSection;
  products: BackupLineProduct[];
  batches: BackupLinesBatch[];
  photoFiles: Map<string, string>;
  made?: Date;
}): Sheet[] => {
  const rows: (string | number)[][] = [];
  const bold: number[] = [];
  const head = (r: (string | number)[]) => {
    bold.push(rows.length);
    rows.push(r);
  };
  rows.push([`RationMart backup lines: ${SECTION_SWITCH[section]}`, `Made ${indiaDay(made)}`, `${products.length} product${products.length === 1 ? "" : "s"}`]);
  rows.push([]);
  head(["Line", "What it is", "Products", "Ready to go back"]);
  for (const l of LINES) {
    const of = products.filter((p) => p.line === l);
    rows.push([`Line ${l} ${BACKUP_LINES[l].name}`, BACKUP_LINES[l].means, of.length, of.filter((p) => p.ready).length]);
  }
  rows.push([]);
  head(["Batch", "Label", "Made", "Products", ...LINES.map((l) => `Line ${l}`)]);
  const byBatch = new Map(batches.map((b) => [b.number, b]));
  const batchNumbers = [...new Set(products.map((p) => p.batch))].sort((a, b) => a - b);
  for (const n of batchNumbers) {
    const of = products.filter((p) => p.batch === n);
    const b = byBatch.get(n);
    rows.push([`Batch ${pad2(n)}`, b?.label ?? of[0]?.batch_label ?? "", indiaDay(b?.created_at ?? of[0].batch_at), of.length, ...LINES.map((l) => of.filter((p) => p.line === l).length)]);
  }
  rows.push([]);
  head(["Reason", "Products"]);
  const reasons = new Map<string, number>();
  for (const p of products) for (const w of missingWords({ ...p, held_word: null })) reasons.set(w, (reasons.get(w) ?? 0) + 1);
  const ready = products.filter((p) => p.ready).length;
  for (const [w, n] of [...reasons].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) rows.push([w, n]);
  if (ready) rows.push(["Nothing: ready to go back to active", ready]);

  const sheets: Sheet[] = [{ name: "Summary", rows, bold, widths: [40, 90, 12, 16, 10, 10, 10, 10, 10] }];
  for (const l of LINES) {
    const of = products.filter((p) => p.line === l);
    if (!of.length) continue;
    sheets.push({
      name: `Line ${l} ${BACKUP_LINES[l].name}`,
      widths: LINE_WIDTHS,
      rows: [
        LINE_COLUMNS,
        ...of.map((p) => [
          l, p.batch, indiaDay(p.batch_at), p.name, p.size, p.brand ?? "", p.category ?? "", p.item_code ?? "",
          photoFiles.get(p.product_id) ?? (p.photo ? "" : "No photo"),
          verdictText(p), p.photo && p.photo_source && p.photo_verdict !== "not_judged" ? VERDICT_SOURCE_WORDS[p.photo_source] : "",
          p.description ? "yes" : "no",
          p.manufacturer ?? "", p.address ?? "", p.country_of_origin ?? "", p.customer_care ?? "", p.best_before ?? "",
          missingText(p), p.sources.join(" · "),
        ]),
      ],
    });
  }
  return sheets;
};
