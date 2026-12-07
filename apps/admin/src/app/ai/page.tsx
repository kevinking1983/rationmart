"use client";

import { AI_PROVIDER_LABEL, type AiFeature, type AiFeatureRow, type AiFeatureStats, type AiMode, type AiProvider, type AiProvidersStatus } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { EmptyState, LinkButton, NotForRole, PageHead, Tag } from "@/components/page-head";
import { AiBadge, Badge, Button, Card, Checkbox, Field, Select, Spinner, Table, fmtDate } from "@/components/ui";
import { SettingChanges } from "@/components/setting-changes";
import { ai, aiReports, describeError, ownerSettings, qk } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";
import { indiaDay } from "@ration/shared";

const MODE_LABEL: Record<AiMode, string> = { off: "Off", admins_only: "Admins only (testing)", on: "On for everyone it serves" };
const PROVIDERS: AiProvider[] = ["local", "gemini", "anthropic"];
// What each feature is good for on each provider (shown next to the route).
const ROUTE_HINT: Record<AiFeature, string> = {
  support_reply_draft: "The local model drafts the replies; the agent checks and edits every draft.",
  list_to_cart: "Typed lists: fixed rules first, AI only for lines they could not match. Photos need a provider that reads images (Gemini or Claude).",
  bill_reader: "Photos: needs a provider that reads images (Gemini or Claude).",
  ask_data: "Every figure is checked against the reports; if one is not found, the next provider is tried.",
  voice_order: "Customers' speech and typing. With no AI, fixed rules still read simple orders.",
  smart_search: "Typed requests. The normal search is used when this is off or fails.",
  photo_search: "Photos of products: needs a provider that reads images (Gemini or Claude). The photo is not kept.",
  admin_assistant: "The Business Console's assistant: the AI reads what was asked; every number in its summaries is checked against RATION's figures. Admins only while testing; On also lets store staff and support use it within their role. With no AI, fixed phrases still work.",
  admin_reorder: "Purchase orders the assistant suggests (from the reorder formula). Accept creates a draft purchase order as the person who accepts.",
  admin_pricing: "Price cuts near expiry and price changes the assistant suggests. Accept sets the price through Inventory's own action.",
  admin_documents: "Photos of delivery slips and supplier price lists: needs a provider that reads images (Gemini or Claude). A person checks every line before Accept.",
  support_triage: "A new ticket's category, urgency and queue for the agent; Accept sets them as the agent. With no AI, fixed rules suggest the urgency.",
  support_summary: "A short summary of a long thread for the agent; any number not in the conversation sends it to the next provider.",
  support_translate: "Customers' messages into English for the agent. Names and phone numbers are hidden before translating.",
  packer_assistant: "Packers' short commands (\"next\", \"done\", \"out of stock\"): fixed rules read most of them without any AI. Substitutes and stock checks come from RATION's data; the packer accepts each.",
  rider_assistant: "Riders' short commands (\"picked up\", \"mark delivered, cash\", \"customer not answering\"): fixed rules read most of them without any AI. Every action is confirmed on a card in the delivery app. The next stop and the call script are fixed sentences, never sent to an AI.",
  demand_forecast: "Runs in RATION's database every night (no outside provider, no cost). Off: reorder suggestions use the 28-day average. Reports > Forecast shows it with its accuracy.",
  delivery_time_estimate: "Runs in RATION's database every night. Admins only: the control room shows it. On: customers also see their order's estimate.",
  analytics_alerts: "Worked out in RATION's database when Reports > Alerts opens. Information only: nothing is blocked or changed. Customers' details stay on the admins' screen, never sent to an AI model.",
  price_sensitivity: "Worked out in RATION's database from past price changes. Shown beside the assistant's price-change suggestions as information.",
  photo_reading: "Runs on RATION's computer: the vision service reads each line of a list photo (open-source text reader, no cost), fixed rules match first and the local model only what they cannot. Needs VISION=on (vision status). Customers confirm every item; executives still build photo-order bills. English for now. Off or not running: list photos go to Shopping list to cart as before.",
  price_review: "No model runs in RATION: the owner researches the exported file in a chat and imports it. Each row becomes a price suggestion per store and item (Inventory > Prices), decided by an admin within the guard limits.",
  market_prices: "No model: the ai-assist function fetches the government's published retail (DCA) and mandi (Agmarknet, needs DATA_GOV_IN_API_KEY) rates for the store's price area. Unbranded items only; an admin decides each suggestion.",
  lens_search: "Runs on RATION's computer: a picture fingerprint of every catalogue photo (vision index), the customer's photo matched to the closest-looking products, the text on the pack putting the exact one first. Search results only; the photo is not kept. Off or not running: Find a product from a photo, as before.",
  shelf_guide: "Runs in RATION's database every Monday (no outside provider, no cost). Ops > Shelf guide: admins see the reasons and accept, change or reject each store's guide; store staff see only the accepted lists. On lets store staff see them; Admins only is for testing.",
  // notify build (0143).
  notify_suggest: "Console > Admin > Notifications > Add a topic: ideas for topics and sentences from the catalogue, the festivals and search totals (no customer's data). Each is checked against design guide section 8 and waits for an admin; Accept or Edit adds it under that admin. The AI never sends its own words.",
  login_code_advice: "Runs in RATION's database when Reports > Login codes opens (counts only, no phone numbers; no cost). Suggests a higher ceiling on real growth or warns of an attack-like pattern; the ceiling changes only when an admin accepts, through Settings.",
  // search build (0191).
  search_words: "Runs in RATION's database once a week (how often: Settings > Search, no outside provider, no cost). It reads the searches that found nothing (phone numbers, emails and addresses taken out first) and suggests the customer word each one means. Admins Accept, Edit or Reject each in Rules > Words; Accept adds the word as a person adding it would, under that admin.",
};
/** Models that run in RATION's database, or no model at all (prices): no provider route or model to choose. */
const IN_DATABASE = new Set<AiFeature>(["demand_forecast", "delivery_time_estimate", "analytics_alerts", "price_sensitivity", "shelf_guide", "price_review", "market_prices", "login_code_advice", "search_words"]);

