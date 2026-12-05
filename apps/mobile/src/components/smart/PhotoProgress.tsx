import { describePhotoCallError, PHOTO_STEPS, type MyPhotoRequest } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { Button, Card, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

import { photoCallApi } from "@/components/product/api";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    steps: { flexDirection: "row", gap: 6 },
    step: { flex: 1, gap: 6 },
    bar: { height: 5, borderRadius: 3, backgroundColor: c.line },
    done: { backgroundColor: c.primary },
    now: { backgroundColor: c.gold },
    label: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "700", color: c.muted, textAlign: "center" },
    labelOn: { color: c.ink },
    store: { alignSelf: "flex-start", maxWidth: "90%", borderRadius: 14, borderBottomLeftRadius: 4, backgroundColor: c.mint, paddingHorizontal: 12, paddingVertical: 8 },
    you: { alignSelf: "flex-end", maxWidth: "90%", borderRadius: 14, borderBottomRightRadius: 4, backgroundColor: c.primary, paddingHorizontal: 12, paddingVertical: 8 },
    youText: { color: c.onPrimary, fontSize: t.fs(13), lineHeight: t.fs(18) },
    storeText: { color: c.ink, fontSize: t.fs(13), lineHeight: t.fs(18) },
    when: { fontSize: t.fs(10), color: c.muted, marginTop: 2 },
    whenOn: { fontSize: t.fs(10), color: c.onPrimaryMuted, marginTop: 2 },
    reply: { flexDirection: "row", alignItems: "center", gap: 8 },
    input: { flex: 1, minHeight: t.touch, borderRadius: t.radius.button, borderWidth: 1, borderColor: c.line, paddingHorizontal: 10, fontSize: t.fs(14), color: c.ink, backgroundColor: c.card },
  }),
);

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Where the list is, in warm words (the step and the call). */
const stepLine = (r: MyPhotoRequest, store: string): { title: string; line: string } => {
  if (r.step === "sent") return { title: word("smart.sentTo", { store }), line: word("common.ourStoreTeamWill") };
  if (r.step === "reading") return { title: word("smart.yourStoreIsReading"), line: word("smart.weLlCallYouToConfirm") };
  if (r.step === "call") {
    if (r.call_status === "no_answer") return { title: word("smart.weTriedToCall"), line: word("smart.weLlTryAgain", { value: r.next_call_at ? word("smart.around", { next_call_at: time(r.next_call_at) }) : word("smart.soon") }) };
    if (r.call_status === "call_later") return { title: word("smart.weLlCallYou"), line: r.next_call_at ? word("smart.asYouAskedAround", { next_call_at: time(r.next_call_at) }) : word("smart.asYouAsked") };
    if (r.call_status === "confirmed" || r.call_status === "confirmed_by_message") return { title: word("smart.confirmedThankYou"), line: word("smart.yourStoreIsMaking") };
    return { title: word("smart.weLlCallYouTo"), line: word("smart.keepYourPhoneClose") };
  }
  if (r.step === "bill") return { title: word("common.yourBillIsReady"), line: word("smart.checkTheItemsAndTotal") };
  if (r.step === "done") return { title: word("smart.acceptedThankYou"), line: word("smart.yourOrderIsOn") };
  if (r.status === "fixed") return { title: word("smart.youFixedThisList"), line: word("smart.itWentToYour") };
  return { title: word("smart.thisListIsClosed"), line: word("smart.sendANewList") };
};

/**
 * A handwritten list after "Send to my store" (mockup screen 2): the steps (Sent, Store is reading it,
 * We call to confirm, Bill ready to accept) from my_photo_request, what happens next in warm words,
 * and the store's messages with Reply.
 */
export function PhotoProgress({ request, storeName, onChanged }: { request: MyPhotoRequest; storeName: string; onChanged: () => void }) {
  const s = useStyles();
  const { colors: c, dark } = useTheme();
  const [reply, setReply] = useState("");
  const at = request.step === "done" ? PHOTO_STEPS.length : PHOTO_STEPS.findIndex((x) => x.key === request.step);
  const words = stepLine(request, storeName);
  const send = useMutation({
    mutationFn: () => photoCallApi.reply(request.id, reply.trim()),
    onSuccess: () => { setReply(""); onChanged(); },
  });
  const canReply = request.status === "pending" && request.messages.some((m) => m.from === "store");
  return (
    <Card style={{ gap: 14 }}>
      <View style={s.steps} accessible accessibilityLabel={word("smart.stepOf", { value: Math.max(at, 0) + 1, PHOTO_STEPS: PHOTO_STEPS.length, label: PHOTO_STEPS[Math.min(Math.max(at, 0), PHOTO_STEPS.length - 1)].label })}>
        {PHOTO_STEPS.map((x, i) => (
          <View key={x.key} style={s.step}>
            <View style={[s.bar, at > i || request.step === "done" ? s.done : at === i ? s.now : null]} />
            <Text style={[s.label, at >= i && s.labelOn]}>{x.label}</Text>
          </View>
        ))}
      </View>
      <View style={{ gap: 4 }} accessibilityLiveRegion="polite">
        <Typography variant="heading" weight="heavy">{words.title}</Typography>
        <Typography variant="label" tone="muted">{words.line}</Typography>
      </View>
      {request.step === "bill" || request.step === "done" ? (
        <Button title={request.step === "bill" ? word("smart.seeMyBill") : word("smart.seeMyOrder")} onPress={() => (request.order_id ? router.push({ pathname: "/order/[id]", params: { id: request.order_id } }) : router.push("/(tabs)/orders"))} />
      ) : null}
      {request.messages.length ? (
        <View style={{ gap: 8 }}>
          <Typography variant="label" weight="heavy">{word("smart.messages")}</Typography>
          {request.messages.map((m, i) => (
            <View key={i} style={m.from === "you" ? s.you : s.store}>
              <Text style={m.from === "you" ? s.youText : s.storeText}>{m.body}</Text>
              <Text style={m.from === "you" ? s.whenOn : s.when}>{m.from === "you" ? word("common.you") : storeName} · {time(m.at)}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {canReply ? (
        <View style={{ gap: 6 }}>
          <View style={s.reply}>
            <TextInput value={reply} onChangeText={setReply} placeholder={word("smart.replyToTheStore")} placeholderTextColor={c.muted} style={s.input} maxLength={500}
              accessibilityLabel={word("smart.replyToTheStore")} keyboardAppearance={dark ? "dark" : "light"} onSubmitEditing={() => reply.trim() && send.mutate()} />
            <Button title={word("common.reply")} size="sm" disabled={!reply.trim()} loading={send.isPending} onPress={() => send.mutate()} />
          </View>
          {send.isError ? <Typography variant="caption" tone="danger">{describePhotoCallError(send.error)}</Typography> : null}
        </View>
      ) : null}
    </Card>
  );
}
