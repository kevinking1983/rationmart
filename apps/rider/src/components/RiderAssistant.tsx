import Ionicons from "@expo/vector-icons/Ionicons";
import {
  LANGUAGE_CHOICE_SHOWN, OFFERED_LANGUAGES, assistantLanguage, customerLangFor, describeOpsError, opsPhrases, spokenRupees, type AssistantLang, type CommandResult, type Order,
  type RiderRead,
} from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Button, Card, Typography } from "@/components/ui";
import { aiApi, opsApi } from "@/lib/api";
import { useOpsLang } from "@/lib/assistant";
import { openUrl } from "@/lib/maps";
import { telUrl } from "@/lib/phone";
import { askMicrophone, canListen, listen, speak, stopSpeaking } from "@/lib/speech";
import { makeStyles, useTheme } from "@/lib/theme";

import { ReportAi } from "./ReportAi";

/**
 * The rider assistant on the order screen (AI feature rider_assistant, migration 0058). Company rule
 * (CLAUDE.md): AI recommends and serves; the rider decides.
 *
 * The rider says or types a command; fixed rules read it (the AI only when they are not sure, and it
 * hears only the words). Anything that changes the order shows a card first, and Yes runs the app's
 * own step (rider_advance_order, rider_complete_delivery) as the rider. The next stop, today's cash
 * and the call script are RATION's data in fixed sentences per language: no address or phone number
 * reaches an AI.
 */

type CollectedVia = "cash" | "upi";
export interface RiderActions {
  pickedUp: () => void;
  startDelivery: () => void;
  deliver: (via?: CollectedVia) => void;
  call: () => void;
  navigate: () => void;
  /** At the door (0073): Arrived, within the radius of the pin. */
  arrived?: () => void;
}

type Pending =
  | { kind: "picked_up" | "start_delivery" | "call_customer" | "arrived"; rec: string | null; title: string }
  | { kind: "delivered"; rec: string | null; title: string; via: CollectedVia | null };

const HELP = 'Say "picked up", "on my way", "reached", "mark delivered, cash", "customer not answering", "next stop" or "cash today".';

