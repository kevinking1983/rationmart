"use client";

import { FAILED_GOODS_LABEL, FAILED_REASON_LABEL, type Approval, type FailedGoods, type FailedReason, type Ticket } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import Image from "next/image";

import { desk, qk, supportApi } from "@/lib/api";

import { Spinner } from "./ui";

export const SOURCE_LABEL: Record<Ticket["source"], string> = { app: "App", web: "Website", phone: "Phone", whatsapp: "WhatsApp", email: "Email" };
export const PRIORITY_LABEL: Record<Ticket["priority"], string> = { normal: "Normal", high: "High", urgent: "Urgent" };
export const DESTINATION_LABEL: Record<string, string> = { wallet: "RATION wallet", original: "Original payment method", manual: "Manual transfer (bank/UPI)", coupon: "Coupon (one use, 90 days)" };

/** What a request asks for, in a line (refunds show their amount and destination). */
export const requestSummary = (a: Pick<Approval, "kind" | "details" | "destination">): string => {
  const d = a.details;
  switch (a.kind) {
    case "failed_delivery":
      return `Failed delivery · ${FAILED_REASON_LABEL[d.reason as FailedReason] ?? d.reason} · goods ${(FAILED_GOODS_LABEL[d.goods as FailedGoods] ?? d.goods ?? "").toLowerCase()}${d.order_number ? ` · #${d.order_number}` : ""}`;
    case "missing_items":
      return `Missing items · ${(d.lines ?? []).map((l) => `${l.quantity} × ${l.name}`).join(", ")} · refund to ${DESTINATION_LABEL[a.destination ?? ""] ?? a.destination}`;
    case "stock_left":
      return `Stock left · ${d.product}: counted ${d.counted}, register showed ${d.seen} (${(d.change ?? 0) > 0 ? "found +" : "lost "}${d.change})`;
    default:
      return DESTINATION_LABEL[a.destination ?? ""] ?? a.destination ?? "";
  }
};

export const textarea = "w-full rounded-lg border border-border bg-surface p-2 text-sm outline-none focus:border-primary";

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** "12 min", "5 h" or "3 d" since `iso`. */
export const age = (iso: string, at: number) => {
  const min = Math.max(0, Math.floor((at - new Date(iso).getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / 1440)} d`;
};

/** Playbooks (categories) and agents change rarely; every support page shares one copy. */
export function useDeskRefs() {
  // All topics (customer and store), so any ticket's category has its title.
  const playbooks = useQuery({ queryKey: qk.supportPlaybooks, queryFn: () => supportApi.playbooks("all"), staleTime: 10 * 60_000 });
  const agents = useQuery({ queryKey: qk.supportAgents, queryFn: desk.agents, staleTime: 5 * 60_000 });
  const playbookTitle = (category: string) => playbooks.data?.find((p) => p.category === category)?.title ?? category;
  const agentName = (id: string | null | undefined) => {
    const a = agents.data?.find((x) => x.id === id);
    return a ? (a.full_name ?? a.phone ?? "Agent") : null;
  };
  return { playbooks, agents, playbookTitle, agentName };
}

/** A ticket photo as a thumbnail through a short-lived signed link; opens full size. */
export function TicketPhoto({ path }: { path: string }) {
  const url = useQuery({ queryKey: qk.photoUrl(path), queryFn: () => desk.photoUrl(path), staleTime: 45 * 60_000 });
  if (url.isLoading) return <div className="grid h-24 w-24 place-items-center rounded-lg bg-surface-muted"><Spinner /></div>;
  if (!url.data) return <div className="grid h-24 w-24 place-items-center rounded-lg bg-surface-muted p-1 text-center text-xs text-muted">Could not load</div>;
  return (
    <a href={url.data} target="_blank" rel="noreferrer" title="Open full size">
      <Image src={url.data} alt="Attachment" width={96} height={96} className="h-24 w-24 rounded-lg border border-border bg-surface-muted object-cover" unoptimized />
    </a>
  );
}
