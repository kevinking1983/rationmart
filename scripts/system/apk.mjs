// Reading a built Android app without Android's tools: an APK (the file on the website's /download
// page), an AAB (the Play Store upload) or an AAR (a library such as MapLibre's), which are all zip
// files.
//
//   node scripts/system/apk.mjs 16kb <file.apk|file.aab|file.aar>
//       Google's 16 KB page size rule (apps for Android 15 and later, required on Play since
//       1 Nov 2025): every 64-bit native library (.so) must have its loadable parts aligned to
//       16 KB, and in an APK a library stored uncompressed must also start on a 16 KB boundary in
//       the zip (what Android's `zipalign -c -P 16` checks). Exit 0: ready to upload; exit 1: not.
//   node scripts/system/apk.mjs version <file.apk>
//       The app's package, version code and version name, as Android reads them.
//
// publish-app (apps.mjs) uses the same reading: it writes the APK's version next to
// it for the website (the apps' "A new version is available" notice) and runs the 16 KB check.
import fs from "node:fs";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

export class ApkError extends Error {}
const refuse = (message) => {
  throw new ApkError(message);
};

/** 16 KB: the page size Android 15+ phones may use, and the alignment Google asks for. */
export const PAGE_16K = 16384;

// ---------------------------------------------------------------------------
// Zip
// ---------------------------------------------------------------------------

/** Reading from a file on disk (`at(position, length)`), so a 60 MB APK is never read whole. */
export const fileSource = (file) => {
  const fd = fs.openSync(file, "r");
  const size = fs.fstatSync(fd).size;
  return {
    size,
    at: (position, length) => {
      const buf = Buffer.alloc(length);
      const got = fs.readSync(fd, buf, 0, length, position);
      return got === length ? buf : buf.subarray(0, got);
    },
    close: () => fs.closeSync(fd),
  };
};

/** The same over a Buffer (tests). */
export const bufferSource = (buf) => ({ size: buf.length, at: (position, length) => buf.subarray(position, position + length), close: () => {} });

/**
 * The zip's entries from its central directory: { name, method, compressedSize, size, headerOffset }.
 * Zip64 (files over 4 GB or 65,535 entries) is not something an app is, so it is refused plainly.
 */