export function RiderAssistant({ order, collect, phone, actions }: { order: Order; collect: number; phone: string | null; actions: RiderActions }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const { lang, load } = useOpsLang();
  useEffect(() => void load(), [load]);
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [mic] = useState(canListen);
  const [said, setSaid] = useState<{ text: string; read: CommandResult<RiderRead> } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [notAnswering, setNotAnswering] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = useRef<string>("");
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => { stop.current?.(); void stopSpeaking(); }, []);

  const p = opsPhrases(lang);
  const locale = assistantLanguage(lang).locale;
  const say = (sentence: string) => {
    last.current = sentence;
    setMessage(sentence);
    void speak(sentence, locale);
  };
  const decide = (rec: string | null, status: "accepted" | "rejected", applied?: Record<string, unknown>, note?: string) => {
    if (rec) void aiApi.decide(rec, status, note, applied).catch(() => undefined);
  };
  const stopSentence = async () => {
    const s = await opsApi.rider.nextStop(order.id);
    return s ? p.nextStop({ order: s.order_number, area: s.area, items: s.items, cash: s.cash_to_collect > 0 ? spokenRupees(s.cash_to_collect) : null, note: s.note }) : p.noStop;
  };
  const cashSentence = async () => {
    const c = await opsApi.rider.cashToday();
    return p.cash({ cash: spokenRupees(c.collected_cash), upi: spokenRupees(c.collected_upi), toCollect: spokenRupees(c.to_collect), inHand: spokenRupees(c.cash_in_hand) });
  };

  const command = useMutation({
    mutationFn: (t: string) => opsApi.rider.command(t, lang, order.id, true),
    onSuccess: async (read, t) => {
      setError(null);
      setSaid({ text: t, read });
      const rec = read.recommendation_id;
      const o = read.output;
      const s = order.status;
      const unavailable = () => {
        decide(rec, "rejected", undefined, `not available at ${s}`);
        say(`That step is not available now (${s.replace(/_/g, " ")}).`);
      };
      switch (o.intent) {
        case "picked_up":
          if (s !== "ready") return unavailable();
          setPending({ kind: "picked_up", rec, title: `Mark order #${order.order_number} picked up?` });
          return say(p.confirm);
        case "start_delivery":
          if (s !== "picked_up") return unavailable();
          setPending({ kind: "start_delivery", rec, title: "Start the delivery?" });
          return say(p.confirm);
        case "reached":
          // At the door: nothing changes. Picked up but not started: start the delivery (a card). At the store: pick up when ready.
          if (s === "picked_up") {
            setPending({ kind: "start_delivery", rec, title: "You have reached the customer: mark the order out for delivery?" });
            return say(p.confirm);
          }
          if (s === "ready") {
            setPending({ kind: "picked_up", rec, title: `At the store: mark order #${order.order_number} picked up?` });
            return say(p.confirm);
          }
          if (s === "out_for_delivery" && actions.arrived) {
            setPending({ kind: "arrived", rec, title: "Mark that you have arrived at the customer's address?" });
            return say(collect > 0 ? `${spokenRupees(collect)}. ${p.confirm}` : p.confirm);
          }
          decide(rec, "accepted");
          return say(s === "out_for_delivery" ? (collect > 0 ? `${spokenRupees(collect)}. ${p.confirm}` : p.confirm) : "The order is still being packed.");
        case "delivered":
          if (s !== "out_for_delivery") return unavailable();
          setPending({ kind: "delivered", rec, title: collect > 0 ? `Delivered? Collect ${spokenRupees(collect)}: how did the customer pay?` : "Delivered to the customer?", via: o.slots.collected_via });
          return say(p.confirm);
        case "not_answering":
          decide(rec, "accepted");
          setNotAnswering(true);
          return say(p.callScript(order.order_number));
        case "next_stop":
          decide(rec, "accepted");
          return say(await stopSentence());
        case "cash_today":
          decide(rec, "accepted");
          return say(await cashSentence());
        case "call_customer":
          if (!phone) return unavailable();
          setPending({ kind: "call_customer", rec, title: "Call the customer?" });
          return say(p.confirm);
        case "navigate":
          decide(rec, "accepted");
          return actions.navigate();
        case "repeat":
          decide(rec, "accepted");
          return say(last.current || HELP);
        case "help":
          decide(rec, "accepted");
          return setMessage(HELP);
        default:
          decide(rec, "rejected", undefined, "not understood");
          setMessage(HELP);
          return void speak(p.notUnderstood, locale);
      }
    },
    onError: (e) => setError(describeOpsError(e)),
  });
  const send = (t: string) => {
    if (!t.trim()) return;
    setText("");
    command.mutate(t.trim());
  };
  const toggleMic = async () => {
    if (listening) {
      stop.current?.();
      setListening(false);
      return;
    }
    // Asked kindly: why first, Android's popup after Allow, "Open settings" when Android blocked it.
    const allowed = await askMicrophone();
    if (allowed !== "granted") {
      if (allowed === "denied" || allowed === "blocked") setError("Without the microphone, type the command or use the buttons. Tap the microphone to allow it.");
      return;
    }
    void stopSpeaking();
    setListening(true);
    stop.current = listen({
      locale,
      onText: (t, final) => {
        setText(t);
        if (final) {
          stop.current?.();
          setListening(false);
          send(t);
        }
      },
      onEnd: () => setListening(false),
      onError: () => {
        setListening(false);
        setError("The microphone did not work. Type the command, or use the buttons.");
      },
    });
  };

  // Yes on a card: the app's own step, as the rider.
  const confirm = (via?: CollectedVia) => {
    if (!pending) return;
    const pnd = pending;
    setPending(null);
    if (pnd.kind === "picked_up") actions.pickedUp();
    else if (pnd.kind === "start_delivery") actions.startDelivery();
    else if (pnd.kind === "call_customer") actions.call();
    else if (pnd.kind === "arrived") actions.arrived?.();
    const paid = pnd.kind === "delivered" && collect > 0 ? via ?? pnd.via ?? undefined : undefined;
    if (pnd.kind === "delivered") actions.deliver(paid);
    decide(pnd.rec, "accepted", { step: pnd.kind, ...(paid ? { collected_via: paid } : {}) });
  };
  const cancel = () => {
    if (pending) decide(pending.rec, "rejected", undefined, "cancelled by the rider");
    setPending(null);
  };

  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <Typography variant="eyebrow" style={{ flex: 1 }}>ASSISTANT</Typography>
        <Typography variant="caption" tone="muted">{assistantLanguage(lang).native}</Typography>
      </View>
      <View style={styles.row}>
        <TextInput value={text} onChangeText={setText} onSubmitEditing={() => send(text)} placeholder="Say or type a command" placeholderTextColor={c.muted} style={styles.input} accessibilityLabel="Command" returnKeyType="send" />
        {mic ? (
          <Pressable onPress={() => void toggleMic()} style={[styles.mic, listening && styles.micOn]} accessibilityRole="button" accessibilityLabel={listening ? "Stop listening" : "Speak a command"}>
            <Ionicons name={listening ? "stop" : "mic"} size={22} color={listening ? c.onPrimary : c.primaryInk} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.row}>
        <Button title="Next stop" size="sm" variant="secondary" onPress={() => void stopSentence().then(say, (e: unknown) => setError(describeOpsError(e)))} style={{ flex: 1 }} />
        <Button title="Cash today" size="sm" variant="secondary" onPress={() => void cashSentence().then(say, (e: unknown) => setError(describeOpsError(e)))} style={{ flex: 1 }} />
        {order.status === "out_for_delivery" || order.status === "picked_up" ? <Button title="Not answering" size="sm" variant="secondary" onPress={() => setNotAnswering(true)} style={{ flex: 1 }} /> : null}
      </View>
      {said ? (
        <Typography variant="caption" tone="muted">
          Heard “{said.text}” → {said.read.output.by === "ai" ? "AI read" : "read"}: {said.read.output.intent.replace(/_/g, " ")}{said.read.output.ai_unavailable ? " (no AI answered: use the buttons)" : ""}
        </Typography>
      ) : null}
      {message ? <Typography variant="label">{message}</Typography> : null}
      {pending ? (
        <View style={styles.confirm} accessibilityLiveRegion="polite">
          {said?.read.output.by === "ai" ? (
            <>
              <View style={styles.aiRow}>
                <Typography variant="eyebrow" tone="onGold" style={styles.aiTag}>AI</Typography>
                <Typography variant="caption" tone="muted" style={{ flex: 1 }}>AI read this. Check before you confirm.</Typography>
              </View>
              {/* Report what the AI read (0112, 0127): what was said and the step it suggested. */}
              <ReportAi feature="rider_assistant" answer={`${said.read.output.intent.replace(/_/g, " ")}: ${pending.title}`} asked={said.text} recommendationId={pending.rec} />
            </>
          ) : null}
          <Typography variant="label" weight="semibold">{pending.title}</Typography>
          {pending.kind === "delivered" && collect > 0 ? (
            <View style={styles.row}>
              <Button title="Cash" variant={pending.via === "cash" ? "accent" : "secondary"} onPress={() => confirm("cash")} style={{ flex: 1 }} />
              <Button title="UPI" variant={pending.via === "upi" ? "accent" : "secondary"} onPress={() => confirm("upi")} style={{ flex: 1 }} />
              <Button title="Not yet" variant="ghost" onPress={cancel} />
            </View>
          ) : (
            <View style={styles.row}>
              <Button title="Yes" variant="accent" onPress={() => confirm()} style={{ flex: 1 }} />
              <Button title="No" variant="ghost" onPress={cancel} style={{ flex: 1 }} />
            </View>
          )}
        </View>
      ) : null}
      {notAnswering ? <NotAnswering order={order} phone={phone} riderLang={lang} onCall={actions.call} onClose={() => setNotAnswering(false)} /> : null}
      {error ? <Typography variant="caption" tone="danger">{error}</Typography> : null}
    </Card>
  );
}

