"use client";

// The Backup lines download (backuplines build): a ZIP made in the browser with Summary.xlsx and each
// product's photo from our own storage, in "Line-N <what>/Batch-NN <date>/" folders. Photos are fetched
// a few at a time and kept as the browser's own file objects (which it may hold on disk) rather than
// copied into the page's memory, so a line of thousands still downloads.

import type { BackupLines } from "@ration/api";

import { type BackupScope, inScope, photoExt, planPhotos, summarySheets, zipName } from "./backup-lines";
import { xlsx } from "./xlsx";
import { crc32, createZip } from "./zip";

/** Photos fetched at the same time. */
const AT_ONCE = 4;

export interface BackupProgress {
  done: number;
  total: number;
  failed: number;
}

export interface BackupResult {
  file: string;
  products: number;
  photos: number;
  /** Photos that could not be fetched, or are not in our own storage (named in the sheet). */
  missed: number;
}

/** Builds the ZIP for one scope and hands it to the browser as a download. */
export const downloadBackup = async ({ data, scope, apiUrl, onProgress, signal }: {
  data: BackupLines;
  scope: BackupScope;
  apiUrl: string;
  onProgress?: (p: BackupProgress) => void;
  signal?: AbortSignal;
}): Promise<BackupResult> => {
  const products = data.products.filter((p) => inScope(p, scope));
  const plan = planPhotos(products, apiUrl);
  const zip = createZip<Blob>();
  const files = new Map<string, string>();
  const fetchable = plan.filter((x) => x.url);
  for (const x of plan) if (!x.url) files.set(x.product_id, "Not in our own storage (not downloaded)");
  const progress: BackupProgress = { done: 0, total: fetchable.length, failed: 0 };
  onProgress?.({ ...progress });

  // Fetched in order, a few at a time; each is added to the ZIP as soon as those before it are in, so
  // the folders read in order and only a handful of photos wait at any moment.
  const ready = new Map<number, { blob: Blob; crc: number } | null>();
  let next = 0;
  const flush = () => {
    while (ready.has(next)) {
      const got = ready.get(next);
      ready.delete(next);
      const x = fetchable[next];
      if (got) {
        const name = `${x.base}.${photoExt(x.url ?? "", got.blob.type)}`;
        zip.addStored(name, got.blob, got.blob.size, got.crc);
        files.set(x.product_id, name);
      } else files.set(x.product_id, "Could not be fetched (try the download again)");
      next++;
    }
  };
  const fetchOne = async (i: number) => {
    const x = fetchable[i];
    try {
      const res = await fetch(x.url as string, { signal, cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      // The bytes are read once for the CRC, then only the Blob is kept.
      const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
      ready.set(i, { blob, crc });
    } catch (e) {
      if (signal?.aborted) throw e;
      ready.set(i, null);
      progress.failed++;
    }
    progress.done++;
    onProgress?.({ ...progress });
    flush();
  };
  let at = 0;
  const worker = async () => {
    while (at < fetchable.length) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      await fetchOne(at++);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, fetchable.length) }, worker));
  flush();

  const made = new Date();
  const book = xlsx(summarySheets({ section: data.section, products, batches: data.batches, photoFiles: files, made }), made);
  zip.add("Summary.xlsx", book, made);
  const file = zipName(data.section, made);
  const blob = new Blob(zip.finish() as BlobPart[], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Long enough for the browser to start saving it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  const missed = plan.length - (fetchable.length - progress.failed);
  return { file, products: products.length, photos: fetchable.length - progress.failed, missed };
};

