"use client";

// search build (0191, review point 148): the AI's customer words for the searches that find nothing.
// Once every few days (Settings > Reports > AI words for searches), worked out in RATION's database as the AI role, which
// can only read the searches (personal details taken out first) and write its suggestions. Each suggestion is shown
// here marked AI with Accept / Edit / Reject: Accept and Edit add the word through admin_save_word, the same function
// the Customer words form uses, logged under the admin. Nothing is added by itself. Built once here, so Console 2 has it too.
import type { SearchWord, SearchWordSettings, SuggestedWord, WordSuggestion } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { AiSuggestion } from "@/components/ai";
import { SettingChanges } from "@/components/setting-changes";
import { Button, Card, Checkbox, Field, Select, Spinner, fmtDate } from "@/components/ui";
import { describeSearchQualityError, searchQuality } from "@/lib/api";

const LANG: Record<SearchWord["lang"], string> = { te: "Telugu", hi: "Hindi", en: "English" };
const MODE: Record<string, string> = { off: "Off", admins_only: "Admins only", on: "On" };
const DECIDED: Record<string, string> = { accepted: "Accepted", edited: "Edited, then added", rejected: "Rejected" };

export const WORD_SUGGESTIONS_KEY = ["search-word-suggestions"] as const;
const SETTINGS_KEY = ["search-word-settings"] as const;

function Suggestion({ s, onDone }: { s: WordSuggestion; onDone: () => void }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<SuggestedWord>(s.word ?? { term: s.query, lang: "en", means: "", show_as_name: false });
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const decide = useMutation({
    mutationFn: (action: "accept" | "edit" | "reject") => {
      if (action === "edit" && (!form.term.trim() || !form.means.trim())) throw new Error("Write the customer's word and the catalogue word it means.");
      return searchQuality.decide(s.id, action, action === "edit" ? { ...form, term: form.term.trim(), means: form.means.trim().toLowerCase() } : null, note.trim() || null);
    },
    onSuccess: () => { setError(null); onDone(); },
    onError: (e) => setError(e instanceof Error && !("code" in e) && !/^[A-Z_]+$/.test(e.message) ? e.message : describeSearchQualityError(e)),
  });
  return (
    <AiSuggestion
      title={`“${s.query}”: searched ${s.searches ?? "?"} times, found nothing`}
      note="Nothing is added until you accept it."
      actions={editing ? (
        <>
          <Button size="sm" loading={decide.isPending} onClick={() => decide.mutate("edit")}>Add this word</Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </>
      ) : (
        <>
          {s.word ? <Button size="sm" loading={decide.isPending && decide.variables === "accept"} onClick={() => decide.mutate("accept")}>Accept</Button> : null}
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
          <Button size="sm" variant="ghost" loading={decide.isPending && decide.variables === "reject"} onClick={() => decide.mutate("reject")}>Reject</Button>
        </>
      )}
    >
      {s.word ? (
        <p className="text-ink">Add <b>{s.word.term}</b> ({LANG[s.word.lang]}) meaning <b>{s.word.means}</b>.</p>
      ) : <p className="text-ink">No word is close enough to suggest.</p>}
      <p className="text-xs text-muted">Why: {s.why}</p>
      {editing ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_8rem_1fr_auto] sm:items-end">
          <Field label="Customer's word" value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} />
          <Select label="Language" value={form.lang} onChange={(e) => setForm({ ...form, lang: e.target.value as SearchWord["lang"] })}>
            {Object.entries(LANG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Field label="Means (catalogue word)" value={form.means} onChange={(e) => setForm({ ...form, means: e.target.value })} placeholder="toor dal" />
          <Checkbox label="Show as name" checked={form.show_as_name} onChange={(e) => setForm({ ...form, show_as_name: e.target.checked })} />
        </div>
      ) : null}
      <div className="max-w-md"><Field aria-label="Note (optional)" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      {error ? <p className="text-xs text-danger-ink">{error}</p> : null}
      <p className="text-[11px] text-muted">{s.service_version ? `Method ${s.service_version} · ` : ""}suggested {fmtDate(s.created_at)}</p>
    </AiSuggestion>
  );
}