/** Which providers the server has, from the AI service itself. */
function ProviderStatus({ status }: { status: AiProvidersStatus | undefined }) {
  if (!status) return null;
  const row = (ok: boolean, label: string, detail: string) => (
    <li className="flex items-start gap-2"><span className={ok ? "text-mint-ink" : "text-muted"}>{ok ? "●" : "○"}</span><span><b>{label}</b> · {detail}</span></li>
  );
  return (
    <Card title="Providers on the server">
      <ul className="space-y-1 text-sm">
        {row(status.local.configured && status.local.reachable, AI_PROVIDER_LABEL.local,
          !status.local.configured ? "not set up (OLLAMA_URL in the system's settings file)" : status.local.reachable ? `running; models: ${status.local.models.join(", ") || "none pulled yet"}${status.local.reads_photos ? "; reads photos" : ""}` : "set up but not reachable: is Ollama running on the server computer?")}
        {row(status.gemini.configured && !status.gemini.prices_missing, AI_PROVIDER_LABEL.gemini,
          !status.gemini.configured ? "not set up (GEMINI_API_KEY)" : status.gemini.prices_missing ? "not used: set its prices (GEMINI_PRICES), or free for the free tier" : `${status.gemini.paid_prices ? "paid key" : "free tier: for testing only, Google may use what is sent"}${status.gemini.models.length ? `; models: ${status.gemini.models.slice(0, 8).join(", ")}` : ""}`)}
        {row(status.anthropic.configured, AI_PROVIDER_LABEL.anthropic, status.anthropic.configured ? "set up" : "not set up (ANTHROPIC_API_KEY)")}
        {status.vision ? row(status.vision.configured && status.vision.reachable, "RATION's computer (vision service: reading photos, Lens)",
          !status.vision.configured ? "off (VISION=on in the system's settings file, after vision prepare)" : status.vision.reachable ? `running; ${status.vision.reader ?? "text reader"}; fingerprints ${status.vision.embedder ?? "image model"}` : "on but not answering: run vision status on the server computer") : null}
      </ul>
      <p className="mt-2 text-xs text-muted">Before real customers: features that see customer data (support tickets, shopping lists) must use the local model or a paid key, not the free Gemini tier.</p>
    </Card>
  );
}

