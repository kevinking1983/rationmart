"use client";

import { businessHints, searchHints } from "@ration/api";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { useAiFeature } from "@/components/ai";
import { AiBadge } from "@/components/ui";
import { useBusinessPackage } from "@/lib/b2bHome";
import { useStorePackage } from "@/lib/homePackage";
import { useCatalogSource } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/**
 * Home's search hint (home build, 0148): it turns every few seconds through what sells here, and one
 * shows the assistant ("Ask for 'breakfast for 4'", only while smart search is on). Null off Home.
 */
export function useTurningHint(on: boolean, smart: boolean, business = false): string | null {
  const source = useCatalogSource();
  // The same query as Home (one request between them).
  const pkg = useStorePackage(on && !business ? source : null).data;
  // b2bhome build (0154): on the Business Home, its type's ("Search for 'idli rava 25 kg'").
  const mine = useBusinessPackage(on && business ? source : null).data;
  const hints = !on ? [] : business ? businessHints(mine) : searchHints(pkg).filter((h) => smart || !h.startsWith("Ask for"));
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setI((n) => n + 1), 3500);
    return () => clearInterval(t);
  }, [on]);
  return hints.length ? hints[i % hints.length]! : null;
}

/**
 * The List ▾ button beside the search on Home: our voice, paste and photo orders. Say it only while
 * voice ordering is on (AI turns the words into a cart the customer checks); the photo goes to the
 * store team, who call before packing.
 */
export function ListMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const voice = useAiFeature("voice_order");
  const listAi = useAiFeature("list_to_cart");
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const ways = [
    ...(voice ? [{ key: "say", icon: "🎤", title: word("home.sayIt"), line: word("home.speakTheListWe"), href: "/assistant?listen=1", ai: true }] : []),
    { key: "write", icon: "✍", title: word("home.writeIt"), line: word("home.pasteOrTypeA"), href: "/list", ai: listAi },
    { key: "photo", icon: "📷", title: word("home.photo"), line: word("home.snapAHandwrittenList"), href: "/photo-order", ai: false },
  ];
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu"
        className="flex h-[46px] cursor-pointer items-center gap-1 rounded-xl bg-card px-3 text-label font-extrabold text-primary-ink xl:h-12 xl:rounded-[14px]">
        {word("home.list2")}<span aria-hidden>▾</span>
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-72 rounded-tile border border-line bg-card p-2 text-ink shadow-lg">
          {ways.map((w) => (
            <Link key={w.key} role="menuitem" href={w.href} onClick={() => setOpen(false)} className="flex items-start gap-3 rounded-xl p-2.5 hover:bg-sunken">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-mint" aria-hidden>{w.icon}</span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-card-title font-extrabold">{w.title}{w.ai ? <AiBadge /> : null}</span>
                <span className="block text-caption text-muted">{w.line}</span>
              </span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
