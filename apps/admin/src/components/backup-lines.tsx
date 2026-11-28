"use client";

import { type BackupLine, type BackupLineProduct, type BackupLines, type DefaultListSection, type PhotoVerdict } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";

import { useDialog } from "@/components/dialog";
import { EmptyState, Tag } from "@/components/page-head";
import { AiBadge, Button } from "@/components/ui";
import { defaultLists, describeError } from "@/lib/api";
import { type BackupProgress, downloadBackup } from "@/lib/backup-download";
import { BACKUP_LINES, type BackupScope, LINES, SECTION_SWITCH, VERDICT_WORDS, indiaDay, missingWords, ownPhotoUrl } from "@/lib/backup-lines";
import { env } from "@/lib/env";

// backuplines build (0129): Console > Default lists > Backup lines. One section's backup list in five
// lines by what each product still needs; each line opens to its batches (the one each product was
// parked in), each batch to its products. Nothing moves by itself: "Ready to go back to active" is a
// person's press of the existing Move back (default_list_unpark). Console 2 shows this page too.

const SECTIONS: DefaultListSection[] = ["dark_store", "godown", "retailer"];
const PAGE = 50;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** The ⌄ on each wide row: turns up when open. */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className={`h-5 w-5 shrink-0 text-primary-ink transition-transform ${open ? "rotate-180" : ""}`}>
      <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type Message = { text: string; tone: "success" | "danger" };

