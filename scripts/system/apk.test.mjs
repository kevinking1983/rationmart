// Reading built Android apps (scripts/system/apk.mjs): the zip, the version in the manifest, the 16 KB check.
// node --test scripts/system/apk.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { makeElf, makeManifest, makeZip } from "./apk.fixtures.mjs";
import { ApkError, apkVersion, bufferSource, check16k, check16kText, elfLoadAlignments, libAbi, manifestVersion, zipEntries } from "./apk.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "apk.mjs");

test("the version an APK carries: package, version code and name (UTF-16 and UTF-8 string pools, names only as ids)", () => {
  for (const opts of [{}, { utf8: true }, { namesInPool: false }, { codeAsText: true }]) {
    const m = makeManifest({ pkg: "com.zrainbowpride.ration", code: 42, name: "0.1.0", ...opts });
    assert.deepEqual(manifestVersion(m), { package: "com.zrainbowpride.ration", versionCode: 42, versionName: "0.1.0" }, JSON.stringify(opts));
  }
  const apk = makeZip([
    { name: "AndroidManifest.xml", data: makeManifest({ pkg: "com.zrainbowpride.ration.delivery.test", code: 7, name: "0.1.0" }) },
    { name: "classes.dex", data: Buffer.from("dex\n035") },
  ]);
  assert.deepEqual(apkVersion(bufferSource(apk)), { package: "com.zrainbowpride.ration.delivery.test", versionCode: 7, versionName: "0.1.0" });
  assert.deepEqual(zipEntries(bufferSource(apk)).map((e) => e.name), ["AndroidManifest.xml", "classes.dex"]);
});

test("files that are not an APK are refused in plain words", () => {
  assert.throws(() => apkVersion(bufferSource(Buffer.from("<html>Build page</html>"))), (e) => e instanceof ApkError && /not an Android app file/.test(e.message));
  const aab = makeZip([{ name: "BundleConfig.pb", data: Buffer.from([1]) }, { name: "base/manifest/AndroidManifest.xml", data: Buffer.from([8, 1]) }]);
  assert.throws(() => apkVersion(bufferSource(aab)), /not an APK/);
  assert.throws(() => manifestVersion(Buffer.from("<manifest/>")), /compiled form/);
});

test("ELF load segments: 16 KB, 4 KB, 32-bit and not a library", () => {
  assert.deepEqual(elfLoadAlignments(makeElf(64, [16384, 16384])), { bits: 64, aligns: [16384, 16384] });
  assert.deepEqual(elfLoadAlignments(makeElf(32, [4096])), { bits: 32, aligns: [4096] });
  assert.deepEqual(elfLoadAlignments(Buffer.alloc(64)), { error: "not an ELF library" });
  assert.equal(libAbi("lib/arm64-v8a/libhermes.so"), "arm64-v8a");
  assert.equal(libAbi("base/lib/x86_64/libmaplibre.so"), "x86_64");
  assert.equal(libAbi("jni/armeabi-v7a/libmaplibre.so"), "armeabi-v7a");
  assert.equal(libAbi("assets/lib/notes.txt"), null);
});

test("16 KB: an APK passes with aligned 64-bit libraries, stored ones on a 16 KB boundary; 32-bit ones never fail it", () => {
  const good = makeZip([
    { name: "AndroidManifest.xml", data: makeManifest({ pkg: "com.zrainbowpride.ration", code: 3, name: "0.1.0" }) },
    { name: "lib/arm64-v8a/libhermes.so", data: makeElf(64, [16384, 16384]), store: true, align: 16384 },
    { name: "lib/x86_64/libmaplibre.so", data: makeElf(64, [65536]) },
    { name: "lib/armeabi-v7a/libhermes.so", data: makeElf(32, [4096]) },
  ]);
  const r = check16k(bufferSource(good));
  assert.equal(r.kind, "apk");
  assert.equal(r.ok, true);
  assert.deepEqual(r.libs.map((l) => [l.abi, l.required, l.elfOk, l.zipOk]), [
    ["arm64-v8a", true, true, true],
    ["x86_64", true, true, true],
    ["armeabi-v7a", false, false, true],
  ]);
  assert.match(check16kText("ration.apk", r), /Ready to upload/);
  assert.match(check16kText("ration.apk", r), /2 64-bit libraries are 16 KB aligned \(arm64-v8a, x86_64\)/);
});

test("16 KB: a 4 KB library or one stored off the boundary fails, naming the library", () => {
  const elf4k = makeZip([{ name: "lib/arm64-v8a/libold.so", data: makeElf(64, [4096, 4096]) }]);
  const r = check16k(bufferSource(elf4k));
  assert.equal(r.ok, false);
  assert.match(check16kText("x.apk", r), /✗ lib\/arm64-v8a\/libold\.so: its loadable segments are aligned to 4 KB, not 16 KB/);
  assert.match(check16kText("x.apk", r), /Not ready/);
  // Aligned in itself, but stored uncompressed at an odd place in the zip (not zipaligned).
  const unaligned = makeZip([{ name: "lib/arm64-v8a/libfine.so", data: makeElf(64, [16384]), store: true, align: 4 }]);
  const u = check16k(bufferSource(unaligned));
  assert.equal(u.ok, false);
  assert.match(u.libs[0].problem, /not on a 16 KB boundary/);
});

test("16 KB: an app bundle (AAB) and a library (AAR) are checked by their ELF alignment only", () => {
  const aab = makeZip([
    { name: "BundleConfig.pb", data: Buffer.from([1]) },
    { name: "base/lib/arm64-v8a/libreactnative.so", data: makeElf(64, [16384]), store: true, align: 4 },
  ]);
  const a = check16k(bufferSource(aab));
  assert.equal(a.kind, "aab");
  assert.equal(a.ok, true, "Google places an AAB's libraries itself");
  const aar = makeZip([{ name: "classes.jar", data: Buffer.from("PK") }, { name: "jni/arm64-v8a/libmaplibre.so", data: makeElf(64, [4096]) }]);
  const b = check16k(bufferSource(aar));
  assert.equal(b.kind, "aar");
  assert.equal(b.ok, false);
  assert.match(check16kText("x.aab", check16k(bufferSource(makeZip([{ name: "BundleConfig.pb", data: Buffer.from([1]) }])))), /No native libraries/);
});

test("the command: exit 0 when ready, 1 when not, 2 for a wrong file; version prints the version code", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ration apk "));
  try {
    const ok = path.join(dir, "ok.aab");
    const bad = path.join(dir, "bad.apk");
    const apk = path.join(dir, "ration.apk");
    fs.writeFileSync(ok, makeZip([{ name: "BundleConfig.pb", data: Buffer.from([1]) }, { name: "base/lib/arm64-v8a/liba.so", data: makeElf(64, [16384]) }]));
    fs.writeFileSync(bad, makeZip([{ name: "lib/arm64-v8a/liba.so", data: makeElf(64, [4096]) }]));
    fs.writeFileSync(apk, makeZip([{ name: "AndroidManifest.xml", data: makeManifest({ pkg: "com.zrainbowpride.ration", code: 12, name: "0.1.0" }) }]));
    const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
    assert.equal(run("16kb", ok).status, 0);
    const b = run("16kb", bad);
    assert.equal(b.status, 1);
    assert.match(b.stdout, /liba\.so/);
    assert.equal(run("16kb", path.join(dir, "missing.apk")).status, 2);
    const v = run("version", apk);
    assert.equal(v.status, 0);
    assert.match(v.stdout, /com\.zrainbowpride\.ration {2}version code 12 {2}\(version 0\.1\.0\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
