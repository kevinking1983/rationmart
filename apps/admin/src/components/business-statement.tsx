"use client";

import {
  defaultStatementMonth, describeStatementError, statementFileName, statementMonthChoices, statementMonthLabel, statementPaidWords, statementProblem, type StatementFile,
} from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Button, Card, Select, Spinner, Table } from "@/components/ui";
import { statements } from "@/lib/api";

const FILES: [StatementFile, string][] = [["statement", "⤓ Statement (PDF)"], ["csv", "⤓ List for Excel (CSV)"], ["invoices", "⤓ All invoices (one PDF)"]];

/** "3 Nov 2026" for 2026-11-03. */
const day = (d: string): string => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * Statements on a business's page (statement build, 0193, point 154): the same monthly statement the business has in
 * Account > Statements. Pick a month; every tax invoice of the month (number, date, seller, taxable value, CGST, SGST,
 * IGST, total, how paid) with the totals, and the three files: the statement PDF, the list for Excel and all the
 * month's invoices in one PDF (the Edge Function tax-invoice makes them). Admins and support; not there for a person
 * without business details or Business orders. Console 1 and Console 2 alike; the invoices are listed as they were
 * issued, Console 2's own and pushed orders included (their numbers are To-discuss #80).
 */
export function BusinessStatementCard({ userId }: { userId: string }) {
  const months = useQuery({ queryKey: ["statement-months", userId], queryFn: () => statements.months(userId), retry: false });
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? defaultStatementMonth(months.data);
  const st = useQuery({ queryKey: ["statement", userId, month], queryFn: () => statements.get(month!, userId), enabled: !!month && !!months.data });
  const download = useMutation({
    mutationFn: async (file: StatementFile) => {
      const blob = await statements.file(month!, file, userId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = statementFileName(month!, months.data?.business?.name ?? st.data?.business.name, file);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });

  // A person who is not a business: no card.
  if (months.error && statementProblem(months.error) === "not_business") return null;
  if (months.isLoading) return <Card title="Statements"><Spinner /></Card>;
  if (months.error || !months.data) return <Card title="Statements"><p className="text-sm text-danger-ink">{describeStatementError(months.error)}</p></Card>;
  const s = st.data;
  const t = s?.totals;

  return (
    <Card
      title="Statements"
      sub="Each month's GST tax invoices with the totals, as the business sees them in Account > Statements. A summary only: the invoices are the tax documents."
      actions={
        <Select aria-label="Month" value={month ?? ""} onChange={(e) => { setPicked(e.target.value); download.reset(); }}>
          {statementMonthChoices(months.data).map((m) => (
            <option key={m.month} value={m.month}>{statementMonthLabel(m.month)}{m.month === months.data.this_month ? " (so far)" : ""} · {m.invoices} {m.invoices === 1 ? "invoice" : "invoices"}</option>
          ))}
        </Select>
      }
    >
      {st.isLoading ? <Spinner /> : st.error || !s || !t ? <p className="text-sm text-danger-ink">{describeStatementError(st.error)}</p> : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {FILES.map(([f, label]) => (
              <Button key={f} size="sm" variant="secondary" disabled={!s.invoices.length || download.isPending} loading={download.isPending && download.variables === f} onClick={() => download.mutate(f)}>{label}</Button>
            ))}
            {download.error ? <span className="text-sm text-danger-ink">{describeStatementError(download.error)}</span> : null}
          </div>
          {s.invoices.length ? (
            <Table head={["Invoice", "Date", "Seller", "Taxable", "CGST", "SGST", "IGST", "Total", "How paid"]}>
              {s.invoices.map((i) => (
                <tr key={i.id}>
                  <td className="px-3 py-2"><span className="font-bold">{i.invoice_number}</span><Link href={`/orders/${i.order_id}`} className="block text-xs text-primary-ink">#{i.order_number}</Link></td>
                  <td className="px-3 py-2 text-muted">{day(i.invoice_date)}</td>
                  <td className="px-3 py-2">{i.seller.legal_name ?? i.seller.trade_name}<span className="block text-xs text-muted">{i.seller.gstin}</span></td>
                  <td className="px-3 py-2">{formatInr(i.taxable)}</td>
                  <td className="px-3 py-2">{formatInr(i.cgst)}</td>
                  <td className="px-3 py-2">{formatInr(i.sgst)}</td>
                  <td className="px-3 py-2">{formatInr(i.igst)}</td>
                  <td className="px-3 py-2 font-semibold">{formatInr(i.total)}</td>
                  <td className="px-3 py-2 text-muted">{statementPaidWords(i.paid, s.made_on)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className="px-3 py-2" colSpan={3}>Total: {t.invoices} {t.invoices === 1 ? "invoice" : "invoices"} ({t.same_state} within the state, {t.other_state} between states)</td>
                <td className="px-3 py-2">{formatInr(t.taxable)}</td>
                <td className="px-3 py-2">{formatInr(t.cgst)}</td>
                <td className="px-3 py-2">{formatInr(t.sgst)}</td>
                <td className="px-3 py-2">{formatInr(t.igst)}</td>
                <td className="px-3 py-2">{formatInr(t.total)}</td>
                <td />
              </tr>
            </Table>
          ) : <p className="text-sm text-muted">No tax invoices in {s.month_label}.</p>}
          {s.by_seller.length > 1 ? (
            <p className="text-xs text-muted">By seller: {s.by_seller.map((b) => `${b.legal_name ?? b.trade_name} (${b.gstin}) ${b.invoices} · ${formatInr(b.total)}`).join("; ")}</p>
          ) : null}
          {s.missing.length ? (
            <p className="text-xs text-muted">
              Delivered without a tax invoice (the shop has no GSTIN yet):{" "}
              {s.missing.map((m, k) => <span key={m.order_id}>{k ? ", " : ""}<Link href={`/orders/${m.order_id}`} className="text-primary-ink">#{m.order_number}</Link></span>)}
            </p>
          ) : null}
        </div>
      )}
    </Card>
  );
}
