"use client";

import { FAMILY_LINE_MAX, FAMILY_NOTE_MAX, describeFamilyCartError, familyCartBanner, familyCartQuantities, familyInviteLink, familyInviteMessage, familyInviteToken, familyLineByline, familyPeopleLine, type FamilyCartState, type FamilyLine, type FamilyMember, type Product } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Icon } from "@/components/account/icons";
import { Skeleton } from "@/components/account/parts";
import { ProductImage } from "@/components/catalog/ProductCard";
import { Button, TextField } from "@/components/ui";
import { catalogApi, familyCartApi } from "@/lib/api";
import { env } from "@/lib/env";
import { shareMessage, shareNote, whatsappLink, type ShareResult } from "@/lib/share";
import { useAuth } from "@/stores/auth";
import { useCart } from "@/stores/cart";
import { useCatalogSource } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/**
 * The family cart on the website (0122, docs/family-cart.md; mockup screen 8): everyone at home adds
 * to one list with notes, one person (the payer) checks it and moves it into their own cart. The
 * same list as the app's, live (realtime), first names only.
 */

export const familyKey = (userId: string) => ["family-cart", userId] as const;

const AVATAR = ["bg-primary text-on-primary", "bg-mint text-primary-ink", "bg-gold text-on-gold", "bg-cream text-gold-ink"];

function Avatars({ members }: { members: FamilyMember[] }) {
  return (
    <span className="flex -space-x-2" aria-hidden>
      {members.slice(0, 5).map((m, i) => (
        <span key={m.member_id} className={`grid h-9 w-9 place-items-center rounded-full border-2 border-card text-label font-black ${AVATAR[i % AVATAR.length]}`}>{m.first_name.charAt(0).toUpperCase()}</span>
      ))}
    </span>
  );
}

/** The family's state, read again on every change anyone makes (realtime ping). */
export const useFamilyCart = () => {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const q = useQuery({ queryKey: familyKey(userId), queryFn: familyCartApi.get, enabled: !!userId });
  const householdId = q.data?.household?.id ?? null;
  useEffect(() => {
    if (!householdId) return;
    return familyCartApi.subscribe(householdId, () => void qc.invalidateQueries({ queryKey: familyKey(userId) }));
  }, [householdId, qc, userId]);
  return { ...q, userId };
};