export function BackupLinesTab() {
  const qc = useQueryClient();
  const ask = useDialog();
  const [section, setSection] = useState<DefaultListSection>("dark_store");
  const lines = useQuery({ queryKey: ["backup-lines", section], queryFn: () => defaultLists.backupLines(section) });
  const [open, setOpen] = useState<Set<BackupLine>>(new Set());
  const [message, setMessage] = useState<Message | null>(null);
  const [download, setDownload] = useState<{ what: string; progress: BackupProgress | null } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["backup-lines"] });
    void qc.invalidateQueries({ queryKey: ["default-lists"] });
    void qc.invalidateQueries({ queryKey: ["default-list-items"] });
    void qc.invalidateQueries({ queryKey: ["default-list-batches"] });
  };
  const moveBack = useMutation({
    mutationFn: (p: BackupLineProduct) => defaultLists.moveBack(section, p.batch, [p.product_id]),
    onSuccess: (n, p) => {
      setMessage(n ? { text: `${p.name} ${p.size} is back on the active list.`, tone: "success" } : { text: `${p.name} could not move back: something it needs changed meanwhile. The list is up to date now.`, tone: "danger" });
      refresh();
    },
    onError: (e) => setMessage({ text: describeError(e), tone: "danger" }),
  });
  const judge = useMutation({
    mutationFn: ({ p, verdict, reason }: { p: BackupLineProduct; verdict: PhotoVerdict; reason?: string }) => defaultLists.judgePhotos([p.product_id], verdict, reason),
    onSuccess: (_n, v) => {
      setMessage({ text: `Saved: the photo of ${v.p.name} ${v.p.size} is ${v.verdict === "fit" ? "fit" : "not fit"} for the approvals.`, tone: "success" });
      void qc.invalidateQueries({ queryKey: ["backup-lines"] });
    },
    onError: (e) => setMessage({ text: describeError(e), tone: "danger" }),
  });

  const byLine = useMemo(() => {
    const out = new Map<BackupLine, BackupLineProduct[]>(LINES.map((l) => [l, []]));
    for (const p of lines.data?.products ?? []) out.get(p.line)?.push(p);
    return out;
  }, [lines.data]);

  const startDownload = async (scope: BackupScope, what: string) => {
    if (!lines.data || download) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setMessage(null);
    setDownload({ what, progress: null });
    try {
      const r = await downloadBackup({ data: lines.data, scope, apiUrl: env.supabaseUrl, signal: ctl.signal, onProgress: (progress) => setDownload({ what, progress }) });
      setMessage({
        text: `${r.file} is downloading: ${plural(r.products, "product")}, ${plural(r.photos, "photo")}${r.missed ? `. ${plural(r.missed, "photo")} could not be added (the Excel says which and why)` : ""}.`,
        tone: r.missed ? "danger" : "success",
      });
    } catch (e) {
      setMessage(ctl.signal.aborted ? { text: "Download cancelled.", tone: "danger" } : { text: e instanceof Error && e.message === "ZIP_TOO_BIG" ? "That is too much for one download. Download one line or one batch at a time." : describeError(e), tone: "danger" });
    } finally {
      abort.current = null;
      setDownload(null);
    }
  };

  const total = lines.data?.products.length ?? 0;
  const ready = (lines.data?.products ?? []).filter((p) => p.ready).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full bg-sunken p-1" role="tablist" aria-label="Which backup list">
          {SECTIONS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={section === s} disabled={!!download}
              onClick={() => { setSection(s); setOpen(new Set()); setMessage(null); }}
              className={`h-8 rounded-full px-4 text-sm font-bold transition ${section === s ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink"}`}>
              {SECTION_SWITCH[s]}
            </button>
          ))}
        </div>
        {total ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted">{plural(total, "product")} held back{ready ? <> · <strong className="text-primary-ink">{ready} ready to go back</strong></> : null}</span>
            <Button size="sm" variant="secondary" disabled={!!download} onClick={() => startDownload({ kind: "all" }, "all lines")}>Download all lines</Button>
          </div>
        ) : null}
      </div>

      {download ? (
        <div className="rounded-card border border-line bg-card p-3" role="status">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>
              Making the download of {download.what}:{" "}
              {download.progress && download.progress.total ? `photo ${download.progress.done.toLocaleString("en-IN")} of ${download.progress.total.toLocaleString("en-IN")}` : "getting ready"}…
            </span>
            <Button size="sm" variant="ghost" onClick={() => abort.current?.abort()}>Cancel</Button>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken">
            <div className="h-full bg-primary transition-all" style={{ width: `${download.progress?.total ? Math.round((100 * download.progress.done) / download.progress.total) : 0}%` }} />
          </div>
        </div>
      ) : null}

      {message ? (
        <div className={`flex items-start gap-2 rounded-card border p-3 text-sm ${message.tone === "success" ? "border-mint-ink bg-mint" : "border-danger bg-danger-tint"}`}>
          <p className="flex-1">{message.text}</p>
          <button type="button" className="text-xs underline" onClick={() => setMessage(null)}>Dismiss</button>
        </div>
      ) : null}

      {lines.isLoading ? (
        <div className="space-y-2">{LINES.map((l) => <div key={l} className="h-20 animate-pulse rounded-box bg-skeleton" />)}</div>
      ) : lines.isError ? (
        <EmptyState title="The backup lines did not load" hint={describeError(lines.error)} action={<Button size="sm" variant="secondary" onClick={() => lines.refetch()}>Try again</Button>} />
      ) : !total ? (
        <EmptyState title={`The ${SECTION_SWITCH[section]} backup list is empty`} hint="Nothing is held back from this active list right now. Products parked from the Lists tab show up here, sorted by what they need." />
      ) : (
        <div className="space-y-2">
          {LINES.map((l) => (
            <LineRow key={`${section}-${l}`} line={l} data={lines.data as BackupLines} products={byLine.get(l) ?? []} open={open.has(l)}
              onToggle={() => setOpen((o) => { const n = new Set(o); if (n.has(l)) n.delete(l); else n.add(l); return n; })}
              busy={!!download} onDownload={startDownload}
              moving={moveBack.isPending ? moveBack.variables?.product_id ?? null : null}
              // console2 build (p30): the Console's dialogs in place of the browser's confirm and prompt.
              onReady={async (p) => { if (await ask.confirm({ title: `Move ${p.name} ${p.size} back onto the ${SECTION_SWITCH[section]} active list?`, body: `${p.on_active ? "It is on the active list already: it keeps the backup list's price and offered setting. " : ""}Stores following the list get it at once (waiting for its first stock where they have none).`, confirmLabel: "Ready to go back to active" })) moveBack.mutate(p); }}
              judging={judge.isPending ? judge.variables?.p.product_id ?? null : null}
              onJudge={async (p, verdict) => {
                if (verdict === "fit") return judge.mutate({ p, verdict });
                const why = await ask.prompt({ title: `Why is the photo of ${p.name} not fit for the approvals?`, label: "Why (optional)", placeholder: "a watermark, blurred, a foreign pack…", optional: true, confirmLabel: "Not fit" });
                if (why !== null) judge.mutate({ p, verdict, reason: why.trim() || undefined });
              }} />
          ))}
        </div>
      )}
      {total ? (
        <p className="text-xs text-muted">
          Every product is in one line and one batch: the line follows the product as it is now (add its description and it moves by itself); the batch is the one it was parked in.
          Fix a product on its Products page (photo, description, details), then press &ldquo;Ready to go back to active&rdquo; here. The download is a ZIP with Summary.xlsx and each photo named by its line and batch (&ldquo;L4-B03 &hellip;&rdquo;), so a photo moved out of its folder still says where it belongs.
        </p>
      ) : null}
    </div>
  );
}