/**
 * The customer does not answer: what to say on the phone and as a message, in the customer's
 * language (fixed sentences; guessed from the delivery city, the rider can change it). If they still
 * cannot be reached: a ticket for support, who may file a failed delivery for an admin to approve.
 */
function NotAnswering({ order, phone, riderLang, onCall, onClose }: { order: Order; phone: string | null; riderLang: AssistantLang; onCall: () => void; onClose: () => void }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const [lang, setLang] = useState<AssistantLang>(() => customerLangFor(order.address_snapshot.city, riderLang));
  const [calls, setCalls] = useState(0);
  const [note, setNote] = useState("");
  const p = opsPhrases(lang);
  const ask = useMutation({ mutationFn: () => opsApi.rider.askFailedDelivery(order.id, calls || null, note) });
  const script = p.callScript(order.order_number);
  const text = p.message(order.order_number);
  const digits = phone?.replace(/\D/g, "") ?? "";
  return (
    <View style={styles.confirm}>
      <View style={styles.row}>
        <Typography variant="label" weight="semibold" style={{ flex: 1 }}>Customer not answering</Typography>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}><Ionicons name="close" size={20} color={c.muted} /></Pressable>
      </View>
      {/* The customer's language: a choice only when more than one is offered (English only for now). */}
      {LANGUAGE_CHOICE_SHOWN ? (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4 }}>
        {OFFERED_LANGUAGES.map((l) => (
          <Pressable key={l.code} onPress={() => setLang(l.code)} style={[styles.chip, lang === l.code && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: lang === l.code }}>
            <Typography variant="caption">{l.native}</Typography>
          </Pressable>
        ))}
      </ScrollView>
      ) : null}
      <Typography variant="caption" tone="muted">Say on the phone:</Typography>
      <Typography variant="label">{script}</Typography>
      <View style={styles.row}>
        <Button title={`Call${calls ? ` (${calls})` : ""}`} size="sm" variant="accent" disabled={!phone} onPress={() => { setCalls((n) => n + 1); onCall(); }} style={{ flex: 1 }} />
        <Button title="Message" size="sm" variant="secondary" disabled={!phone} onPress={() => phone && openUrl(`${telUrl(phone).replace(/^tel:/, "sms:")}?body=${encodeURIComponent(text)}`)} style={{ flex: 1 }} />
        <Button title="WhatsApp" size="sm" variant="secondary" disabled={!digits} onPress={() => openUrl(`https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(text)}`)} style={{ flex: 1 }} />
      </View>
      <Button title="Read the script aloud" size="sm" variant="ghost" onPress={() => void speak(script, assistantLanguage(lang).locale)} />
      <Typography variant="caption" tone="muted">Each call is logged. Once the wait is over (from tapping Arrived) and the calls are made, ask support: they call the customer and, if needed, file a failed delivery for an admin to approve. The order does not change until then.</Typography>
      <TextInput value={note} onChangeText={setNote} placeholder="Note for support (optional): gate locked, wrong floor…" placeholderTextColor={c.muted} style={styles.input} maxLength={300} />
      {ask.data ? (
        <Typography variant="label" tone="success">Support has ticket {ask.data.ticket_number}{ask.data.existing ? " (your note was added)" : ""}. Wait for their call.</Typography>
      ) : (
        <Button title="Ask support (failed delivery)" variant="secondary" loading={ask.isPending} onPress={() => ask.mutate()} />
      )}
      {ask.error ? <Typography variant="caption" tone="danger">{describeOpsError(ask.error)}</Typography> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { gap: t.space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    input: { flex: 1, minHeight: t.touch + 4, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.card - 2, paddingHorizontal: t.space.md, color: c.ink, backgroundColor: c.card, fontSize: 15 },
    mic: { width: t.touch + 4, height: t.touch + 4, borderRadius: t.radius.pill, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: c.primaryInk },
    micOn: { backgroundColor: c.primary, borderColor: c.primary },
    confirm: { borderWidth: 1.5, borderColor: c.primaryInk, borderRadius: t.radius.card, padding: t.space.md, gap: t.space.sm, backgroundColor: c.mint },
    aiRow: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    aiTag: { backgroundColor: c.gold, paddingHorizontal: 6, paddingVertical: 1, borderRadius: t.radius.tag, overflow: "hidden" },
    chip: { paddingHorizontal: t.space.sm, paddingVertical: t.space.xs, borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line },
    chipOn: { borderColor: c.primaryInk, backgroundColor: c.card },
  }),
);