/** Invite by link: WhatsApp or any app (no SMS). Each tap makes a new link; the payer only. */
function Invite({ payerName, onDone }: { payerName: string; onDone: () => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [shared, setShared] = useState<ShareResult | null>(null);
  const invite = useMutation({
    mutationFn: familyCartApi.invite,
    onSuccess: async (r) => {
      const url = familyInviteLink(env.siteUrl, r.token);
      setLink(url);
      onDone();
      setShared(await shareMessage(familyInviteMessage(payerName, url), "Family cart"));
    },
  });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={invite.isPending} onClick={() => invite.mutate()}><Icon name="share" size={16} />{word("family.inviteFamily")}</Button>
        {link ? <a href={whatsappLink(familyInviteMessage(payerName, link))} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-xl px-3 text-label font-extrabold text-primary-ink hover:bg-mint">{word("common.whatsapp")}</a> : null}
      </div>
      {shareNote(shared) ? <p className="text-caption text-muted" role="status">{shareNote(shared)}</p> : null}
      {invite.isError ? <p className="text-caption text-danger-ink" role="alert">{describeFamilyCartError(invite.error)}</p> : null}
    </div>
  );
}

/** Nobody's family cart yet: what it is, start one, or open an invite link. */
export function FamilyStart() {
  const router = useRouter();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const name = useAuth((s) => s.profile?.full_name?.trim().split(/\s+/)[0] ?? "");
  const [paste, setPaste] = useState("");
  const [bad, setBad] = useState(false);
  return (
    <div className="space-y-4">
      <div className="rounded-tile bg-primary-dark p-5 text-on-primary">
        <p className="text-small font-extrabold uppercase tracking-wide text-gold-on-green">{word("common.familyCart")}</p>
        <p className="mt-1 text-title font-extrabold leading-tight">{word("common.everyoneAtHomeAdds")}</p>
        <ol className="mt-3 space-y-1.5 text-body text-on-primary-muted">
          <li>{word("family.n1InviteYourFamily")}</li>
          <li>{word("family.n2TheyAddWhat")}</li>
          <li>{word("family.n3YouCheckThe")}</li>
        </ol>
        <div className="mt-4"><Invite payerName={name || "Your family"} onDone={() => void qc.invalidateQueries({ queryKey: familyKey(userId) })} /></div>
      </div>
      <form className="space-y-2 rounded-box border border-line bg-card p-4" onSubmit={(e) => {
        e.preventDefault();
        const code = familyInviteToken(paste);
        if (!code) return setBad(true);
        router.push(`/family/join?code=${encodeURIComponent(code)}`);
      }}>
        <TextField label={word("family.gotAnInviteLink")} name="invite" placeholder={word("family.pasteTheLinkHere")} value={paste} onChange={(e) => { setPaste(e.target.value); setBad(false); }} error={bad ? "That doesn't look like a family cart link." : null} />
        <Button type="submit" variant="secondary" size="sm" disabled={!paste.trim()}>{word("family.openTheInvite")}</Button>
      </form>
    </div>
  );
}

/** Add to the list: search, then the size with a quantity and a note. */
function AddToList({ onAdded }: { onAdded: (s: FamilyCartState) => void }) {
  const source = useCatalogSource();
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<Product | null>(null);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const found = useQuery({ queryKey: ["family-search", source, term], queryFn: () => catalogApi.search(source!, term, 8), enabled: !!source && term.length >= 2, staleTime: 60_000 });
  const add = useMutation({
    mutationFn: () => familyCartApi.add(picked!.id, qty, note),
    onSuccess: (s) => {
      onAdded(s);
      setPicked(null);
      setQ("");
      setQty(1);
      setNote("");
    },
  });
  return (
    <section className="rounded-box border border-line bg-card p-4" aria-labelledby="family-add">
      <h2 id="family-add" className="text-card-title font-extrabold">{word("family.addToTheList")}</h2>
      {picked ? (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
          <div className="flex items-center gap-3">
            <ProductImage uri={picked.images[0]} alt={picked.name} size={48} />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-label font-extrabold">{picked.name}</p>
              <p className="text-caption text-muted">{picked.unit_label} · {formatInr(picked.price)}</p>
            </div>
            <span className="inline-flex h-8 items-center rounded-[9px] bg-primary text-on-primary">
              <button type="button" className="h-full w-7 cursor-pointer font-extrabold" onClick={() => setQty((n) => Math.max(1, n - 1))} aria-label={word("common.oneLess")}>−</button>
              <span className="w-6 text-center text-label font-extrabold">{qty}</span>
              <button type="button" className="h-full w-7 cursor-pointer font-extrabold" onClick={() => setQty((n) => Math.min(FAMILY_LINE_MAX, n + 1))} aria-label={word("common.oneMore")}>+</button>
            </span>
          </div>
          <TextField label={word("family.noteOptional")} name="family-note" maxLength={FAMILY_NOTE_MAX} placeholder={word("family.forAmmaSTea")} value={note} onChange={(e) => setNote(e.target.value)} />
          {add.isError ? <p className="text-caption text-danger-ink" role="alert">{describeFamilyCartError(add.error)}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" loading={add.isPending}>{word("family.addToTheList")}</Button>
            <Button type="button" variant="ghost" onClick={() => setPicked(null)}>{word("common.back")}</Button>
          </div>
        </form>
      ) : (
        <>
          <div className="mt-2"><TextField name="family-search" aria-label={word("family.searchForAnItem")} placeholder={word("family.searchAttaMilkBiscuits")} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {!source ? <p className="mt-2 text-caption text-muted">{word("family.loadingTheShop")}</p> : null}
          {found.data?.length ? (
            <ul className="mt-2 divide-y divide-line-soft">
              {found.data.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setPicked(p)} className="flex w-full cursor-pointer items-center gap-3 py-2 text-left hover:bg-sunken">
                    <ProductImage uri={p.images[0]} alt={p.name} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-label font-semibold">{p.name}</span>
                      <span className="block text-caption text-muted">{p.unit_label} · {formatInr(p.price)}</span>
                    </span>
                    <span className="text-label font-extrabold text-primary-ink">{word("common.add2")}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : term.length >= 2 && found.isSuccess ? <p className="mt-2 text-caption text-muted">{word("family.nothingFoundFor")}{term}”. <Link href="/account/requests" className="font-bold text-primary-ink underline">{word("family.askUsToStock")}</Link></p> : null}
        </>
      )}
    </section>
  );
}

function LineRow({ line, onChanged }: { line: FamilyLine; onChanged: (s: FamilyCartState) => void }) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(line.note ?? "");
  const update = useMutation({ mutationFn: (p: { quantity: number; note: string | null }) => familyCartApi.update(line.id, p.quantity, p.note), onSuccess: (s) => { onChanged(s); setEditing(false); } });
  const remove = useMutation({ mutationFn: () => familyCartApi.remove(line.id), onSuccess: onChanged });
  const busy = update.isPending || remove.isPending;
  const err = update.error ?? remove.error;
  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <ProductImage uri={line.image} alt={line.name} size={48} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-label font-extrabold">{line.name} {line.unit_label}{line.quantity > 1 ? ` × ${line.quantity}` : ""}</p>
          <p className="text-caption text-muted">{familyLineByline(line)}</p>
        </div>
        <span className="text-label font-extrabold">{formatInr(line.price * line.quantity)}</span>
      </div>
      {line.can_change ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-[60px]">
          <span className="inline-flex h-8 items-center rounded-[9px] border-[1.5px] border-primary-ink text-primary-ink">
            <button type="button" disabled={busy} className="h-full w-7 cursor-pointer font-extrabold" onClick={() => (line.quantity <= 1 ? remove.mutate() : update.mutate({ quantity: line.quantity - 1, note: line.note }))} aria-label={line.quantity <= 1 ? word("family.takeOffTheList", { name: line.name }) : word("common.oneLess2", { name: line.name })}>−</button>
            <span className="w-6 text-center text-label font-extrabold">{line.quantity}</span>
            <button type="button" disabled={busy || line.quantity >= FAMILY_LINE_MAX} className="h-full w-7 cursor-pointer font-extrabold disabled:opacity-40" onClick={() => update.mutate({ quantity: line.quantity + 1, note: line.note })} aria-label={word("common.oneMore2", { name: line.name })}>+</button>
          </span>
          <button type="button" className="cursor-pointer text-label font-bold text-primary-ink hover:underline" onClick={() => setEditing((e) => !e)}>{line.note ? word("family.changeNote") : word("common.addANote")}</button>
          <button type="button" disabled={busy} className="cursor-pointer text-label font-bold text-muted hover:text-ink" onClick={() => remove.mutate()}>{word("common.remove")}</button>
        </div>
      ) : null}
      {editing ? (
        <form className="mt-2 flex gap-2 pl-[60px]" onSubmit={(e) => { e.preventDefault(); update.mutate({ quantity: line.quantity, note: note.trim() || null }); }}>
          <div className="flex-1"><TextField name={`note-${line.id}`} aria-label={word("family.noteFor", { name: line.name })} maxLength={FAMILY_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <Button type="submit" size="sm" variant="secondary" loading={update.isPending}>{word("common.save")}</Button>
        </form>
      ) : null}
      {err ? <p className="mt-1 pl-[60px] text-caption text-danger-ink" role="alert">{describeFamilyCartError(err)}</p> : null}
    </li>
  );
}

/** The payer: the list into their own cart, at their store's prices (the cart lives on this device). */
function MoveToCart({ total, onMoved }: { total: number; onMoved: () => void }) {
  const router = useRouter();
  const source = useCatalogSource();
  const move = useMutation({
    mutationFn: async () => {
      if (!source) throw new Error("Loading the shop. Try again in a moment.");
      const handoff = await familyCartApi.toCart();
      const products = await catalogApi.byIds(source, handoff.lines.map((l) => l.product_id));
      const cart = useCart.getState();
      const current = Object.fromEntries(Object.values(cart.lines).map((l) => [l.productId, l.quantity]));
      const target = familyCartQuantities(current, handoff.lines);
      // A size the store doesn't have now is left out of the cart; it comes back to the list once
      // the order is placed without it (the database does that), so nothing asked for disappears.
      for (const l of handoff.lines) {
        const p = products.find((x) => x.id === l.product_id);
        if (!p || p.available <= 0) continue;
        const want = target[l.product_id] - (current[l.product_id] ?? 0);
        for (let i = 0; i < want; i++) useCart.getState().add(p, source);
      }
    },
    onSuccess: () => {
      onMoved();
      router.push("/checkout");
    },
  });
  return (
    <div className="space-y-1">
      <Button size="lg" loading={move.isPending} onClick={() => move.mutate()}>{word("family.moveToMyCart")}{formatInr(total)}</Button>
      <p className="text-caption text-muted">{word("family.pricedAtYourStore")}</p>
      {move.isError ? <p className="text-caption text-danger-ink" role="alert">{move.error instanceof Error && move.error.message.startsWith("Loading") ? move.error.message : describeFamilyCartError(move.error)}</p> : null}
    </div>
  );
}

function Members({ state, onChanged }: { state: NonNullable<FamilyCartState["household"]>; onChanged: (s: FamilyCartState) => void }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const payer = state.me.can_order;
  const others = state.members.filter((m) => !m.me);
  const make = useMutation({ mutationFn: familyCartApi.makePayer, onSuccess: onChanged });
  const remove = useMutation({ mutationFn: familyCartApi.removeMember, onSuccess: onChanged });
  const leave = useMutation({ mutationFn: familyCartApi.leave, onSuccess: (s) => qc.setQueryData(familyKey(userId), s) });
  const stop = useMutation({ mutationFn: familyCartApi.stopInvites, onSuccess: () => void qc.invalidateQueries({ queryKey: familyKey(userId) }) });
  const [confirmLeave, setConfirmLeave] = useState(false);
  const err = make.error ?? remove.error ?? leave.error ?? stop.error;
  return (
    <section className="rounded-box border border-line bg-card p-4" aria-labelledby="family-people">
      <h2 id="family-people" className="text-card-title font-extrabold">{word("common.people")}</h2>
      <ul className="mt-2 divide-y divide-line-soft">
        {state.members.map((m) => (
          <li key={m.member_id} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1 text-label font-bold">{m.me ? word("family.you2", { first_name: m.first_name }) : m.first_name}<span className="ml-2 text-caption font-normal text-muted">{m.role === "payer" ? word("family.checksAndPays2") : word("family.adds")}</span></span>
            {payer && !m.me ? (
              <>
                <button type="button" className="cursor-pointer text-caption font-bold text-primary-ink hover:underline" onClick={() => confirm(word("family.letCheckAndPayFrom", { first_name: m.first_name })) && make.mutate(m.member_id)}>{word("family.makePayer")}</button>
                <button type="button" className="cursor-pointer text-caption font-bold text-danger-ink hover:underline" onClick={() => confirm(word("family.removeTheirItemsLeave", { first_name: m.first_name })) && remove.mutate(m.member_id)}>{word("common.remove")}</button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {payer && state.invites && state.invites.active > 0 ? (
        <p className="mt-2 text-caption text-muted">{state.invites.active}{word("family.invite")}{state.invites.active === 1 ? word("family.linkWorks") : word("family.linksWork")}{word("family.now")}<button type="button" className="cursor-pointer font-bold text-primary-ink underline" onClick={() => stop.mutate()}>{word("family.stopThemAll")}</button></p>
      ) : null}
      <div className="mt-3 border-t border-line-soft pt-3">
        {confirmLeave ? (
          <div className="rounded-card bg-danger-tint p-3 text-body text-ink" role="alertdialog" aria-label={word("family.leaveTheFamilyCart2")}>
            <p>{payer && others.length ? word("family.chooseWhoChecksAnd") : payer ? word("family.youReTheOnly") : word("family.leaveTheItemsYou")}</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setConfirmLeave(false)}>{word("family.stay")}</Button>
              {payer && others.length ? null : <Button size="sm" variant="danger" loading={leave.isPending} onClick={() => leave.mutate()}>{word("family.leave")}</Button>}
            </div>
          </div>
        ) : <button type="button" className="cursor-pointer text-label font-bold text-danger-ink hover:underline" onClick={() => setConfirmLeave(true)}>{word("family.leaveTheFamilyCart")}</button>}
      </div>
      {err ? <p className="mt-2 text-caption text-danger-ink" role="alert">{describeFamilyCartError(err)}</p> : null}
    </section>
  );
}

/** The whole family cart page's content. */
export function FamilyCart() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch, userId } = useFamilyCart();
  const name = useAuth((s) => s.profile?.full_name?.trim().split(/\s+/)[0] ?? "");
  const set = (s: FamilyCartState) => qc.setQueryData(familyKey(userId), s);
  const putBack = useMutation({ mutationFn: familyCartApi.putBack, onSuccess: set });
  if (isLoading || !userId) return <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-64" /></div>;
  if (isError) return <p className="text-body text-danger-ink">{word("family.couldnTLoadThe")}<button type="button" className="cursor-pointer font-bold underline" onClick={() => void refetch()}>{word("common.tryAgain")}</button></p>;
  const h = data?.household;
  if (!h) return <FamilyStart />;
  const banner = familyCartBanner(data!);
  const payer = h.me.can_order;
  const payerName = h.members.find((m) => m.role === "payer")?.first_name ?? "";
  const total = h.lines.reduce((s, l) => s + l.price * l.quantity, 0);
  return (
    <div className="space-y-4">
      <section className="rounded-box border border-line bg-card p-4">
        <div className="flex items-center gap-3">
          <Avatars members={h.members} />
          <p className="min-w-0 flex-1 text-caption text-muted">{familyPeopleLine(h.members)}</p>
        </div>
        {banner ? <p className="mt-3 rounded-card bg-cream px-3 py-2 text-label font-bold text-ink" role="status">{banner}</p> : null}
        {h.ordering && payer ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/checkout" className="inline-flex h-9 items-center rounded-xl bg-primary px-3 text-label font-extrabold text-on-primary hover:bg-primary-dark">{word("common.goToCheckout")}</Link>
            <Button size="sm" variant="ghost" loading={putBack.isPending} onClick={() => putBack.mutate()}>{word("family.putThemBackOn")}</Button>
          </div>
        ) : null}
        {h.lines.length ? (
          <ul className="mt-2 divide-y divide-line-soft">
            {h.lines.map((l) => <LineRow key={l.id} line={l} onChanged={set} />)}
          </ul>
        ) : (
          <p className="mt-3 text-body text-muted">{h.ordering ? word("family.everythingIsInThe") : word("family.theListIsEmpty")}</p>
        )}
        {payer && h.lines.length && !h.ordering ? <div className="mt-3 border-t border-line-soft pt-3"><MoveToCart total={total} onMoved={() => void qc.invalidateQueries({ queryKey: familyKey(userId) })} /></div> : null}
        {!payer && h.lines.length && !h.ordering ? <p className="mt-3 border-t border-line-soft pt-3 text-caption text-muted">{payerName}{word("family.checksTheListAnd")}</p> : null}
        {putBack.isError ? <p className="mt-2 text-caption text-danger-ink" role="alert">{describeFamilyCartError(putBack.error)}</p> : null}
        <p className="mt-2 text-small text-muted">{h.lines.length}{word("common.of")}{data!.limits.max_lines}{word("family.itemsPricesAreThe")}</p>
      </section>
      {h.ordering ? null : <AddToList onAdded={set} />}
      {payer ? (
        <section className="rounded-box bg-cream p-4" aria-labelledby="family-invite">
          <h2 id="family-invite" className="text-card-title font-extrabold text-ink">{word("family.inviteFamily")}</h2>
          <p className="mb-3 mt-0.5 text-caption text-muted">{word("family.sendALinkOn")}</p>
          <Invite payerName={name || payerName} onDone={() => void qc.invalidateQueries({ queryKey: familyKey(userId) })} />
        </section>
      ) : null}
      <Members state={h} onChanged={set} />
    </div>
  );
}