/** Rules > Words: the AI's words waiting for a decision, and the last 30 days' decisions. */
export function WordSuggestionsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: WORD_SUGGESTIONS_KEY, queryFn: searchQuality.suggestions });
  const [showDecided, setShowDecided] = useState(false);
  const done = () => {
    void qc.invalidateQueries({ queryKey: WORD_SUGGESTIONS_KEY });
    void qc.invalidateQueries({ queryKey: ["search-words"] });
  };
  if (!q.data) return q.isLoading ? <Spinner /> : q.error ? <Card title="AI words for searches that find nothing"><p className="text-sm text-danger-ink">{describeSearchQualityError(q.error)}</p></Card> : null;
  const d = q.data;
  return (
    <Card title="AI words for searches that find nothing" actions={<Link href="/reports/search-quality" className="text-xs font-bold text-primary-ink hover:underline">Search quality ›</Link>}>
      <p className="mb-3 text-sm text-muted">
        Every {d.every_days === 1 ? "day" : `${d.every_days} days`} the AI reads the searches that found nothing (phone numbers, emails and addresses taken out first) and suggests the customer word each one means.
        Accept or Edit adds it to Customer words above, under your name; Reject keeps it out for 90 days.{" "}
        AI is <b>{MODE[d.mode] ?? d.mode}</b> (<Link href="/ai" className="font-bold text-primary-ink hover:underline">AI features</Link>){d.last_run ? `, last run ${fmtDate(d.last_run)}` : ", not run yet"}.
      </p>
      {d.waiting.length ? (
        <div className="space-y-3">{d.waiting.map((s) => <Suggestion key={s.id} s={s} onDone={done} />)}</div>
      ) : <p className="text-sm text-muted">No suggestions waiting.</p>}
      {d.decided.length ? (
        <div className="mt-3">
          <button className="text-xs font-bold text-primary-ink underline" onClick={() => setShowDecided(!showDecided)}>{showDecided ? "Hide" : "Show"} decided in the last 30 days ({d.decided.length})</button>
          {showDecided ? (
            <ul className="mt-2 divide-y divide-line-soft text-sm">
              {d.decided.map((r) => (
                <li key={r.id} className="py-1.5">
                  <b>{r.query}</b>: {DECIDED[r.status] ?? r.status}{r.word && r.status !== "rejected" ? <> as <b>{r.word.term}</b> = {r.word.means}</> : null}
                  <span className="text-xs text-muted"> · {r.decided_by ?? "an admin"}, {fmtDate(r.decided_at)}{r.note ? ` · ${r.note}` : ""}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

const FIELDS: { key: keyof Pick<SearchWordSettings, "every_days" | "look_back_days" | "top_searches" | "min_searches" | "min_closeness">; label: string; hint: string }[] = [
  { key: "every_days", label: "Run every (days)", hint: "1 to 60. 7 is once a week, at night." },
  { key: "look_back_days", label: "Searches from the last (days)", hint: "7 to 180." },
  { key: "top_searches", label: "Searches looked at each time", hint: "The most frequent ones that found nothing, 1 to 100." },
  { key: "min_searches", label: "Searched at least (times)", hint: "Fewer and the search is left out, 1 to 1000." },
  { key: "min_closeness", label: "Closeness to suggest a word (%)", hint: "How alike the search and the word must be, 10 to 95. Below it the AI suggests no word." },
];

/** Settings > Reports: how often the AI looks and which searches it reads. Logged as "AI words for searches that find nothing". */
export function SearchWordSettingsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: SETTINGS_KEY, queryFn: searchQuality.settings });
  const [typed, setTyped] = useState<Partial<Record<(typeof FIELDS)[number]["key"], string>>>({});
  const save = useMutation({
    mutationFn: () => searchQuality.saveSettings(Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, Number(String(v).trim())]))),
    onSuccess: (v) => {
      qc.setQueryData(SETTINGS_KEY, v);
      setTyped({});
      void qc.invalidateQueries({ queryKey: WORD_SUGGESTIONS_KEY });
    },
  });
  if (!q.data) return q.isLoading ? <Spinner /> : null;
  const s = q.data;
  return (
    <Card title="AI words for searches that find nothing">
      <p className="mb-3 text-xs text-muted">
        The AI suggests a customer word for the searches that find nothing most often. Each waits in{" "}
        <Link href="/rules" className="font-bold text-primary-ink hover:underline">Words, plan and freshness</Link> for an admin to accept, edit or reject.
        It starts Off: switch it on in <Link href="/ai" className="font-bold text-primary-ink hover:underline">AI features</Link> (now {MODE[s.mode] ?? s.mode}).
      </p>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <Field label={f.label} inputMode="numeric" value={typed[f.key] ?? String(s[f.key])} onChange={(e) => setTyped({ ...typed, [f.key]: e.target.value.replace(/\D/g, "") })} />
            <p className="mt-0.5 text-[11px] text-muted">{f.hint}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button disabled={!Object.keys(typed).length} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        {Object.keys(typed).length ? <Button variant="ghost" onClick={() => setTyped({})}>Cancel</Button> : null}
        {save.error ? <p className="text-xs text-danger-ink">{describeSearchQualityError(save.error)}</p> : null}
      </div>
      <SettingChanges setting="search_word_ai" />
    </Card>
  );
}
