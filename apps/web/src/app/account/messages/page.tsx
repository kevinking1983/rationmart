"use client";

import { type AccountMessage, joinMessagePages, messageKindLabel, type MessageKindLabel, messageRoute, messageWhen, nextMessagesBefore, notifierHref } from "@ration/api";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { Group, PageHead, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button } from "@/components/ui";
import { messagesApi } from "@/lib/api";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** The kind's label above the title. */
function kindWord(k: MessageKindLabel): string {
  switch (k) {
    case "order": return word("account.messageKindOrder");
    case "standing": return word("common.standingOrder");
    case "product": return word("product.product");
    case "open": return word("account.messageKindOpen");
    case "news": return word("account.messageKindNews");
    case "statement": return word("account.messageKindStatement");
    case "safety": return word("account.messageKindSafety"); // recall build (0195)
    default: return word("account.messageKindMessage");
  }
}

/**
 * Account > Messages (messages build, 0186, point 150): every message we send, kept here as a backup to the
 * notification and the SMS. Newest first, a dot on the ones not opened yet; a click notes it opened and opens what it
 * is about (the order, the product, the standing orders, what a reminder names). Read from the server each time.
 */
export default function MessagesPage() {
  const userId = useRequireLogin("/account/messages");
  const router = useRouter();
  const qc = useQueryClient();
  const setSection = useLocation((s) => s.setSection);
  const list = useInfiniteQuery({
    queryKey: ["account-messages", userId],
    queryFn: ({ pageParam }) => messagesApi.list(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => nextMessagesBefore(last),
    enabled: !!userId,
  });
  const messages = joinMessagePages(list.data?.pages);
  const keepDays = list.data?.pages[0]?.keep_days ?? 90;

  const open = (m: AccountMessage) => {
    if (!m.read) {
      void messagesApi.open(m.id).then(() => {
        void qc.invalidateQueries({ queryKey: ["account-messages", userId] });
        void qc.invalidateQueries({ queryKey: ["account-messages-unread", userId] });
      }).catch(() => undefined);
    }
    // b2bhome build (0154): a Business reminder opens in the Business section.
    if (m.opens?.section === "b2b") setSection("b2b");
    const to = messageRoute(m, "web");
    if (to) router.push(notifierHref(to));
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title={word("smart.messages")} sub={word("account.messagesKeptFor", { days: keepDays })} back="/account" />
      {list.isPending && userId ? <Skeleton className="h-64" /> : list.isError && !messages.length ? (
        <p className="text-body text-danger-ink">{word("account.couldNotLoadMessages")} <button type="button" className="cursor-pointer font-bold underline" onClick={() => void list.refetch()}>{word("common.tryAgain")}</button></p>
      ) : !messages.length ? (
        <div className="rounded-box border border-line bg-card p-6 text-center">
          <p className="text-card-title font-extrabold">{word("account.noMessagesYet")}</p>
          <p className="mt-1 text-caption text-muted">{word("account.noMessagesYetSub")}</p>
        </div>
      ) : (
        <>
          <Group label={word("smart.messages")}>
            {messages.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => open(m)} className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left hover:bg-sunken">
                  {m.read ? <span aria-hidden className="mt-1.5 h-2.5 w-2.5 shrink-0" /> : (
                    <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-primary"><span className="sr-only">{word("home.new")}</span></span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex justify-between gap-2 text-caption text-muted">
                      <span>{kindWord(messageKindLabel(m.kind))}</span>
                      <span className="shrink-0">{messageWhen(m.at)}</span>
                    </span>
                    <span className={`block text-card-title leading-tight text-ink ${m.read ? "font-bold" : "font-extrabold"}`}>{m.title}</span>
                    <span className="mt-0.5 block text-caption text-muted">{m.body}</span>
                  </span>
                </button>
              </li>
            ))}
          </Group>
          {list.hasNextPage ? (
            <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} className="w-full">{word("account.showOlderMessages")}</Button>
          ) : null}
        </>
      )}
    </div>
  );
}
