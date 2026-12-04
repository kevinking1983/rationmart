"use client";

import { errorMessage } from "@ration/api";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { supabase } from "@/lib/supabase";
import { isAdmin, useAuth } from "@/stores/auth";

import { SettingChanges } from "./setting-changes";
import { Button, Card, Field, Spinner, fmtDate } from "./ui";

// Settings > SMS messages (numbers build, migration 0111): each SMS RATION sends, with its exact text in
// DLT's format and the DLT template ID it was approved under. The system sends exactly this text (send-sms
// for the login code, notify-order for the others); a message without its template ID is not sent. A
// fixed setting the team controls (not AI). Built once here, so Console 2 has it too.

const db = supabase as unknown as SupabaseClient;
const key = ["sms-messages"] as const;

interface SmsMessage {
  kind: string;
  name: string;
  body: string;
  /** What each {#var#} is, in order. */
  variables: string[];
  dlt_template_id: string | null;
  updated_at: string;
  updated_by_name: string | null;
}

interface SmsMessages {
  sender_id: string | null;
  messages: SmsMessage[];
}

const rpc = async <T,>(fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

const smsApi = {
  get: () => rpc<SmsMessages>("admin_sms_messages"),
  saveMessage: (kind: string, body: string, templateId: string) =>
    rpc<SmsMessages>("admin_update_sms_message", { p_kind: kind, p_body: body, p_dlt_template_id: templateId }),
  saveSender: (sender: string) => rpc<SmsMessages>("admin_update_sms_sender", { p_sender_id: sender }),
};

const VAR = "{#var#}";

/** The database's check (core.sms_text_problem), so the box says what is wrong before saving. */
export const smsTextProblem = (body: string, variables: number): string | null => {
  const t = body.trim();
  if (!t) return "Write the message.";
  if (t.length > 500) return "Keep it to 500 characters.";
  if (!/^[ -~]+$/.test(t)) return "Use plain letters, digits and punctuation on one line (no ₹ or emoji: write Rs).";
  if (!t.includes("RationMart")) return "Every text needs the brand: RationMart.";
  const n = t.split(VAR).length - 1;
  if (n !== variables || /\{#|#\}/.test(t.split(VAR).join(""))) return `This message takes exactly ${variables} ${variables === 1 ? "variable" : "variables"}, written ${VAR}.`;
  if (/\{#var#\}[^A-Za-z0-9]*$/.test(t)) return "A variable cannot be last: end with words.";
  return null;
};

const ERRORS: Record<string, string> = {
  SMS_EMPTY: "Write the message.",
  SMS_TOO_LONG: "Keep it to 500 characters.",
  SMS_NOT_PLAIN: "Use plain letters, digits and punctuation on one line (no ₹ or emoji: write Rs).",
  SMS_NO_BRAND: "Every text needs the brand: RationMart.",
  SMS_VARIABLES: `The number of variables (${VAR}) is not right for this message.`,
  SMS_VARIABLE_LAST: "A variable cannot be last: end with words.",
  BAD_TEMPLATE_ID: "A DLT template ID is digits only (usually 19).",
  BAD_SENDER_ID: "The sender ID is the 6 capital letters DLT approved (the header).",
  FORBIDDEN: "Only admins can change these.",
};
const describe = (e: unknown) => {
  const m = errorMessage(e);
  return ERRORS[m] ?? m;
};

/** Settings > SMS messages. */
export function SmsMessagesCard() {
  const admin = isAdmin(useAuth((s) => s.profile));
  const q = useQuery({ queryKey: key, queryFn: smsApi.get, enabled: admin });
  if (!admin) return null;
  return (
    <Card title="SMS messages">
      <p className="mb-3 text-xs text-muted">
        Every SMS RATION sends, with its exact text in DLT&rsquo;s format: the brand RationMart in every text, at most 2 variables
        written {VAR}, none last, Service Implicit. Register each text on the DLT portal exactly as written here (copy it), then paste
        the template ID DLT gives you. The system sends exactly this text with the values filled in; a message with an empty template ID
        is not sent. Changing a text needs a new DLT approval, so its template ID is cleared. RATION&rsquo;s numbers are letters and
        digits only (RT26482910365571), as DLT needs.
      </p>
      {q.isLoading ? <Spinner /> : q.data ? <SmsForms v={q.data} /> : <p className="text-sm text-danger-ink">{describe(q.error)}</p>}
      <SettingChanges setting="sms_messages" />
    </Card>
  );
}

function SmsForms({ v }: { v: SmsMessages }) {
  return (
    <div className="space-y-5">
      <SenderForm key={v.sender_id ?? ""} sender={v.sender_id} />
      {v.messages.map((m) => <MessageForm key={`${m.kind}-${m.updated_at}`} m={m} />)}
    </div>
  );
}

function SenderForm({ sender }: { sender: string | null }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(sender ?? "");
  const save = useMutation({ mutationFn: () => smsApi.saveSender(value), onSuccess: (d) => qc.setQueryData(key, d) });
  const t = value.trim().toUpperCase();
  const error = t && !/^[A-Z]{6}$/.test(t) ? "6 capital letters, as DLT approved the header." : null;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-56">
        <Field label="Sender ID (DLT header)" value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} maxLength={6} placeholder="e.g. RTNMRT" error={error} />
      </div>
      <Button loading={save.isPending} disabled={!!error || t === (sender ?? "")} onClick={() => save.mutate()}>Save</Button>
      {save.error ? <span className="text-sm text-danger-ink">{describe(save.error)}</span> : null}
      {!sender ? <span className="text-xs text-muted">No sender ID yet: no SMS is sent.</span> : null}
    </div>
  );
}

function MessageForm({ m }: { m: SmsMessage }) {
  const qc = useQueryClient();
  const [body, setBody] = useState(m.body);
  const [templateId, setTemplateId] = useState(m.dlt_template_id ?? "");
  const [copied, setCopied] = useState(false);
  const save = useMutation({ mutationFn: () => smsApi.saveMessage(m.kind, body, templateId), onSuccess: (d) => qc.setQueryData(key, d) });
  const textChanged = body.trim() !== m.body;
  const id = templateId.replace(/\s/g, "");
  const textError = smsTextProblem(body, m.variables.length);
  const idError = id && !/^[0-9]{12,25}$/.test(id) ? "Digits only (DLT template IDs are usually 19 digits)." : null;
  const changed = textChanged || id !== (m.dlt_template_id ?? "");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(m.body);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="space-y-2 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">{m.name}</h3>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${m.dlt_template_id ? "bg-mint text-mint-ink" : "bg-sunken text-muted"}`}>
          {m.dlt_template_id ? "Sent" : "Not sent: no template ID yet"}
        </span>
      </div>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Text (as registered on DLT)</span>
        <textarea
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            // A new text needs a new approval: the old template ID no longer fits it.
            if (e.target.value.trim() !== m.body && templateId === (m.dlt_template_id ?? "")) setTemplateId("");
          }}
          rows={3}
          className={`w-full rounded-lg border bg-card px-3 py-2 font-mono text-sm outline-none focus:border-primary-ink focus:ring-1 focus:ring-primary-ink ${textError ? "border-danger" : "border-line"}`}
        />
        {textError ? <span className="text-xs text-danger-ink">{textError}</span> : null}
      </label>
      <p className="text-xs text-muted">
        {/* customer build (0166): the waitlist texts have none. */}
        {m.variables.length ? `Variables, in order: ${m.variables.map((x, i) => `${i + 1}. ${x}`).join("; ")}.` : "No variables: the same text for everyone."}
        {textChanged && m.dlt_template_id ? " A changed text needs a new DLT approval: paste its new template ID." : ""}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-72">
          <Field label="DLT template ID" value={templateId} onChange={(e) => setTemplateId(e.target.value)} inputMode="numeric" placeholder="Empty until DLT approves" error={idError} />
        </div>
        <Button loading={save.isPending} disabled={!changed || !!textError || !!idError} onClick={() => save.mutate()}>Save</Button>
        <Button variant="ghost" onClick={copy}>{copied ? "Copied" : "Copy text"}</Button>
        {save.error ? <span className="text-sm text-danger-ink">{describe(save.error)}</span> : null}
      </div>
      {m.updated_by_name ? <p className="text-xs text-muted">Last changed by {m.updated_by_name}, {fmtDate(m.updated_at)}</p> : null}
    </div>
  );
}
