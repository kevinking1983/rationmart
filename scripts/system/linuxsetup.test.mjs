// node --test scripts/system/  The Linux server's setup (infra/production/linux/server-setup.sh) in its
// dry run: every command printed, never run; the files it writes land in a scratch folder, checked here.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { tmpDir } from "./fixtures.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LINUX = path.join(ROOT, "infra", "production", "linux");
const SETUP = path.join(LINUX, "server-setup.sh");
const noBash = process.platform === "win32" || spawnSync("bash", ["--version"]).status !== 0;

const dry = (args) => {
  const prefix = tmpDir();
  const res = spawnSync("bash", [SETUP, "--dry-run", "--prefix", prefix, ...args], { encoding: "utf8" });
  return { ...res, prefix, read: (p) => fs.readFileSync(path.join(prefix, p), "utf8") };
};

test("the scripts are valid bash", { skip: noBash }, () => {
  for (const f of ["server-setup.sh", "server-run.sh", "docker-guard.sh"]) {
    const res = spawnSync("bash", ["-n", path.join(LINUX, f)], { encoding: "utf8" });
    assert.equal(res.status, 0, `${f}: ${res.stderr}`);
  }
});

test("a dry run shows the whole setup and writes the units for the code's folder", { skip: noBash }, () => {
  const r = dry(["--dir", ROOT, "--user", "ration"]);
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout;
  for (const step of [
    "+ timedatectl set-timezone Asia/Kolkata",
    "+ ufw --force default deny incoming",
    "+ ufw allow 443/tcp comment web",
    "+ ufw allow in on tailscale0",
    "+ ufw --force enable",
    "+ tailscale set --operator=ration",
    "+ systemctl enable ration-docker-guard.service ration-start.service ration-watch.timer ration-backup.timer ration-ai-check.timer",
  ])
    assert.ok(out.includes(step), `missing: ${step}`);
  // Nothing but the web ports is opened to the internet; SSH only over Tailscale.
  assert.doesNotMatch(out, /ufw allow (22|ssh|OpenSSH)/i);
  assert.match(out, /Dry run: nothing was changed/);

  // Docker's containers listen on this server only; logs are capped.
  const daemon = JSON.parse(r.read("etc/docker/daemon.json"));
  assert.equal(daemon.ip, "127.0.0.1");
  assert.equal(daemon["log-opts"]["max-size"], "20m");
  assert.match(r.read("etc/apt/apt.conf.d/52ration-unattended"), /Automatic-Reboot "true"/);

  // The units: the code's own folder and user, the runner's children outlive a check, the schedules.
  const unit = (n) => r.read(`etc/systemd/system/${n}`);
  for (const n of ["ration-start.service", "ration-watch.service", "ration-backup.service"]) {
    assert.match(unit(n), /^User=ration$/m);
    assert.match(unit(n), /^KillMode=process$/m, `${n} would stop the website it started`);
    assert.ok(unit(n).includes(`ExecStart=${ROOT}/infra/production/linux/server-run.sh`), n);
    assert.doesNotMatch(unit(n), /@(USER|DIR)@/);
  }
  assert.match(unit("ration-start.service"), /^WantedBy=multi-user.target$/m);
  assert.match(unit("ration-watch.timer"), /^OnUnitActiveSec=10min$/m);
  assert.match(unit("ration-backup.timer"), /^OnCalendar=\*-\*-\* 03:30:00 Asia\/Kolkata$/m);
  assert.match(unit("ration-ai-check.timer"), /^OnUnitActiveSec=3min$/m);
  assert.ok(unit("ration-ai-check.service").includes(`ExecStart=/usr/bin/node ${ROOT}/scripts/prod.mjs ai-check`));
  assert.ok(unit("ration-docker-guard.service").includes(`ExecStart=${ROOT}/infra/production/linux/docker-guard.sh`));
});

test("the PC's backup key may only run the backup service, once per key", { skip: noBash }, () => {
  const key = `ssh-ed25519 ${"A".repeat(68)} rationmart-backup`;
  const prefix = tmpDir();
  for (let i = 0; i < 2; i++) {
    const res = spawnSync("bash", [SETUP, "--dry-run", "--prefix", prefix, "--user", "nosuchuser", "--pc-key", key], { encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
  }
  const lines = fs.readFileSync(path.join(prefix, "home", "nosuchuser", ".ssh", "authorized_keys"), "utf8").trim().split("\n");
  assert.deepEqual(lines, [`command="/usr/bin/node /home/nosuchuser/ration/scripts/backup-serve.mjs",restrict ${key}`]);
  const bad = spawnSync("bash", [SETUP, "--dry-run", "--prefix", prefix, "--pc-key", "ssh-rsa AAAA; rm -rf /"], { encoding: "utf8" });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /must be the one line pc-backup.ps1 printed/);
});

test("server-run.sh refuses anything but its three commands", { skip: noBash }, () => {
  const res = spawnSync("bash", [path.join(LINUX, "server-run.sh"), "rm"], { encoding: "utf8" });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /start\|watch\|backup/);
});
