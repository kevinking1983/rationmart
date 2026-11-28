"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

import { useAiFeature } from "@/components/ai";
import { useVoice } from "@/stores/voice";

import { TileButton } from "./parts";

const noSubscribe = () => () => undefined;

/**
 * "Order your way" (the mockup's Home, right under the header): the handwritten list featured (the
 * store reads it and calls before packing), then Paste any text, Talk to us (while voice ordering is
 * on) and Find by photo (while Lens or photo search is on). Most used first.
 */
export function OrderYourWay() {
  const voiceOn = useAiFeature("voice_order");
  const lensOn = useAiFeature("lens_search");
  const photoOn = useAiFeature("photo_search");
  // "Say Mira" only while the wake phrase is switched on; otherwise the mic. The choice is saved in
  // this browser, so the server's page (and the first render) say the mic until it is read.
  const wakeSaved = useVoice((s) => s.wake);
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const wake = mounted && wakeSaved;
  const ways = [
    { key: "list", eyebrow: "LIST", title: "Paste any text", line: "A message, a note, anything", href: "/list", tone: "bg-mint text-ink", eye: "text-primary-ink" },
    ...(voiceOn ? [{ key: "voice", eyebrow: "VOICE", title: "Talk to us", line: wake ? "Tap the mic or say “Mira”" : "Tap the mic and say what you need", href: "/assistant", tone: "bg-gold text-on-gold", eye: "text-on-gold" }] : []),
    ...(lensOn || photoOn ? [{ key: "lens", eyebrow: "LENS", title: "Find by photo", line: "Point at any pack", href: "/search?lens=1", tone: "bg-mint text-ink", eye: "text-primary-ink" }] : []),
  ];
  return (
    <section aria-labelledby="order-your-way" className="mt-3.5 rounded-tile border border-line bg-card p-3">
      <div className="flex items-center justify-between pb-2.5">
        <h2 id="order-your-way" className="text-body font-extrabold">Order your way</h2>
        <Link href="/smart" className="text-caption font-bold text-primary-ink hover:underline">How it works ›</Link>
      </div>
      <div className="flex items-center gap-3 rounded-box bg-cream p-3.5">
        <span className="grid h-[84px] w-[70px] shrink-0 -rotate-[4deg] place-items-center rounded-btn bg-card text-gold-ink shadow-sm" aria-hidden>
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M7 3h8l4 4v14H7z" /><path d="M15 3v4h4M10 11h6M10 14h6M10 17h4" /></svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-card-title font-black leading-tight">Got a handwritten list?</p>
          <p className="mt-0.5 text-caption text-muted">Just snap it. Your store team reads it and gives you a call to confirm before packing.</p>
          <TileButton href="/photo-order" className="mt-2">Snap your list</TileButton>
        </div>
      </div>
      <div className="mt-2.5 grid gap-2" style={{ gridTemplateColumns: `repeat(${ways.length}, minmax(0, 1fr))` }}>
        {ways.map((w) => (
          <Link key={w.key} href={w.href} className={`flex flex-col gap-1 rounded-card p-2.5 hover:brightness-[.97] ${w.tone}`}>
            <span className={`text-micro font-black tracking-[0.06em] ${w.eye}`}>{w.eyebrow}</span>
            <span className="text-caption font-extrabold leading-tight">{w.title}</span>
            <span className={`text-micro leading-snug ${w.key === "voice" ? "text-on-gold" : "text-muted"}`}>{w.line}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
