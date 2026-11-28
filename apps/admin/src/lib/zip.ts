// A small ZIP writer (backuplines build): files stored as they are, no compression. Photos are already
// compressed (JPEG, PNG, WebP), so storing them loses nothing, and it needs no npm package: the
// Backup lines download and its Summary.xlsx (an XLSX file is a ZIP too) are built in the browser.
// Limits of the plain ZIP format (no ZIP64): under 4 GB and 65,535 files, far above a backup list.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** The CRC-32 a ZIP stores for each file. Pass the previous result to continue over another chunk. */
export const crc32 = (bytes: Uint8Array, previous = 0): number => {
  let c = (previous ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** DOS date and time (what a ZIP stores), in India time: the files show the time they were made here. */
export const dosDateTime = (d: Date): { time: number; date: number } => {
  const ist = new Date(d.getTime() + 330 * 60_000);
  const year = Math.min(Math.max(ist.getUTCFullYear(), 1980), 2107);
  return {
    time: (ist.getUTCHours() << 11) | (ist.getUTCMinutes() << 5) | Math.floor(ist.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((ist.getUTCMonth() + 1) << 5) | ist.getUTCDate(),
  };
};

const utf8 = new TextEncoder();

export class ZipTooBigError extends Error {
  constructor() {
    super("ZIP_TOO_BIG");
  }
}

/**
 * A ZIP being written. `add` takes the bytes; `addStored` takes data of another kind (a browser Blob)
 * with its size and CRC already worked out, so a photo's bytes need not stay in memory. `finish`
 * returns the parts in order: join them (a Blob in the browser, a Uint8Array in tests).
 */
export interface ZipWriter<T> {
  add: (name: string, bytes: Uint8Array, date?: Date) => void;
  addStored: (name: string, data: T, size: number, crc: number, date?: Date) => void;
  /** Names already in the ZIP (exactly as given). */
  has: (name: string) => boolean;
  /** Bytes written so far (without the closing directory). */
  size: () => number;
  count: () => number;
  finish: () => (Uint8Array | T)[];
}

export const createZip = <T = Uint8Array>(): ZipWriter<T> => {
  const parts: (Uint8Array | T)[] = [];
  const central: Uint8Array[] = [];
  const names = new Set<string>();
  let offset = 0;
  let finished = false;

  const addStored = (name: string, data: T | Uint8Array, size: number, crc: number, date = new Date()) => {
    if (finished) throw new Error("ZIP_FINISHED");
    if (!name || names.has(name)) throw new Error(`ZIP_NAME:${name}`);
    const nameBytes = utf8.encode(name);
    if (nameBytes.length > 0xffff) throw new Error(`ZIP_NAME:${name}`);
    if (names.size >= 0xffff || offset + 30 + nameBytes.length + size > 0xffffffff) throw new ZipTooBigError();
    const { time, date: day } = dosDateTime(date);

    const local = new Uint8Array(30 + nameBytes.length);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true); // version needed: 2.0
    l.setUint16(6, 0x0800, true); // names in UTF-8
    l.setUint16(8, 0, true); // stored
    l.setUint16(10, time, true);
    l.setUint16(12, day, true);
    l.setUint32(14, crc >>> 0, true);
    l.setUint32(18, size, true);
    l.setUint32(22, size, true);
    l.setUint16(26, nameBytes.length, true);
    l.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    const dir = new Uint8Array(46 + nameBytes.length);
    const c = new DataView(dir.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true); // made by: 2.0 (MS-DOS attributes)
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, time, true);
    c.setUint16(14, day, true);
    c.setUint32(16, crc >>> 0, true);
    c.setUint32(20, size, true);
    c.setUint32(24, size, true);
    c.setUint16(28, nameBytes.length, true);
    // extra, comment, disk, internal and external attributes: 0
    c.setUint32(42, offset, true);
    dir.set(nameBytes, 46);

    parts.push(local, data);
    central.push(dir);
    names.add(name);
    offset += local.length + size;
  };

  return {
    add: (name, bytes, date) => addStored(name, bytes, bytes.length, crc32(bytes), date),
    addStored: (name, data, size, crc, date) => addStored(name, data, size, crc, date),
    has: (name) => names.has(name),
    size: () => offset,
    count: () => names.size,
    finish: () => {
      if (finished) throw new Error("ZIP_FINISHED");
      finished = true;
      const dirSize = central.reduce((t, d) => t + d.length, 0);
      if (offset + dirSize > 0xffffffff) throw new ZipTooBigError();
      const end = new Uint8Array(22);
      const e = new DataView(end.buffer);
      e.setUint32(0, 0x06054b50, true);
      e.setUint16(8, names.size, true);
      e.setUint16(10, names.size, true);
      e.setUint32(12, dirSize, true);
      e.setUint32(16, offset, true);
      return [...parts, ...central, end];
    },
  };
};

/** Joins byte parts into one array (tests, and the XLSX file, which is small). */
export const concatBytes = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