export const zipEntries = (src) => {
  const tail = Math.min(src.size, 22 + 65535);
  const end = src.at(src.size - tail, tail);
  let eocd = -1;
  for (let i = end.length - 22; i >= 0; i--) {
    if (end.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) refuse("This is not an Android app file (no zip directory found). Use the .apk or .aab file itself.");
  const count = end.readUInt16LE(eocd + 10);
  const cdSize = end.readUInt32LE(eocd + 12);
  const cdOffset = end.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) refuse("This file uses zip64, which an Android app never needs: it is not an app file.");
  const cd = src.at(cdOffset, cdSize);
  const entries = [];
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) refuse("The file's zip directory is damaged: download it again.");
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    entries.push({
      name: cd.toString("utf8", p + 46, p + 46 + nameLen),
      method: cd.readUInt16LE(p + 10),
      compressedSize: cd.readUInt32LE(p + 20),
      size: cd.readUInt32LE(p + 24),
      headerOffset: cd.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
};

/** Where an entry's data starts in the file (after its local header, whose extra field may differ from the directory's). */
export const dataOffset = (src, entry) => {
  const head = src.at(entry.headerOffset, 30);
  if (head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) refuse(`The file is damaged at ${entry.name}: download it again.`);
  return entry.headerOffset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
};

/** An entry's contents (stored or deflated, the two methods Android's tools write). */
export const readEntry = (src, entry) => {
  const raw = src.at(dataOffset(src, entry), entry.compressedSize);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return zlib.inflateRawSync(raw);
  refuse(`${entry.name} is packed in a way Android does not use (method ${entry.method}).`);
};

// ---------------------------------------------------------------------------
// The app's version (AndroidManifest.xml, Android's binary XML)
// ---------------------------------------------------------------------------

// Android's own resource ids for the manifest attributes (android.R.attr), used when a tool left
// the attribute names out of the string pool.
const ATTR_IDS = { 0x0101021b: "versionCode", 0x0101021c: "versionName" };

/** The strings of a binary XML string pool chunk at `start`. */
const stringPool = (buf, start) => {
  const headerSize = buf.readUInt16LE(start + 2);
  const count = buf.readUInt32LE(start + 8);
  const utf8 = (buf.readUInt32LE(start + 16) & 0x100) !== 0;
  const stringsStart = start + buf.readUInt32LE(start + 20);
  const strings = [];
  for (let i = 0; i < count; i++) {
    let p = stringsStart + buf.readUInt32LE(start + headerSize + i * 4);
    if (utf8) {
      // Length in characters, then in bytes, each one or two bytes long.
      p += buf[p] & 0x80 ? 2 : 1;
      let bytes = buf[p];
      if (bytes & 0x80) {
        bytes = ((bytes & 0x7f) << 8) | buf[p + 1];
        p += 2;
      } else p += 1;
      strings.push(buf.toString("utf8", p, p + bytes));
    } else {
      let chars = buf.readUInt16LE(p);
      if (chars & 0x8000) {
        chars = ((chars & 0x7fff) << 16) | buf.readUInt16LE(p + 2);
        p += 4;
      } else p += 2;
      strings.push(buf.toString("utf16le", p, p + chars * 2));
    }
  }
  return strings;
};

/**
 * The <manifest> element's package, versionCode and versionName from a compiled AndroidManifest.xml.
 * versionName is null when the build made it a reference to a resource (rare; the version code is
 * what the apps compare).
 */
export const manifestVersion = (buf) => {
  if (buf.length < 8 || buf.readUInt16LE(0) !== 0x0003) refuse("The app's manifest is not in Android's compiled form: is this an APK (not an AAB)?");
  let strings = [];
  let ids = [];
  let p = buf.readUInt16LE(2);
  while (p + 8 <= buf.length) {
    const type = buf.readUInt16LE(p);
    const headerSize = buf.readUInt16LE(p + 2);
    const size = buf.readUInt32LE(p + 4);
    if (size < 8) break;
    if (type === 0x0001) strings = stringPool(buf, p);
    else if (type === 0x0180) ids = Array.from({ length: (size - headerSize) / 4 }, (_, i) => buf.readUInt32LE(p + headerSize + i * 4));
    else if (type === 0x0102) {
      const ext = p + headerSize;
      const name = strings[buf.readUInt32LE(ext + 4)];
      if (name === "manifest") {
        const attrStart = buf.readUInt16LE(ext + 8);
        const attrSize = buf.readUInt16LE(ext + 10);
        const attrCount = buf.readUInt16LE(ext + 12);
        const out = { package: null, versionCode: null, versionName: null };
        for (let i = 0; i < attrCount; i++) {
          const a = ext + attrStart + i * attrSize;
          const nameIndex = buf.readUInt32LE(a + 4);
          const attr = ATTR_IDS[ids[nameIndex]] ?? strings[nameIndex];
          const raw = buf.readUInt32LE(a + 8);
          const dataType = buf[a + 15];
          const data = buf.readUInt32LE(a + 16);
          const text = raw !== 0xffffffff ? strings[raw] : dataType === 0x03 ? strings[data] : null;
          if (attr === "package") out.package = text ?? null;
          else if (attr === "versionCode") out.versionCode = dataType === 0x10 || dataType === 0x11 ? data : text && /^\d+$/.test(text) ? Number(text) : null;
          else if (attr === "versionName") out.versionName = text ?? null;
        }
        return out;
      }
    }
    p += size;
  }
  refuse("The app's manifest has no <manifest> element.");
};

/** An APK's { package, versionCode, versionName }. */
export const apkVersion = (src) => {
  const entry = zipEntries(src).find((e) => e.name === "AndroidManifest.xml");
  if (!entry) refuse("No AndroidManifest.xml in this file: it is not an APK. (An .aab is for the Play Store, not the download page.)");
  const v = manifestVersion(readEntry(src, entry));
  if (!v.package || !Number.isInteger(v.versionCode) || v.versionCode <= 0) refuse("Could not read the app's package and version code from its manifest.");
  return v;
};

// ---------------------------------------------------------------------------
// 16 KB page size
// ---------------------------------------------------------------------------

/** 64-bit Android ABIs: the ones the 16 KB rule is about (32-bit phones always use 4 KB pages). */
const ABI_64 = new Set(["arm64-v8a", "x86_64"]);

/**
 * The loadable segments' alignment of an ELF file (a .so), or { error } when it is not one:
 * { bits: 32|64, aligns: [p_align of each PT_LOAD] }. Only the headers are read.
 */
export const elfLoadAlignments = (buf) => {
  if (buf.length < 52 || buf.readUInt32BE(0) !== 0x7f454c46) return { error: "not an ELF library" };
  const bits = buf[4] === 2 ? 64 : buf[4] === 1 ? 32 : 0;
  if (!bits) return { error: "unknown ELF class" };
  const le = buf[5] === 1;
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const u64 = (o) => Number(le ? buf.readBigUInt64LE(o) : buf.readBigUInt64BE(o));
  const phoff = bits === 64 ? u64(32) : u32(28);
  const phentsize = u16(bits === 64 ? 54 : 42);
  const phnum = u16(bits === 64 ? 56 : 44);
  if (phoff + phentsize * phnum > buf.length) return { error: "program headers past the end of the file" };
  const aligns = [];
  for (let i = 0; i < phnum; i++) {
    const h = phoff + i * phentsize;
    if (u32(h) !== 1) continue; // PT_LOAD
    aligns.push(bits === 64 ? u64(h + 48) : u32(h + 28));
  }
  return { bits, aligns };
};

/** The ABI folder a native library sits in (lib/<abi>/x.so, base/lib/<abi>/x.so, jni/<abi>/x.so), or null. */
export const libAbi = (name) => {
  const m = /(?:^|\/)(?:lib|jni)\/([^/]+)\/[^/]+\.so$/.exec(name);
  return m ? m[1] : null;
};

/** What kind of file it is: "aab" (BundleConfig.pb), "aar" (classes.jar and no manifest in binary form) or "apk". */
export const fileKind = (entries) => (entries.some((e) => e.name === "BundleConfig.pb") ? "aab" : entries.some((e) => /^jni\//.test(e.name)) || (entries.some((e) => e.name === "classes.jar") && !entries.some((e) => e.name === "classes.dex")) ? "aar" : "apk");

/**
 * The 16 KB check of every native library in the file: { kind, libs: [{ name, abi, required,
 * elfOk, zipOk, problem }], ok }. `required`: a 64-bit library, which must pass; 32-bit ones are
 * listed but never fail the check. `zipOk` is about APKs only: a library stored uncompressed is
 * loaded straight from the zip, so it must start on a 16 KB boundary there (an AAB's are placed by
 * Google when it makes the phones' APKs, and a compressed one is unpacked at install).
 */
export const check16k = (src) => {
  const entries = zipEntries(src);
  const kind = fileKind(entries);
  const libs = [];
  for (const e of entries) {
    const abi = libAbi(e.name);
    if (!abi) continue;
    const required = ABI_64.has(abi);
    // The ELF header and program headers sit at the start; a deflated library is unpacked whole
    // (a few MB at most), a stored one only its first 64 KB.
    const head = e.method === 0 ? src.at(dataOffset(src, e), Math.min(e.size, 65536)) : readEntry(src, e);
    const elf = elfLoadAlignments(head);
    let elfOk = !elf.error && elf.aligns.length > 0 && elf.aligns.every((a) => a >= PAGE_16K && a % PAGE_16K === 0);
    let problem = elf.error ?? (elf.aligns.length ? null : "no loadable segments");
    if (!problem && !elfOk) problem = `its loadable segments are aligned to ${[...new Set(elf.aligns)].map((a) => (a >= 1024 ? `${a / 1024} KB` : `${a} bytes`)).join(", ")}, not 16 KB`;
    let zipOk = true;
    if (kind === "apk" && e.method === 0) {
      const at = dataOffset(src, e);
      zipOk = at % PAGE_16K === 0;
      if (!zipOk && !problem) problem = `it is stored uncompressed at byte ${at} of the APK, not on a 16 KB boundary (zipalign -P 16 fixes it; EAS builds do it themselves)`;
    }
    if (elf.error) elfOk = false;
    libs.push({ name: e.name, abi, required, elfOk, zipOk, problem });
  }
  return { kind, libs, ok: libs.filter((l) => l.required).every((l) => l.elfOk && l.zipOk) };
};

/** The check as the owner reads it. */
export const check16kText = (file, result) => {
  const { kind, libs, ok } = result;
  const what = { apk: "APK", aab: "app bundle (AAB)", aar: "library (AAR)" }[kind];
  const lines = [`16 KB page size check of ${file} (${what}):`];
  const required = libs.filter((l) => l.required);
  if (!libs.length) {
    lines.push("  No native libraries (.so) in it: nothing to align. Ready as far as 16 KB pages go.");
    return lines.join("\n");
  }
  if (!required.length) lines.push("  Only 32-bit native libraries: the 16 KB rule is about 64-bit ones, and this file has none. A Play Store app needs arm64-v8a.");
  const bad = required.filter((l) => !(l.elfOk && l.zipOk));
  for (const l of bad) lines.push(`  ✗ ${l.name}: ${l.problem}`);
  const good = required.length - bad.length;
  if (good) lines.push(`  ✓ ${good} 64-bit librar${good === 1 ? "y is" : "ies are"} 16 KB aligned (${[...new Set(required.filter((l) => l.elfOk && l.zipOk).map((l) => l.abi))].join(", ")}).`);
  const small = libs.length - required.length;
  if (small) lines.push(`  · ${small} 32-bit librar${small === 1 ? "y" : "ies"} (armeabi-v7a, x86) not checked: 32-bit phones use 4 KB pages.`);
  lines.push(
    ok
      ? "Ready to upload: Google's 16 KB rule is met."
      : "Not ready: Google Play refuses apps for Android 15+ whose 64-bit libraries are not 16 KB aligned. The library named above needs a newer version built for 16 KB pages (docs/RUNBOOK.md, Apps).",
  );
  return lines.join("\n");
};

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

const withFile = (file, fn) => {
  if (!file || !fs.existsSync(file)) refuse(`No file at ${file ?? "(none given)"}.`);
  const src = fileSource(file);
  try {
    return fn(src);
  } finally {
    src.close();
  }
};

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const [command, file] = process.argv.slice(2);
  try {
    if (command === "16kb") {
      const result = withFile(file, check16k);
      console.log(check16kText(file, result));
      process.exit(result.ok ? 0 : 1);
    } else if (command === "version") {
      const v = withFile(file, apkVersion);
      console.log(`${v.package}  version code ${v.versionCode}${v.versionName ? `  (version ${v.versionName})` : ""}`);
    } else {
      console.log("Use: node scripts/system/apk.mjs 16kb <file.apk|.aab|.aar>   or   node scripts/system/apk.mjs version <file.apk>");
      process.exit(2);
    }
  } catch (e) {
    console.log(e instanceof ApkError ? e.message : String(e?.stack ?? e));
    process.exit(2);
  }
}
