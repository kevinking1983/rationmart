"use client";

import { businessProfileProblem, describeBusinessError, GSTIN_EXAMPLE, gstinValid, tidyGstin } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card, TextField } from "@/components/ui";
import { b2bApi, queryKeys } from "@/lib/api";
import { useBusinessProfile } from "@/lib/b2b";
import { useAuth } from "@/stores/auth";

/**
 * B2B: the buyer's business name and GSTIN (required), saved once and printed on every B2B order.
 * B2B shows its shops only once they are saved (0099); the GSTIN must pass its check character,
 * here and in the database.
 */
export function BusinessProfileCard({ footer, intro }: { footer?: string; intro?: string }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const business = useBusinessProfile();
  const saved = business.data;
  const [biz, setBiz] = useState({ name: "", gstin: "" });
  const save = useMutation({
    mutationFn: async () => {
      const name = biz.name.trim() || saved?.business_name || "";
      const problem = businessProfileProblem(name, biz.gstin);
      if (problem) throw new Error(problem);
      try {
        await b2bApi.saveBusinessProfile(userId, { business_name: name, gstin: tidyGstin(biz.gstin) });
      } catch (e) {
        throw new Error(describeBusinessError(e));
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.business(userId) });
      // The wholesale shops open with the saved GSTIN.
      await qc.invalidateQueries({ queryKey: ["retailers"] });
    },
  });

  return (
    <Card>
      <h2 className="text-card-title font-extrabold">Your business</h2>
      {saved && gstinValid(saved.gstin) ? (
        <p className="mt-1 text-body">{saved.business_name} · GSTIN {saved.gstin}</p>
      ) : business.isError ? (
        <p className="mt-1 text-body text-muted">
          Could not load your business details. Check your internet connection.{" "}
          <button type="button" className="text-primary-ink underline" onClick={() => void business.refetch()}>Try again</button>
        </p>
      ) : business.isSuccess ? (
        <>
          {intro ? <p className="mt-1 text-body text-muted">{intro}</p> : null}
          {saved?.gstin ? (
            <p className="mt-1 text-body">{saved.business_name}: your saved GSTIN {saved.gstin} does not look right. Enter it again.</p>
          ) : saved ? (
            <p className="mt-1 text-body">{saved.business_name}: add your GSTIN to order from shops.</p>
          ) : null}
          <form className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            {saved ? null : <TextField name="business_name" placeholder="Business name" aria-label="Business name" value={biz.name} onChange={(e) => setBiz({ ...biz, name: e.target.value })} maxLength={120} />}
            <TextField name="gstin" placeholder={`GSTIN, for example ${GSTIN_EXAMPLE}`} aria-label="GSTIN" value={biz.gstin} onChange={(e) => setBiz({ ...biz, gstin: e.target.value.toUpperCase() })} maxLength={20} autoComplete="off" />
            <Button type="submit" variant="secondary" loading={save.isPending}>Save</Button>
          </form>
          {save.error ? <p className="mt-1 text-body text-danger-ink" role="alert">{save.error instanceof Error ? save.error.message : "Could not save"}</p> : null}
          <p className="mt-1 text-caption text-muted">B2B orders are billed with GST, so the shop needs your GSTIN (15 letters and numbers, on your GST certificate).</p>
        </>
      ) : null}
      {footer ? <p className="mt-2 text-caption text-muted">{footer}</p> : null}
    </Card>
  );
}
