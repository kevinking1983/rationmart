"use client";

import { type AssistCard, type AssistRoute, type AssistantLang, Intents } from "@ration/api";
import { formatInr } from "@ration/shared";
import Link from "next/link";

import { Button, Card } from "@/components/ui";
import { useLocationModal } from "@/components/location/LocationModal";
import { word } from "@ration/shared/src/words";

/** Where a card's link goes on the website. */
export const hrefFor = (to: AssistRoute): string | null => {
  switch (to.page) {
    case "order":
      return `/account/orders/${to.id}`;
    case "orders":
      return "/account/orders";
    case "help":
      return "/help";
    case "help_new":
      return `/help/new${to.order ? `?order=${to.order}` : ""}`;
    case "ticket":
      return `/help/${to.id}`;
    case "wallet":
      return "/account";
    case "memory":
      return "/account/memory";
    case "plan":
      return "/account/plan";
    case "checkout":
      return "/checkout";
    case "home":
      return "/";
    case "refunds":
      return "/refunds";
    case "search":
      return `/search?q=${encodeURIComponent(to.q)}`;
    case "location":
      return null;
  }
};

interface Props {
  card: AssistCard;
  lang: AssistantLang;
  rtl?: boolean;
  busy: boolean;
  onAccept: () => void;
  onReject: () => void;
  onEdit: (card: AssistCard) => void;
  /** Products: the customer's own Add (the normal add-to-cart path). */
  onAdd: (productId: string) => void;
  /** Products: "Tell me when it is back" turns into a card to confirm. */
  onNotify: () => void;
}

/**
 * The assistant's answer to anything beyond adding items. Labelled AI (the AI understood what was
 * asked); every name, price, status and amount comes from RATION's database. A change waits for
 * Accept, can be edited, or rejected; information is just shown.
 */
export function AssistantCard({ card, lang, rtl, busy, onAccept, onReject, onEdit, onAdd, onNotify }: Props) {
  const openLocation = useLocationModal((s) => s.open);
  const dir = rtl ? "rtl" : undefined;
  return (
    <Card className="space-y-3" >
      <p className="flex items-center gap-2 text-xs text-muted" data-testid="assistant-card" data-intent={card.intent} data-kind={card.kind}>
        <span className="rounded-[5px] bg-primary px-[5px] py-px text-[0.5625rem] font-black tracking-[0.08em] text-on-primary">{word("common.ai")}</span>
        <span>{word("common.aiUnderstoodYourRequest")}</span>
      </p>
      <div className="space-y-1" dir={dir} lang={lang}>
        {card.rows.map((r, i) => <p key={i} className={i === 0 ? "font-semibold" : "text-sm"}>{r}</p>)}
      </div>

      {card.kind === "products" ? (
        <ul className="divide-y divide-line">
          {card.products.map((p) => (
            <li key={p.product_id} className="flex min-h-11 items-center gap-2 py-2 text-sm">
              <span className="flex-1">
                {p.name} <span className="text-muted">· {p.unit}{p.is_veg === true ? word("common.veg") : p.is_veg === false ? word("common.nonVeg") : ""}</span>
              </span>
              <span className="font-semibold">{p.available ? formatInr(p.price) : word("common.outOfStock2")}</span>
              {p.mrp > p.price ? <span className="text-xs text-muted line-through">{formatInr(p.mrp)}</span> : null}
              {p.available ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAdd(p.product_id)} aria-label={word("common.add5", { name: p.name })}>{word("common.add2")}</Button> : null}
            </li>
          ))}
          {card.notify ? (
            <li className="py-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={onNotify}>{word("ai.tellMeWhen")}{card.notify.name}{word("ai.isBack")}</Button>
            </li>
          ) : null}
        </ul>
      ) : null}

      {card.kind === "confirm" ? (
        <div className="space-y-2">
          {card.change.type === "cart_quantity" ? (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted">{card.change.name}</span>
              <Button size="sm" variant="secondary" aria-label={word("common.fewer")} onClick={() => onEdit(Intents.setQuantityIn(card, card.change.type === "cart_quantity" ? card.change.quantity - 1 : 0))}>−</Button>
              <span aria-live="polite" className="w-6 text-center">{card.change.quantity}</span>
              <Button size="sm" variant="secondary" aria-label={word("common.more2")} onClick={() => onEdit(Intents.setQuantityIn(card, card.change.type === "cart_quantity" ? card.change.quantity + 1 : 1))}>+</Button>
              {card.change.quantity === 0 ? <span className="text-xs text-danger-ink">{word("ai.removesItFromThe")}</span> : null}
            </div>
          ) : null}
          {card.choices.length > 1 ? (
            <fieldset className="space-y-1">
              <legend className="text-xs text-muted">{word("common.editChooseAnother")}</legend>
              {card.choices.map((c, i) => (
                <label key={i} className={`flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm ${JSON.stringify(c.change) === JSON.stringify(card.change) ? "bg-mint" : ""}`}>
                  <input type="radio" name="assistant-choice" checked={JSON.stringify(c.change) === JSON.stringify(card.change)} onChange={() => onEdit(Intents.chooseIn(card, i))} />
                  <span>{c.label}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={onAccept} title={word("ai.acceptMakesThisChange")}>{word("common.accept")}</Button>
            <Button variant="ghost" onClick={onReject} title={word("common.nothingChanges")}>{word("common.reject")}</Button>
          </div>
        </div>
      ) : null}

      {card.kind === "ticket" ? (
        <div className="space-y-2">
          <p className="text-sm text-muted">{word("common.order")}{card.draft.order_number}{word("ai.tickTheItemsThis")}</p>
          <ul className="space-y-1">
            {card.draft.items.map((i) => (
              <li key={i.order_item_id}>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" checked={i.chosen} onChange={() => onEdit(Intents.editDraft(card, { toggle: i.order_item_id }, lang))} />
                  <span>{i.name} <span className="text-muted">· {i.unit_label} × {i.quantity}</span></span>
                </label>
              </li>
            ))}
          </ul>
          <label className="block text-sm">
            <span className="text-xs text-muted">{word("common.messageToRationmartSupport")}</span>
            <textarea value={card.draft.body} dir={dir} lang={lang} rows={3} maxLength={2000} onChange={(e) => onEdit(Intents.editDraft(card, { body: e.target.value }, lang))}
              className="mt-1 w-full rounded-xl border border-line bg-card p-2 text-sm outline-none focus:border-primary-ink" />
          </label>
          <p className="text-xs text-muted">{word("common.refundsFollowRationmartS")}</p>
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={onAccept} title={word("ai.acceptSendsThisHelp")}>{word("common.send")}</Button>
            <Button variant="ghost" onClick={onReject} title={word("common.nothingIsSent")}>{word("common.reject")}</Button>
          </div>
        </div>
      ) : null}

      {card.links.length ? (
        <p className="flex flex-wrap gap-3 text-sm">
          {card.links.map((l, i) => {
            const href = hrefFor(l.to);
            return href ? <Link key={i} href={href} className="font-semibold text-primary-ink underline">{l.label}</Link>
              : <button key={i} type="button" className="font-semibold text-primary-ink underline" onClick={openLocation}>{l.label}</button>;
          })}
        </p>
      ) : null}
    </Card>
  );
}
