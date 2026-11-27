// Test files made by hand: a zip as Android's tools write one, an ELF library header and a compiled
// AndroidManifest.xml (apk.test.mjs, apps.test.mjs).
import zlib from "node:zlib";

/**
 * A zip as Android's tools write one. Each file: { name, data, store?, align? }: `store` keeps it
 * uncompressed, `align` pads its local header's extra field so the data starts on that boundary
 * (what zipalign does).
 */
export const makeZip = (files) => {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const body = f.store ? f.data : zlib.deflateRawSync(f.data);
    let extra = Buffer.alloc(0);
    if (f.align) {
      const start = offset + 30 + name.length;
      extra = Buffer.alloc((f.align - (start % f.align)) % f.align);
    }
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(f.store ? 0 : 8, 8);
    head.writeUInt32LE(zlib.crc32(f.data), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(f.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(extra.length, 28);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(f.store ? 0 : 8, 10);
    cd.writeUInt32LE(zlib.crc32(f.data), 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(f.data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    parts.push(head, name, extra, body);
    offset += head.length + name.length + extra.length + body.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, end]);
};

/** A 64- or 32-bit little-endian ELF header with PT_LOAD segments of these alignments (and one PT_DYNAMIC). */
export const makeElf = (bits, aligns) => {
  const phentsize = bits === 64 ? 56 : 32;
  const phoff = bits === 64 ? 64 : 52;
  const headers = [...aligns.map((a) => [1, a]), [2, 8]];
  const buf = Buffer.alloc(phoff + phentsize * headers.length + 64);
  buf.writeUInt32BE(0x7f454c46, 0);
  buf[4] = bits === 64 ? 2 : 1;
  buf[5] = 1;
  if (bits === 64) {
    buf.writeBigUInt64LE(BigInt(phoff), 32);
    buf.writeUInt16LE(phentsize, 54);
    buf.writeUInt16LE(headers.length, 56);
  } else {
    buf.writeUInt32LE(phoff, 28);
    buf.writeUInt16LE(phentsize, 42);
    buf.writeUInt16LE(headers.length, 44);
  }
  headers.forEach(([type, align], i) => {
    const h = phoff + i * phentsize;
    buf.writeUInt32LE(type, h);
    if (bits === 64) buf.writeBigUInt64LE(BigInt(align), h + 48);
    else buf.writeUInt32LE(align, h + 28);
  });
  return buf;
};

const chunk = (type, headerSize, body) => {
  const h = Buffer.alloc(8);
  h.writeUInt16LE(type, 0);
  h.writeUInt16LE(headerSize, 2);
  h.writeUInt32LE(8 + body.length, 4);
  return Buffer.concat([h, body]);
};

/**
 * A compiled AndroidManifest.xml with <manifest package versionCode versionName> as aapt2 writes it:
 * a string pool (UTF-16, or UTF-8 with `utf8`), the resource id map for the android: attributes,
 * and the start element. `namesInPool: false` leaves the attribute names empty (only the ids say).
 */
export const makeManifest = ({ pkg, code, name, utf8 = false, namesInPool = true, codeAsText = false }) => {
  const strings = [namesInPool ? "versionCode" : "", namesInPool ? "versionName" : "", "package", "manifest", "http://schemas.android.com/apk/res/android", pkg, name, String(code), "android"];
  const S = Object.fromEntries(strings.map((s, i) => [s || `#${i}`, i]));
  const encoded = strings.map((s) => {
    if (utf8) {
      const b = Buffer.from(s, "utf8");
      return Buffer.concat([Buffer.from([s.length, b.length]), b, Buffer.from([0])]);
    }
    const b = Buffer.alloc(2 + s.length * 2 + 2);
    b.writeUInt16LE(s.length, 0);
    b.write(s, 2, "utf16le");
    return b;
  });
  const offsets = Buffer.alloc(strings.length * 4);
  let at = 0;
  encoded.forEach((e, i) => {
    offsets.writeUInt32LE(at, i * 4);
    at += e.length;
  });
  let data = Buffer.concat(encoded);
  data = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
  const poolHead = Buffer.alloc(20);
  poolHead.writeUInt32LE(strings.length, 0);
  poolHead.writeUInt32LE(utf8 ? 0x100 : 0, 8);
  poolHead.writeUInt32LE(28 + offsets.length, 12);
  const pool = chunk(0x0001, 28, Buffer.concat([poolHead, offsets, data]));
  const idMap = Buffer.alloc(8);
  idMap.writeUInt32LE(0x0101021b, 0);
  idMap.writeUInt32LE(0x0101021c, 4);
  const ids = chunk(0x0180, 8, idMap);
  const ns = S["http://schemas.android.com/apk/res/android"];
  const attr = (nsIndex, nameIndex, raw, type, value) => {
    const a = Buffer.alloc(20);
    a.writeUInt32LE(nsIndex, 0);
    a.writeUInt32LE(nameIndex, 4);
    a.writeUInt32LE(raw, 8);
    a.writeUInt16LE(8, 12);
    a[15] = type;
    a.writeUInt32LE(value, 16);
    return a;
  };
  const attrs = [
    codeAsText ? attr(ns, 0, S[String(code)], 0x03, S[String(code)]) : attr(ns, 0, 0xffffffff, 0x10, code),
    attr(ns, 1, S[name], 0x03, S[name]),
    attr(0xffffffff, S.package, S[pkg], 0x03, S[pkg]),
  ];
  const lineAndComment = Buffer.alloc(8);
  lineAndComment.writeUInt32LE(0xffffffff, 4);
  const ext = Buffer.alloc(20);
  ext.writeUInt32LE(0xffffffff, 0);
  ext.writeUInt32LE(S.manifest, 4);
  ext.writeUInt16LE(20, 8);
  ext.writeUInt16LE(20, 10);
  ext.writeUInt16LE(attrs.length, 12);
  const start = chunk(0x0102, 16, Buffer.concat([lineAndComment, ext, ...attrs]));
  return chunk(0x0003, 8, Buffer.concat([pool, ids, start]));
};
