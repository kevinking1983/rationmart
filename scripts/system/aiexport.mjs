// AI suggestions people decided on, exported as training candidates for the fine-tuning kit
// (ai/finetune, make_data.mjs --real), shared by every system: as the database owner on this
// computer, like owner <phone> (migration 0057: public.ai_training_candidates; never the AI role).
//
//   ai-export [--since DATE] [--feature X] [--all]   the decided suggestions (accepted, edited,
//                     rejected) of features that keep training data, one JSONL file per feature, in
//                     <the system's data folder>/ai-export/<date-time>/, with summary.json; --since
//                     defaults to the last export's time (--all: everything kept)
//   ai-export keep    which features keep training data (the owner's switch, DPDP)
//   ai-export keep <feature> on|off
//
// Each line is one candidate: the request as the model saw it (already redacted; redacted again
// and with people's names as labels by the database), the model's answer, the person's final
// version, and what it is for: "train" (accepted: the model's answer; edited: the person's version)
// or "negative" (rejected: a hard case to look at, never a training answer). Nothing is used until
// a reviewer sets "reviewed": true, and examples in Hindi, Telugu or another Indian language also
// "native_checked": true (a native speaker read them). The folder is git-ignored (infra/*/ai-export/).
import fs from "node:fs";
import path from "node:path";

import { fail } from "./procs.mjs";
import { dbRunning, psql, sqlText } from "./stack.mjs";

/** The person's final version, in the shape of the model's answer (the triage's priority is its urgency). */
const FINAL_FIELDS = {
  support_triage: (f) => ({ ...(f.category ? { category: f.category } : {}), ...(f.priority ? { urgency: f.priority } : {}), ...(f.queue ? { queue: f.queue } : {}) }),
};

const INDIAN_SCRIPT = /[ऀ-෿؀-ۿ]/;

/** The language a candidate is in, as far as it says: "en", a code, or null when it does not say. */
const languageOf = (row, answer) => {
  // A reply translated for a customer: the language it was translated into.
  const p = row.model_input?.params ?? [];
  if (row.model_input?.prompt === "SUPPORT_TRANSLATE_SYSTEM" && typeof p[0] === "string" && p[0] !== "English") return p[0];
  const named = answer?.language ?? answer?.source_language;
  return typeof named === "string" && named !== "other" ? named : null;
};

/** One exported row (ai_training_candidates) as a training candidate, or null when it cannot be one. */
export const toCandidate = (row) => {
  const mi = row.model_input ?? {};
  if (typeof mi.user !== "string" || typeof mi.prompt !== "string") return { skip: "no request kept" };
  const modelAnswer = mi.answer ?? row.output ?? null;
  let answer = null;
  if (row.status === "accepted") answer = modelAnswer;
  else if (row.status === "edited") {
    if (!row.final || !modelAnswer) return { skip: "edited, but the person's version was not kept" };
    answer = { ...modelAnswer, ...(FINAL_FIELDS[row.feature] ?? ((f) => f))(row.final) };
  }
  const lang = languageOf(row, answer ?? modelAnswer);
  const native = (lang !== null && lang !== "en") || INDIAN_SCRIPT.test(mi.user) || INDIAN_SCRIPT.test(JSON.stringify(answer ?? modelAnswer ?? ""));
  return {
    candidate: {
      id: row.id,
      feature: row.feature,
      use: row.status === "rejected" ? "negative" : "train",
      status: row.status,
      prompt: mi.prompt,
      params: mi.params ?? [],
      user: mi.user,
      model_answer: modelAnswer,
      answer,
      ...(row.status === "edited" ? { final: row.final } : {}),
      note: row.note ?? null,
      language: lang,
      needs_native_check: native,
      reviewed: false,
      ...(native ? { native_checked: false } : {}),
      decided_at: row.decided_at,
      service_version: row.service_version ?? null,
      model: row.model ?? null,
      provider: row.provider ?? null,
    },
  };
};

/** --since DATE (YYYY-MM-DD or a full time), --feature X, --all. */
export const parseExportFlags = (flags, cli = "") => {
  const use = `Use: ${cli} ai-export [--since YYYY-MM-DD] [--feature NAME] [--all], or ${cli} ai-export keep [<feature> on|off].`;
  const out = { since: null, feature: null, all: false };
  for (let i = 0; i < flags.length; i++) {
    const f = flags[i];
    if (f === "--since" || f === "--feature") {
      const v = flags[++i];
      if (v === undefined || v.startsWith("--")) fail(`${f} needs a value.\n${use}`);
      if (f === "--since") {
        const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(v) : null;
        if (!t || Number.isNaN(t.getTime())) fail(`--since "${v}" is not a date. Write it as 2026-10-01.`);
        out.since = t;
      } else {
        if (!/^[a-z_]{2,60}$/.test(v)) fail(`--feature "${v}" is not a feature name (like support_triage).`);
        out.feature = v;
      }
    } else if (f === "--all") out.all = true;
    else fail(`Unknown option ${f}.\n${use}`);
  }
  return out;
};

export const exportSql = ({ since, feature }) => `select public.ai_training_candidates(${since ? `${sqlText(since.toISOString())}::timestamptz` : "null"}, ${sqlText(feature)});`;
export const KEEP_SQL = "select key || '|' || keep_for_training || '|' || mode from public.ai_features order by key;";

