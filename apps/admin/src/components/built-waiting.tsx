"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";

import { Tag } from "@/components/page-head";
import { Card } from "@/components/ui";
import { needs, notThereYet, serverSetupKey, setupKey } from "@/lib/needs";
import { JOB_STATE_TEXT, setupCount } from "@/lib/needs-words";

/** One thing built and not running yet: what it is, what it does, and where it is turned on. */
function Row({ label, does, tag, href, link }: { label: ReactNode; does: string; tag?: ReactNode; href?: string; link?: string }) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm">
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{label}</span> {tag}
        <span className="block text-xs text-muted">{does}</span>
      </span>
      {href ? <Link href={href} className="shrink-0 font-bold text-primary-ink hover:underline">{link ?? "Turn it on"} ›</Link> : null}
    </li>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="text-xs font-extrabold uppercase tracking-wide text-muted">{title}</h3>
      <ul className="divide-y divide-line-soft">{children}</ul>
    </section>
  );
}

/**
 * Console home page, "Built, waiting for you" (needs build, 0178; review point 209), owner and admins: every
 * switch still Off for a ready feature, the AI features Off, the timed jobs that should run and do not, the
 * server's keys missing (only Present or Missing, never the value) and the server functions not deployed.
 * Each line says what it does and links to where it is turned on. It only shows: you press each switch on its
 * own page. Hidden when nothing is waiting. Console 2 the same.
 */
export function BuiltWaitingCard() {
  const setup = useQuery({ queryKey: setupKey, queryFn: needs.setup, staleTime: 5 * 60_000, retry: (n, e) => !notThereYet(e) && n < 2 });
  // The server's check asks every function once, so it is kept for 15 minutes.
  const server = useQuery({ queryKey: serverSetupKey, queryFn: needs.server, staleTime: 15 * 60_000, refetchOnWindowFocus: false, retry: false });
  const s = setup.data;
  const sv = server.data;
  if (!s && !sv) return null;
  if (!setupCount(s, sv) && !server.error) return null;
  const keys = (sv?.keys ?? []).filter((k) => k.waiting);
  const fns = (sv?.functions ?? []).filter((f) => f.deployed === false);
  return (
    <Card title="Built, waiting for you" sub="Built and tested, not running yet. It only shows: you turn each one on, on its own page.">
      <div className="space-y-4">
        {s?.switches.length ? (
          <Part title="Switched off">
            {s.switches.map((w) => <Row key={w.key} label={w.label} does={w.does} tag={<Tag tone="cream">Off</Tag>} href={w.href} />)}
          </Part>
        ) : null}
        {s?.ai_off.length ? (
          <Part title="AI features">
            <Row
              label={`${s.ai_off.length} AI feature${s.ai_off.length === 1 ? " is" : "s are"} off`}
              does={s.ai_off.map((f) => f.name).join(", ")}
              tag={<Tag tone="cream">Off</Tag>}
              href="/ai"
              link="AI features"
            />
          </Part>
        ) : null}
        {s && (!s.cron || s.jobs.length) ? (
          <Part title="Timed jobs">
            {!s.cron ? (
              <Row label="No timed jobs run on this database" does="pg_cron is not switched on, so refunds, reminders and the nightly work only run when started by hand. The runner sets the jobs up at every start once it is on." tag={<Tag tone="danger">Not running</Tag>} href="/settings#cloud-server" link="Cloud server" />
            ) : s.jobs.map((j) => (
              <Row key={j.name} label={j.label} does={`${j.does} (${j.name})`} tag={<Tag tone="danger">{JOB_STATE_TEXT[j.state]}</Tag>} href="/settings#cloud-server" link="Restart the server" />
            ))}
          </Part>
        ) : null}
        {fns.length ? (
          <Part title="Server functions not deployed">
            {fns.map((f) => <Row key={f.name} label={f.name} does={f.does} tag={<Tag tone="danger">Not deployed</Tag>} href="/settings#cloud-server" link="Cloud server" />)}
          </Part>
        ) : null}
        {keys.length ? (
          <Part title="Keys">
            {keys.map((k) => <Row key={k.name} label={k.label} does={`${k.does} Set ${k.name} in the server's settings (production.env).`} tag={<Tag tone="danger">Missing</Tag>} href="/settings#cloud-server" link="Cloud server" />)}
          </Part>
        ) : null}
        {server.error ? (
          <p className="text-xs text-muted">The server&apos;s check (setup-status) did not answer, so its keys and functions are not shown. It answers once the server runs this version.</p>
        ) : null}
      </div>
    </Card>
  );
}