/** The providers a feature tries, in order. */
function RouteEditor({ route, onChange, disabled }: { route: AiProvider[]; onChange: (r: AiProvider[]) => void; disabled: boolean }) {
  const off = PROVIDERS.filter((p) => !route.includes(p));
  const move = (i: number, d: -1 | 1) => {
    const next = [...route];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold">Tries, in this order</p>
      <ol className="space-y-1">
        {route.map((p, i) => (
          <li key={p} className="flex items-center gap-2 rounded-lg border border-line px-2 py-1 text-sm">
            <span className="w-4 text-muted">{i + 1}.</span>
            <span className="flex-1">{AI_PROVIDER_LABEL[p]}</span>
            <button type="button" disabled={disabled || i === 0} onClick={() => move(i, -1)} className="rounded-md border border-line px-1.5 text-primary-ink disabled:text-muted" aria-label={`Move ${AI_PROVIDER_LABEL[p]} up`}>↑</button>
            <button type="button" disabled={disabled || i === route.length - 1} onClick={() => move(i, 1)} className="rounded-md border border-line px-1.5 text-primary-ink disabled:text-muted" aria-label={`Move ${AI_PROVIDER_LABEL[p]} down`}>↓</button>
            <button type="button" disabled={disabled || route.length === 1} onClick={() => onChange(route.filter((x) => x !== p))} className="px-1 text-xs text-danger-ink disabled:text-muted">Remove</button>
          </li>
        ))}
        <li className="text-sm text-muted">then: people do it by hand</li>
      </ol>
      {off.length ? (
        <div className="flex flex-wrap gap-2">
          {off.map((p) => <Button key={p} type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onChange([...route, p])}>+ {AI_PROVIDER_LABEL[p]}</Button>)}
        </div>
      ) : null}
    </div>
  );
}

const STATUS_TONE: Record<string, string> = { pending: "open", accepted: "resolved", edited: "waiting_customer", rejected: "closed", failed: "cancelled", expired: "closed" };

const OTHER_MODEL = "__other__";

/**
 * A model chosen from the ones the provider reports (saved as soon as it is picked), or typed by
 * name with "Another name…" (saved with the card's Save button). Without a list it is a text box.
 */
function ModelPicker({ label, value, available, disabled, onPick, onType }: { label: string; value: string; available: string[]; disabled?: boolean; onPick: (model: string) => void; onType: (model: string) => void }) {
  const [typing, setTyping] = useState(false);
  if (!available.length || typing) return <Field label={label} value={value} onChange={(e) => onType(e.target.value)} placeholder="Model name" />;
  const choices = available.includes(value) || !value ? available : [value, ...available];
  return (
    <Select label={label} value={value} disabled={disabled} onChange={(e) => (e.target.value === OTHER_MODEL ? setTyping(true) : onPick(e.target.value))}>
      {choices.map((m) => (
        <option key={m} value={m}>
          {m}
          {available.includes(m) ? "" : " (not on the server)"}
        </option>
      ))}
      <option value={OTHER_MODEL}>Another name…</option>
    </Select>
  );
}