const stamp = (t) => t.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");

/** Writes the candidates per feature and the summary; returns the summary. */
export const writeExport = (dir, rows, { since = null, feature = null, at = new Date() } = {}) => {
  const byFeature = {};
  const files = {};
  for (const row of rows) {
    const s = (byFeature[row.feature] ??= { accepted: 0, edited: 0, rejected: 0, train: 0, negative: 0, needs_native_check: 0, skipped: {} });
    s[row.status] = (s[row.status] ?? 0) + 1;
    const { candidate, skip } = toCandidate(row);
    if (!candidate) {
      s.skipped[skip] = (s.skipped[skip] ?? 0) + 1;
      continue;
    }
    s[candidate.use]++;
    if (candidate.needs_native_check) s.needs_native_check++;
    (files[row.feature] ??= []).push(JSON.stringify(candidate));
  }
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, lines] of Object.entries(files)) fs.writeFileSync(path.join(dir, `${f}.jsonl`), `${lines.join("\n")}\n`);
  const summary = { exported_at: at.toISOString(), since: since ? since.toISOString() : null, feature, features: byFeature };
  fs.writeFileSync(path.join(dir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
};

export const summaryText = (summary, dir) => {
  const lines = Object.entries(summary.features).sort(([a], [b]) => a.localeCompare(b)).map(([f, s]) => {
    const skipped = Object.entries(s.skipped).map(([why, n]) => `${n} ${why}`).join(", ");
    return `  ${f.padEnd(22)} accepted ${String(s.accepted).padStart(4)}  edited ${String(s.edited).padStart(4)}  rejected ${String(s.rejected).padStart(4)}  -> train ${s.train}, negative ${s.negative}${s.needs_native_check ? `, ${s.needs_native_check} need a native speaker` : ""}${skipped ? ` (skipped: ${skipped})` : ""}`;
  });
  return lines.length
    ? `Training candidates${summary.since ? ` decided since ${summary.since.slice(0, 16).replace("T", " ")}` : ""}, in ${dir}:\n${lines.join("\n")}\n` +
        'Next: review each line (set "reviewed": true, and "native_checked": true once a native speaker read it), then\n' +
        `  node ai/finetune/make_data.mjs --real "${dir}"`
    : `No decided suggestions with their request kept${summary.since ? ` since ${summary.since.slice(0, 16).replace("T", " ")}` : ""}. ` +
        "Only features whose training data the owner keeps are exported (ai-export keep).";
};

/** ai-export [...] | keep [<feature> on|off]. */
export const aiExportCommand = (sys, flags = [], { now = new Date() } = {}) => {
  const { profile } = sys;
  if (!dbRunning(profile)) fail(`${profile.title} is not running. Start it first: ${profile.cli} start`);
  if (psql(profile, "select to_regprocedure('public.ai_training_candidates(timestamptz, text, integer)') is not null;", { rows: true }).trim() !== "t") {
    console.log("The AI training export is available after the next update.");
    return null;
  }
  if (flags[0] === "keep") {
    const [, feature, onOff, ...rest] = flags;
    if (feature !== undefined) {
      if (!/^[a-z_]{2,60}$/.test(feature) || !["on", "off"].includes(onOff) || rest.length) fail(`Use: ${profile.cli} ai-export keep <feature> on|off`);
      psql(profile, `select public.owner_set_ai_training(${sqlText(feature)}, ${onOff === "on"});`);
      console.log(onOff === "on"
        ? `${feature}: real usage is now kept as training data (the request as the model saw it, redacted, and people's final versions). Make sure the privacy notice covers it (DPDP).`
        : `${feature}: real usage is no longer kept as training data (what is kept already is deleted on schedule: 30 days unused, 180 days used).`);
      return null;
    }
    const rows = psql(profile, KEEP_SQL, { rows: true }).split(/\r?\n/).filter(Boolean).map((l) => l.split("|"));
    console.log(`Features that keep real usage as training data (the owner's switch: ${profile.cli} ai-export keep <feature> on|off):\n` +
      rows.map(([k, keep, mode]) => `  ${k.padEnd(22)} ${keep === "true" ? "kept" : "not kept"}${mode === "off" ? " (feature off)" : ""}`).join("\n"));
    return null;
  }
  const ask = parseExportFlags(flags, profile.cli);
  const root = path.join(profile.dirs.data, "ai-export");
  const lastFile = path.join(root, "last-export.json");
  if (!ask.since && !ask.all && fs.existsSync(lastFile)) {
    try {
      const last = JSON.parse(fs.readFileSync(lastFile, "utf8"));
      if (last.feature === ask.feature && last.exported_at) ask.since = new Date(last.exported_at);
    } catch {
      // No usable last export: everything kept.
    }
  }
  const out = psql(profile, exportSql(ask), { rows: true });
  const rows = out.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
  const dir = path.join(root, stamp(now));
  const summary = writeExport(dir, rows, { since: ask.since, feature: ask.feature, at: now });
  fs.writeFileSync(lastFile, `${JSON.stringify({ exported_at: now.toISOString(), feature: ask.feature, folder: dir }, null, 2)}\n`);
  console.log(summaryText(summary, dir));
  return { dir, summary };
};
