// release build (R69): after a release, a catalogue page Cloudflare saved before it still finds its
// script files: the previous website build's own static files stay beside the new ones, one release.
// node --test scripts/system/apps-previous.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { buildApps } from "./apps.mjs";
import { fakeProfile, tmpDir } from "./fixtures.mjs";
import { isWindows } from "./procs.mjs";
import { features } from "./profile.mjs";
import { funnelUrls } from "./tunnel.mjs";

const st = { ANON_KEY: "anon-key", SERVICE_ROLE_KEY: "service-role-key" };

test("the previous website build's script files stay for one release; the Console's are not kept", { skip: isWindows && "the fake npm is a shell script" }, () => {
  const bin = tmpDir();
  const counter = path.join(bin, "n");
  fs.writeFileSync(counter, "0");
  // npm run build -w <workspace> as Next.js does it: empties the build folder, then writes BUILD_ID
  // and a hashed script file named after the build (1, 2, 3, ...).
  fs.writeFileSync(
    path.join(bin, "npm"),
    `#!/bin/sh
n=$(($(cat "${counter}") + 1)); echo $n > "${counter}"
case "$4" in @ration/web) app=web ;; @ration/admin) app=admin ;; esac
rm -rf apps/$app/$NEXT_DIST_DIR
mkdir -p apps/$app/$NEXT_DIST_DIR/static/chunks apps/$app/$NEXT_DIST_DIR/static/build-$n
echo "build-$n" > apps/$app/$NEXT_DIST_DIR/BUILD_ID
echo "js $n" > apps/$app/$NEXT_DIST_DIR/static/chunks/page-$n.js
echo "manifest $n" > apps/$app/$NEXT_DIST_DIR/static/build-$n/_buildManifest.js
`,
  );
  fs.chmodSync(path.join(bin, "npm"), 0o755);
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  try {
    const p = fakeProfile();
    const urls = funnelUrls("ration-prod.tail1234.ts.net");
    const sys = { profile: p, settings: {}, features: features({}), urls: () => urls };
    const webStatic = () => {
      const dir = path.join(p.root, "apps", "web", p.distDir, "static");
      return fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".js")).sort();
    };
    const consoleStatic = () => fs.readdirSync(path.join(p.root, "apps", "admin", p.distDir, "static", "chunks")).sort();

    buildApps(sys, st); // website 1, Console 2
    assert.deepEqual(webStatic(), [path.join("build-1", "_buildManifest.js"), path.join("chunks", "page-1.js")]);

    buildApps(sys, st, true); // website 3, Console 4: the website keeps build 1's files
    assert.deepEqual(webStatic(), [path.join("build-1", "_buildManifest.js"), path.join("build-3", "_buildManifest.js"), path.join("chunks", "page-1.js"), path.join("chunks", "page-3.js")]);
    assert.equal(fs.readFileSync(path.join(p.root, "apps", "web", p.distDir, "static", "chunks", "page-1.js"), "utf8"), "js 1\n");
    assert.deepEqual(consoleStatic(), ["page-4.js"]);

    buildApps(sys, st, true); // website 5: build 3's files stay, build 1's go (one release only)
    assert.deepEqual(webStatic(), [path.join("build-3", "_buildManifest.js"), path.join("build-5", "_buildManifest.js"), path.join("chunks", "page-3.js"), path.join("chunks", "page-5.js")]);
    // Nothing is left aside after a finished build.
    assert.ok(!fs.existsSync(path.join(p.root, "apps", "web", `${p.distDir}-previous-static`)));
  } finally {
    process.env.PATH = before;
  }
});
