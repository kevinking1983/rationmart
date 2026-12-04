// release build (R68): the CI copy (sunproj-ci) tests a snapshot commit with its own id, so "CI was
// green for this commit" cannot be checked by the id. The snapshot carries the source commit in a
// file, .ci-source (the full id), beside the code less the files the copy leaves out; `verify`
// rebuilds that tree from the source commit and compares, so a green snapshot is matched to its
// commit by content.
//
//   node scripts/ci-snapshot.mjs tree [COMMIT]        the snapshot's tree id for COMMIT (default HEAD);
//                                                     the push script commits this tree
//   node scripts/ci-snapshot.mjs verify SNAPSHOT      SNAPSHOT (a fetched sunproj-ci commit) is exactly
//                                                     the source commit its .ci-source names
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The file in the snapshot that names its source commit. */
export const SOURCE_FILE = ".ci-source";

/** What the CI copy leaves out: no photo jobs, Android builds or Dependabot (they belong to the main repository). */
export const LEFT_OUT = Object.freeze([
  ".github/dependabot.yml",
  ".github/workflows/android-apps.yml",
  ".github/workflows/catalog-auto-photos.yml",
  ".github/workflows/catalog-images.yml",
  ".github/workflows/photo-check.yml",
  ".github/workflows/photo-finder.yml",
  ".github/workflows/photo-inbox.yml",
]);

/**
 * Where the snapshot keeps the left-out files (merge of 5 Dec 2026): GitHub runs nothing from there, and the
 * tests that check those files (release.test.mjs, R45 and R67) still read them in the CI copy.
 */
export const KEPT_AT = ".ci-left-out";

/** A left-out file's path in this checkout: where it belongs, or in the CI copy under KEPT_AT. */
export const leftOutPath = (root, rel) => {
  const own = path.join(root, rel);
  return fs.existsSync(own) || !fs.existsSync(path.join(root, SOURCE_FILE)) ? own : path.join(root, KEPT_AT, rel);
};

const git = (cwd, args, opts = {}) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], ...opts }).trim();

/** The snapshot's tree for `commit`: its files with LEFT_OUT moved under KEPT_AT, plus .ci-source with the full commit id. */
export const snapshotTree = (cwd, commit = "HEAD") => {
  const full = git(cwd, ["rev-parse", "--verify", `${commit}^{commit}`]);
  const index = path.join(os.tmpdir(), `ration-ci-index-${crypto.randomBytes(6).toString("hex")}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    git(cwd, ["read-tree", full], { env });
    // Each left-out file moves under KEPT_AT (same content), so nothing runs it and the tests can still read it.
    const kept = git(cwd, ["ls-files", "-s", "--", ...LEFT_OUT], { env }).split("\n").filter(Boolean);
    git(cwd, ["rm", "-q", "--cached", "--ignore-unmatch", ...LEFT_OUT], { env });
    for (const line of kept) {
      const [meta, file] = line.split("\t");
      const [mode, blob] = meta.split(" ");
      git(cwd, ["update-index", "--add", "--cacheinfo", `${mode},${blob},${KEPT_AT}/${file}`], { env });
    }
    const blob = git(cwd, ["hash-object", "-w", "--stdin"], { input: `${full}\n` });
    git(cwd, ["update-index", "--add", "--cacheinfo", `100644,${blob},${SOURCE_FILE}`], { env });
    return { commit: full, tree: git(cwd, ["write-tree"], { env }) };
  } finally {
    fs.rmSync(index, { force: true });
  }
};

/** { ok, source, why }: whether `snapshot` is exactly the commit its .ci-source names. */
export const verifySnapshot = (cwd, snapshot) => {
  let source;
  try {
    source = git(cwd, ["show", `${snapshot}:${SOURCE_FILE}`]);
  } catch {
    return { ok: false, source: null, why: `${snapshot} has no ${SOURCE_FILE}: it was made before snapshots named their commit, so match it by content by hand.` };
  }
  if (!/^[0-9a-f]{40}$/.test(source)) return { ok: false, source: null, why: `${SOURCE_FILE} in ${snapshot} does not hold a commit id.` };
  let expected;
  try {
    expected = snapshotTree(cwd, source).tree;
  } catch {
    return { ok: false, source, why: `The source commit ${source.slice(0, 7)} is not in this clone: fetch it first.` };
  }
  const actual = git(cwd, ["rev-parse", `${snapshot}^{tree}`]);
  if (actual !== expected) return { ok: false, source, why: `${snapshot} names ${source.slice(0, 7)} but its files differ from that commit's.` };
  const message = git(cwd, ["log", "-1", "--format=%s", snapshot]);
  if (!message.includes(` at ${source.slice(0, 7)}`)) return { ok: false, source, why: `${snapshot}'s message does not name ${source.slice(0, 7)}.` };
  return { ok: true, source, why: null };
};

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const [command, arg] = process.argv.slice(2);
  const cwd = process.cwd();
  if (command === "tree") {
    console.log(snapshotTree(cwd, arg || "HEAD").tree);
  } else if (command === "verify" && arg) {
    const r = verifySnapshot(cwd, arg);
    console.log(r.ok ? `${arg} is exactly ${r.source} (less the ${LEFT_OUT.length} files the CI copy leaves out): its CI result is that commit's.` : r.why);
    process.exit(r.ok ? 0 : 1);
  } else {
    console.log("Use: node scripts/ci-snapshot.mjs tree [COMMIT] | verify SNAPSHOT");
    process.exit(2);
  }
}
