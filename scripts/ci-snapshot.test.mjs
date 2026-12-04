// release build (R68): the CI copy's snapshot names its source commit (scripts/ci-snapshot.mjs).
// node --test scripts/ci-snapshot.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { KEPT_AT, LEFT_OUT, SOURCE_FILE, snapshotTree, verifySnapshot } from "./ci-snapshot.mjs";

const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const git = (cwd, ...args) => {
  const opts = typeof args.at(-1) === "object" ? args.pop() : {};
  return execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, ...opts }).trim();
};

test("the snapshot holds the code less the left-out files, plus the full source commit; verify matches it by content", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ration ci snapshot "));
  try {
    git(dir, "init", "-q");
    fs.mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".github", "workflows", "ci.yml"), "name: CI\n");
    fs.writeFileSync(path.join(dir, ".github", "workflows", "android-apps.yml"), "name: Android\n");
    fs.writeFileSync(path.join(dir, ".github", "dependabot.yml"), "version: 2\n");
    fs.writeFileSync(path.join(dir, "a.txt"), "one\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "first");
    const src = git(dir, "rev-parse", "HEAD");

    const { commit, tree } = snapshotTree(dir, "HEAD");
    assert.equal(commit, src);
    const files = git(dir, "ls-tree", "-r", "--name-only", tree).split("\n");
    assert.deepEqual(files.sort(), [SOURCE_FILE, ".github/workflows/ci.yml", "a.txt",
      `${KEPT_AT}/.github/workflows/android-apps.yml`, `${KEPT_AT}/.github/dependabot.yml`].sort());
    assert.equal(git(dir, "show", `${tree}:${KEPT_AT}/.github/dependabot.yml`), "version: 2");
    assert.equal(git(dir, "show", `${tree}:${SOURCE_FILE}`), src);
    assert.ok(LEFT_OUT.includes(".github/workflows/android-apps.yml") && LEFT_OUT.includes(".github/dependabot.yml"));
    // Building it again gives the same tree (the push skips a tree the copy already has).
    assert.equal(snapshotTree(dir, src).tree, tree);
    // The working index is untouched.
    assert.equal(git(dir, "status", "--porcelain"), "");

    // The snapshot commit as the push script makes it: its own id, message naming the short id.
    const snap = git(dir, "commit-tree", tree, "-m", `Snapshot of owner/sunproj at ${src.slice(0, 7)}: first`);
    assert.notEqual(snap, src);
    assert.deepEqual(verifySnapshot(dir, snap), { ok: true, source: src, why: null });

    // A snapshot whose files differ from the commit it names is refused.
    fs.writeFileSync(path.join(dir, "a.txt"), "two\n");
    git(dir, "commit", "-q", "-am", "second");
    const second = git(dir, "rev-parse", "HEAD");
    const names = (sha) => git(dir, "hash-object", "-w", "--stdin", { input: `${sha}\n` });
    const index = path.join(dir, ".git", "other-index");
    const withIndex = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...ENV, GIT_INDEX_FILE: index } }).trim();
    withIndex("read-tree", snapshotTree(dir, second).tree);
    withIndex("update-index", "--cacheinfo", `100644,${names(src)},${SOURCE_FILE}`);
    const mixed = git(dir, "commit-tree", withIndex("write-tree"), "-m", `Snapshot of owner/sunproj at ${src.slice(0, 7)}: first`);
    assert.match(verifySnapshot(dir, mixed).why, /names [0-9a-f]{7} but its files differ/);
    // The right files with a message naming another commit is refused too.
    const misnamed = git(dir, "commit-tree", tree, "-m", `Snapshot of owner/sunproj at ${second.slice(0, 7)}: second`);
    assert.match(verifySnapshot(dir, misnamed).why, /message does not name/);
    // An old snapshot without the file: said plainly.
    const oldTree = git(dir, "write-tree");
    const old = git(dir, "commit-tree", oldTree, "-m", "Snapshot of owner/sunproj at 1234567: old");
    assert.match(verifySnapshot(dir, old).why, /has no \.ci-source/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the left-out list is what the CI copy really leaves out: workflows that exist and are not CI", () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  // In the CI copy itself (it carries .ci-source) they are absent where they belong and kept under KEPT_AT.
  const inCopy = fs.existsSync(path.join(root, SOURCE_FILE));
  for (const f of LEFT_OUT) {
    assert.equal(fs.existsSync(path.join(root, f)), !inCopy, f);
    if (inCopy) assert.ok(fs.existsSync(path.join(root, KEPT_AT, f)), `${KEPT_AT}/${f}`);
  }
  assert.ok(!LEFT_OUT.includes(".github/workflows/ci.yml"));
});
