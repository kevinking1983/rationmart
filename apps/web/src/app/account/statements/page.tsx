"use client";

import { defaultStatementMonth, statementFileName, statementMonthChoices, statementMonthLabel, statementProblem, type StatementFile } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Group, PageHead, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button } from "@/components/ui";
import { statementApi } from "@/lib/api";
import { word } from "@ration/shared/src/words";

/** "3 Nov" for 2026-11-03 (India dates as the invoices carry them). */
const day = (d: string): string => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/**
 * Account > Statements (statement build, 0193, point 154): a business's monthly statement. Pick a month; the
 * statement PDF (every tax invoice of the month with the totals), the same list for Excel (CSV) and all the month's
 * invoices in one PDF, handed to the browser to save; the website keeps nothing. A summary only: the invoices are
 * the tax documents.
 */
export default function StatementsPage() {
  const userId = useRequireLogin("/account/statements");
  const months = useQuery({ queryKey: ["statement-months", userId], queryFn: () => statementApi.months(), enabled: !!userId });
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? defaultStatementMonth(months.data);
  const statement = useQuery({ queryKey: ["statement", userId, month], queryFn: () => statementApi.get(month!), enabled: !!userId && !!month });
  const download = useMutation({
    mutationFn: async (file: StatementFile) => {
      const blob = await statementApi.file(month!, file);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = statementFileName(month!, months.data?.business?.name ?? statement.data?.business.name, file);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });
  const st = statement.data;
  const label = month ? statementMonthLabel(month) : "";

  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title={word("account.statements")} sub={word("account.statementsIntro")} back="/account" />
      {months.isPending && userId ? <Skeleton className="h-64" /> : months.isError ? (
        <p className="text-body text-danger-ink">
          {statementProblem(months.error) === "not_business" ? word("account.statementNotBusiness") : word("account.statementCouldNotLoad")}{" "}
          <button type="button" className="cursor-pointer font-bold underline" onClick={() => void months.refetch()}>{word("common.tryAgain")}</button>
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label={word("account.statements")}>
            {statementMonthChoices(months.data).map((m) => (
              <button key={m.month} type="button" aria-pressed={m.month === month} onClick={() => { setPicked(m.month); download.reset(); }}
                className={`cursor-pointer rounded-full border px-3 py-1.5 text-caption font-bold ${m.month === month ? "border-primary bg-mint text-primary-ink" : "border-line bg-card text-ink hover:bg-sunken"}`}>
                {m.month === months.data?.this_month ? word("account.statementSoFar", { month: statementMonthLabel(m.month) }) : statementMonthLabel(m.month)}
              </button>
            ))}
          </div>
          <section className="space-y-3 rounded-box border border-line bg-card p-4">
            <h2 className="text-card-title font-extrabold">{label}</h2>
            {statement.isPending && month ? <Skeleton className="h-24" /> : statement.isError || !st ? (
              <p className="text-caption text-danger-ink">{word("account.statementCouldNotLoad")}</p>
            ) : !st.invoices.length ? (
              <p className="text-caption text-muted">{word("account.statementNoInvoices", { month: label })}</p>
            ) : (
              <>
                <p className="text-body">{word("account.statementInvoicesTotal", { count: st.totals.invoices, total: formatInr(st.totals.total) })}</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(["statement", "csv", "invoices"] as StatementFile[]).map((f) => (
                    <Button key={f} variant="secondary" full loading={download.isPending && download.variables === f} disabled={download.isPending} onClick={() => download.mutate(f)}>
                      {f === "statement" ? word("account.statementPdf") : f === "csv" ? word("account.statementCsv") : word("account.statementAllInvoices")}
                    </Button>
                  ))}
                </div>
                {download.error ? <p className="text-caption text-danger-ink">{word("account.statementCouldNotMake")}</p> : null}
                <Group label={label}>
                  {st.invoices.map((i) => (
                    <li key={i.id} className="flex items-start gap-3 px-4 py-2.5 text-caption">
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold text-ink">{i.invoice_number}</span>
                        <span className="block text-muted">{day(i.invoice_date)} · {i.seller.trade_name ?? i.seller.legal_name} · {i.inter_state ? word("account.statementOtherState") : word("account.statementSameState")}</span>
                      </span>
                      <span className="shrink-0 font-bold text-ink">{formatInr(i.total)}</span>
                    </li>
                  ))}
                </Group>
              </>
            )}
            {st?.missing.length ? (
              <p className="text-caption text-muted">{word("account.statementMissing", { orders: st.missing.map((m) => `#${m.order_number}`).join(", ") })}</p>
            ) : null}
          </section>
          <p className="text-caption text-muted">{word("account.statementOnlyYou")}</p>
        </>
      )}
    </div>
  );
}