function LineRow({ line, data, products, open, onToggle, busy, onDownload, moving, onReady, judging, onJudge }: {
  line: BackupLine;
  data: BackupLines;
  products: BackupLineProduct[];
  open: boolean;
  onToggle: () => void;
  busy: boolean;
  onDownload: (scope: BackupScope, what: string) => void;
  moving: string | null;
  onReady: (p: BackupLineProduct) => void;
  judging: string | null;
  onJudge: (p: BackupLineProduct, verdict: PhotoVerdict) => void;
}) {
  const [openBatch, setOpenBatch] = useState<Set<number>>(new Set());
  const info = BACKUP_LINES[line];
  const ready = products.filter((p) => p.ready).length;
  // Its batches, newest first, each with its count in this line.
  const batches = useMemo(() => {
    const counts = new Map<number, number>();
    for (const p of products) counts.set(p.batch, (counts.get(p.batch) ?? 0) + 1);
    return data.batches.filter((b) => counts.has(b.number)).map((b) => ({ ...b, here: counts.get(b.number) ?? 0 }));
  }, [data.batches, products]);
  const empty = !products.length;
  return (
    <section className="rounded-box border border-line bg-card">
      <div className="flex items-center gap-3 p-4">
        <button type="button" onClick={onToggle} disabled={empty} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-4 text-left disabled:cursor-default">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-black ${empty ? "bg-sunken text-muted" : "bg-mint text-primary-ink"}`}>{line}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-card-title font-extrabold text-ink">Line {line} · {info.name}</span>
            <span className="block text-sm text-muted">{info.means}</span>
          </span>
          <span className="shrink-0 text-right">
            <span className={`block text-[22px] font-black leading-tight ${empty ? "text-muted" : "text-ink"}`}>{products.length.toLocaleString("en-IN")}</span>
            {ready ? <Tag tone="mint">{ready} ready</Tag> : <span className="block text-xs text-muted">{empty ? "nothing here" : products.length === 1 ? "product" : "products"}</span>}
          </span>
          {empty ? <span className="h-5 w-5 shrink-0" /> : <Chevron open={open} />}
        </button>
      </div>
      {open && !empty ? (
        <div className="border-t border-line px-4 pb-4 pt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">{plural(batches.length, "batch", "batches")} · open one to see its products</p>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onDownload({ kind: "line", line }, `Line ${line}`)}>
              {line === 1 ? "Download this line (Excel only)" : "Download this line"}
            </Button>
          </div>
          <div className="divide-y divide-line-soft rounded-card border border-line">
            {batches.map((b) => {
              const isOpen = openBatch.has(b.number);
              const of = isOpen ? products.filter((p) => p.batch === b.number) : [];
              const what = b.label.replace(/^Batch \d+\s*·?\s*/, "");
              return (
                <div key={b.number}>
                  <div className="flex items-center gap-3 px-3 py-2">
                    <button type="button" aria-expanded={isOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      onClick={() => setOpenBatch((o) => { const n = new Set(o); if (n.has(b.number)) n.delete(b.number); else n.add(b.number); return n; })}>
                      <span className="shrink-0 font-extrabold">Batch {pad2(b.number)}</span>
                      <span className="shrink-0 text-sm text-muted">{indiaDay(b.created_at)}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-muted">{what}</span>
                      <span className="shrink-0 text-sm font-bold">{plural(b.here, "product")}</span>
                      <Chevron open={isOpen} />
                    </button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => onDownload({ kind: "batch", line, batch: b.number }, `Line ${line}, Batch ${pad2(b.number)}`)}>Download</Button>
                  </div>
                  {isOpen ? <Products products={of} moving={moving} onReady={onReady} judging={judging} onJudge={onJudge} /> : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function Products({ products, moving, onReady, judging, onJudge }: {
  products: BackupLineProduct[];
  moving: string | null;
  onReady: (p: BackupLineProduct) => void;
  judging: string | null;
  onJudge: (p: BackupLineProduct, verdict: PhotoVerdict) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  return (
    <div className="border-t border-line-soft bg-page/60 px-3 py-2">
      <ul className="divide-y divide-line-soft">
        {products.slice(0, shown).map((p) => <ProductRow key={p.product_id} p={p} moving={moving === p.product_id} onReady={onReady} judging={judging === p.product_id} onJudge={onJudge} />)}
      </ul>
      {products.length > shown ? (
        <div className="pt-2 text-center">
          <Button size="sm" variant="ghost" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, products.length - shown)} more of {products.length - shown}</Button>
        </div>
      ) : null}
    </div>
  );
}

function ProductRow({ p, moving, onReady, judging, onJudge }: {
  p: BackupLineProduct;
  moving: boolean;
  onReady: (p: BackupLineProduct) => void;
  judging: boolean;
  onJudge: (p: BackupLineProduct, verdict: PhotoVerdict) => void;
}) {
  const [change, setChange] = useState(false);
  const needs = missingWords(p);
  // The photo sort was an AI's reading (a "not fit" batch label too): marked AI, a person decides.
  const fromAi = p.photo_source === "photo_sort" || p.photo_source === "batch_label";
  const canJudge = !!p.photo && (p.photo_source !== "person" || p.photo_verdict === "not_judged" || change);
  return (
    <li className="flex flex-wrap items-start gap-3 py-2">
      {p.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={ownPhotoUrl(p.photo, env.supabaseUrl) ?? p.photo} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-card border border-line bg-card object-contain" />
      ) : (
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-card bg-mint text-center text-[10px] font-bold text-primary-ink">No photo</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-ink">{p.name} <span className="font-semibold text-muted">· {p.size}</span></p>
        <p className="text-xs text-muted">{[p.brand, p.category, p.item_code].filter(Boolean).join(" · ")}</p>
        {p.photo ? (
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <Tag tone={p.photo_verdict === "fit" ? "mint" : p.photo_verdict === "not_fit" ? "danger" : "cream"}>Photo: {VERDICT_WORDS[p.photo_verdict ?? "not_judged"]}</Tag>
            {p.photo_reason ? <span className="text-muted">{p.photo_reason}</span> : null}
            {fromAi && p.photo_verdict !== "not_judged" ? <AiBadge note="the photo sort's reading: you decide" /> : null}
            {p.photo_source === "person" && p.photo_verdict !== "not_judged" ? <span className="text-muted">judged by a person</span> : null}
          </p>
        ) : null}
        <p className={`mt-1 text-xs ${p.ready ? "font-bold text-primary-ink" : "text-ink"}`}>
          {p.ready ? "Nothing missing" : <>Needs: {needs.join(", ")}</>}
          {p.on_active ? <span className="ml-1.5"><Tag tone="grey">also on the active list</Tag></span> : null}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
        {canJudge ? (
          <>
            <Button size="sm" variant={p.photo_verdict === "fit" ? "secondary" : "ghost"} loading={judging} onClick={() => onJudge(p, "fit")}>Photo is fit</Button>
            <Button size="sm" variant={p.photo_verdict === "not_fit" ? "secondary" : "ghost"} disabled={judging} onClick={() => onJudge(p, "not_fit")}>Not fit</Button>
          </>
        ) : p.photo ? (
          <Button size="sm" variant="ghost" onClick={() => setChange(true)}>Change the verdict</Button>
        ) : null}
        {p.ready ? <Button size="sm" loading={moving} onClick={() => onReady(p)}>Ready to go back to active</Button> : null}
      </div>
    </li>
  );
}