function FeatureCard({ f, stats, status, owner: isOwnerUser }: { f: AiFeatureRow; stats?: AiFeatureStats; status?: AiProvidersStatus; owner: boolean }) {
  const qc = useQueryClient();
  const [owner, setOwner] = useState(f.owner ?? "");
  const [budget, setBudget] = useState(String(f.monthly_budget_usd));
  const [notes, setNotes] = useState(f.notes ?? "");
  const [localModel, setLocalModel] = useState(f.local_model);
  const [geminiModel, setGeminiModel] = useState(f.gemini_model);
  // console build (r4): no model is chosen for Anthropic until someone types one here (0165 cleared the default).
  const [anthropicModel, setAnthropicModel] = useState(f.model ?? "");
  const [allowance, setAllowance] = useState(f.daily_allowance === null || f.daily_allowance === undefined ? "" : String(f.daily_allowance));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (patch: Parameters<typeof ai.updateFeature>[1]) => ai.updateFeature(f.key, patch),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ["ai-features"] });
      void qc.invalidateQueries({ queryKey: ["ai-modes"] });
    },
    onError: (e) => setError(describeError(e)),
  });
  // console build (r4): the owner's training-data switch (owner_set_ai_training, in the settings log under AI features).
  const training = useMutation({
    mutationFn: (on: boolean) => ai.setTraining(f.key, on),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ["ai-features"] });
    },
    onError: (e) => setError(describeError(e)),
  });
  const decided = stats ? stats.accepted + stats.edited + stats.rejected : 0;
  return (
    <Card title={f.name} actions={<Badge value={f.mode === "on" ? "resolved" : f.mode === "off" ? "closed" : "open"} label={MODE_LABEL[f.mode]} />}>
      <div className="space-y-3 text-sm">
        <p>{f.purpose}</p>
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted">Success measure</dt><dd>{f.success_measure}</dd>
          <dt className="text-muted">When off or failing</dt><dd>{f.fallback}</dd>
          <dt className="text-muted">By provider</dt>
          <dd>
            {stats && Object.keys(stats.by_provider ?? {}).length
              ? Object.entries(stats.by_provider).map(([p, v]) => `${AI_PROVIDER_LABEL[p as AiProvider] ?? p}: ${v!.suggestions} (${v!.decided ? Math.round((v!.used / v!.decided) * 100) : 0}% used)`).join(" · ")
              : "No suggestions yet"}
          </dd>
          <dt className="text-muted">Last 30 days</dt>
          <dd>
            {stats ? (
              <>
                {stats.suggestions} suggestions · {decided ? `${Math.round(((stats.accepted + stats.edited) / decided) * 100)}% used (${stats.accepted} as is, ${stats.edited} edited), ${stats.rejected} rejected` : "none decided yet"}
                {stats.failed ? ` · ${stats.failed} failed` : ""} · ${Number(stats.cost_usd).toFixed(2)}{stats.avg_latency_ms ? ` · ${(stats.avg_latency_ms / 1000).toFixed(1)} s average` : ""}
              </>
            ) : "No suggestions yet"}
          </dd>
          <dt className="text-muted">Last reviewed</dt><dd>{f.last_reviewed ?? "Never"}</dd>
        </dl>
        <div className="grid gap-3 sm:grid-cols-2">
          <Select label="Mode" value={f.mode} onChange={(e) => save.mutate({ mode: e.target.value as AiMode })}>
            {(Object.keys(MODE_LABEL) as AiMode[]).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
          </Select>
          <Field label="Owner (answerable for it)" value={owner} onChange={(e) => setOwner(e.target.value)} />
          <Field label="Monthly budget (US$)" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" />
          <Field label="Uses per person a day (empty: 30)" value={allowance} onChange={(e) => setAllowance(e.target.value.replace(/\D/g, ""))} inputMode="numeric" />
        </div>
        <p className="text-xs text-muted">Also at most 12 requests a minute per person, for every feature.</p>
        {IN_DATABASE.has(f.key) ? null : <div className="grid gap-3 md:grid-cols-2">
          <RouteEditor route={f.route} disabled={save.isPending} onChange={(route) => save.mutate({ route })} />
          <div className="space-y-2">
            <ModelPicker
              label="Local model (Ollama name)"
              value={localModel}
              available={status?.local.models ?? []}
              disabled={save.isPending}
              onPick={(m) => {
                setLocalModel(m);
                save.mutate({ local_model: m });
              }}
              onType={setLocalModel}
            />
            <ModelPicker
              label="Gemini model"
              value={geminiModel}
              available={status?.gemini.models ?? []}
              disabled={save.isPending}
              onPick={(m) => {
                setGeminiModel(m);
                save.mutate({ gemini_model: m });
              }}
              onType={setGeminiModel}
            />
            {f.route.includes("anthropic") ? (
              <Field label="Anthropic model (empty: Anthropic is skipped)" value={anthropicModel} onChange={(e) => setAnthropicModel(e.target.value)} placeholder="Model name, saved with Save" />
            ) : null}
          </div>
        </div>}
        <p className="text-xs text-muted">{ROUTE_HINT[f.key]}</p>
        <Field label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        {IN_DATABASE.has(f.key) ? null : (
          <div>
            <Checkbox
              label="Keep training data (the request as the model saw it, and the person's final version)"
              checked={Boolean(f.keep_for_training)}
              disabled={!isOwnerUser || training.isPending}
              onChange={(e) => training.mutate(e.target.checked)}
            />
            <p className="text-xs text-muted">{isOwnerUser ? "Only the owner switches this; each change is in the settings log. The privacy notice must cover it (DPDP)." : "Only the owner switches this."}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" loading={save.isPending} onClick={() => save.mutate({ owner, monthly_budget_usd: Number(budget) || 0, notes, local_model: localModel.trim(), gemini_model: geminiModel.trim(), model: anthropicModel.trim() || null, daily_allowance: allowance ? Math.min(5000, Math.max(1, Number(allowance))) : null })}>Save</Button>
          <Button size="sm" variant="ghost" onClick={() => save.mutate({ last_reviewed: indiaDay() })}>Mark reviewed today</Button>
        </div>
        {error ? <p className="text-danger-ink">{error}</p> : null}
      </div>
    </Card>
  );
}

/** The register of AI features: what each is for, who owns it, its mode, budget and results. */
export default function AiFeaturesPage() {
  const adminUser = isAdmin(useAuth((s) => s.profile));
  const [filter, setFilter] = useState<AiFeature | "">("");
  const features = useQuery({ queryKey: ["ai-features"], queryFn: ai.features, enabled: adminUser });
  const stats = useQuery({ queryKey: ["ai-stats"], queryFn: () => ai.stats(30), enabled: adminUser });
  // console build (r4): the training-data switch is the owner's (owner_set_ai_training); other admins see it read-only.
  const isOwner = useQuery({ queryKey: qk.isOwner, queryFn: ownerSettings.isOwner, enabled: adminUser });
  const recent = useQuery({ queryKey: ["ai-recent", filter], queryFn: () => ai.recent(filter || undefined, 50), enabled: adminUser });
  const status = useQuery({ queryKey: ["ai-status"], queryFn: ai.status, enabled: adminUser, staleTime: 60_000 });
  const reportsNew = useQuery({ queryKey: ["ai-reports", "new"], queryFn: () => aiReports.list("new", 300), enabled: adminUser });
  if (!adminUser) return <NotForRole crumbs={["Admin"]} title="AI features" />;
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Admin"]} title="AI features" sub={<p>
        Company rule: AI recommends and serves; people decide. Every AI output is a suggestion shown with an <AiBadge /> label, and a person accepts, edits or rejects it.
        The AI service has its own database role that can only read what it needs and record its suggestions. Every feature starts off. Use Admins only to test it first.
      </p>} actions={<>
        <LinkButton href="/ai/scorecard" variant="secondary">AI scorecard</LinkButton>
        <LinkButton href="/ai/reports" variant="secondary">AI reports{reportsNew.data?.counts.new ? <span className="ml-1.5"><Tag tone="danger">{reportsNew.data.counts.new} new</Tag></span> : null}</LinkButton>
      </>} />
      <p className="text-xs text-muted">AI scorecard: how each assistant serves people (tasks, accepted, time, rejections with a note). AI reports: answers customers reported.</p>
      <SettingChanges setting="ai_features" className="" />
      <ProviderStatus status={status.data} />
      {status.error ? <p className="text-sm text-muted">The AI service did not answer the status check; it may not be deployed yet.</p> : null}
      {features.error ? <p className="text-sm text-danger-ink">{describeError(features.error)}</p> : null}
      {features.isLoading ? <Spinner /> : (
        // console3 build (p30): every feature's card, two across on a wide window, each as tall as it needs.
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {(features.data ?? []).map((f) => <FeatureCard key={f.key} f={f} stats={stats.data?.find((s) => s.feature === f.key)} status={status.data} owner={isOwner.data === true} />)}
        </div>
      )}
      <Card title="Recent suggestions" actions={
        <Select aria-label="Feature" value={filter} onChange={(e) => setFilter(e.target.value as AiFeature | "")}>
          <option value="">All features</option>
          {(features.data ?? []).map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
        </Select>
      }>
        {recent.isLoading ? <Spinner /> : !recent.data?.length ? <EmptyState compact title="No suggestions yet." /> : (
          <Table head={["When", "Feature", "For", "Decision", "Answered by", "Cost", "Time"]}>
            {recent.data.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 text-xs">{fmtDate(r.created_at)}</td>
                <td className="px-3 py-2">{features.data?.find((f) => f.key === r.feature)?.name ?? r.feature}</td>
                <td className="px-3 py-2 text-xs">{r.subject_type ?? ""}</td>
                <td className="px-3 py-2"><Badge value={STATUS_TONE[r.status] ?? r.status} label={r.status} />{r.error ? <span className="ml-1 text-xs text-danger-ink" title={r.error}>{r.error.slice(0, 60)}</span> : null}</td>
                <td className="px-3 py-2 text-xs" title={r.attempts.map((a) => `${a.provider}: ${a.error}`).join("\n")}>
                  {r.provider ? AI_PROVIDER_LABEL[r.provider] : ""}{r.model ? ` · ${r.model}` : ""}{r.attempts.length ? ` (after ${r.attempts.length} other${r.attempts.length > 1 ? "s" : ""})` : ""}
                  {r.text_deleted_at ? <span className="block text-muted">text deleted after 30 days</span> : null}
                </td>
                <td className="px-3 py-2 text-xs">{r.cost_usd !== null ? `$${Number(r.cost_usd).toFixed(4)}` : ""}</td>
                <td className="px-3 py-2 text-xs">{r.latency_ms !== null ? `${(r.latency_ms / 1000).toFixed(1)} s` : ""}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
