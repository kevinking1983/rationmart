"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

import { useAiFeature } from "@/components/ai";
import { useVoice } from "@/stores/voice";

import { TileButton } from "./parts";
import { word } from "@ration/shared/src/words";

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
    { key: "list", eyebrow: word("home.list"), title: word("home.pasteAnyText"), line: word("home.aMessageANote"), href: "/list", tone: "bg-mint text-ink", eye: "text-primary-ink" },
    ...(voiceOn ? [{ key: "voice", eyebrow: word("home.voice"), title: word("common.talkToUs2"), line: wake ? word("home.tapTheMicOr") : word("home.tapTheMicAnd"), href: "/assistant", tone: "bg-gold text-on-gold", eye: "text-on-gold" }] : []),
    ...(lensOn || photoOn ? [{ key: "lens", eyebrow: word("common.lens"), title: word("common.findByPhoto2"), line: word("home.pointAtAnyPack"), href: "/search?lens=1", tone: "bg-mint text-ink", eye: "text-primary-ink" }] : []),
  ];
  return (
    // web build: a phone keeps its card; a tablet or laptop shows two columns (the mockup), the
    // handwritten list large on the left and the other ways stacked on the right, sharing the height
    // when one is switched off.
    <section aria-labelledby="order-your-way" className="mt-3.5 rounded-tile border border-line bg-card p-3 sm:mt-[var(--section-gap)] sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0">
      <div className="flex items-center justify-between gap-3 pb-2.5 sm:mb-3.5 sm:items-end sm:pb-0">
        <div className="min-w-0">
          <h2 id="order-your-way" className="text-body font-extrabold sm:text-title lg:text-[1.375rem]">{word("home.orderYourWay")}</h2>
          <p className="hidden text-label text-muted sm:block">{word("home.anyWayYouLike")}</p>
        </div>
        <Link href="/smart" className="shrink-0 text-caption font-bold text-primary-ink hover:underline sm:text-label lg:text-body">{word("home.howItWorks")}</Link>
      </div>
      <div className={ways.length ? "sm:grid sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] sm:gap-4" : ""}>
        <div className="flex items-center gap-3 rounded-box bg-cream p-3.5 sm:gap-6 sm:rounded-[20px] sm:p-6">
          <span className="grid h-[84px] w-[70px] shrink-0 -rotate-[4deg] place-items-center rounded-btn bg-card text-gold-ink shadow-sm sm:h-[150px] sm:w-[118px] sm:-rotate-3 sm:rounded-card lg:h-[190px] lg:w-[150px]" aria-hidden>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="sm:h-14 sm:w-14"><path d="M7 3h8l4 4v14H7z" /><path d="M15 3v4h4M10 11h6M10 14h6M10 17h4" /></svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="hidden text-caption font-extrabold tracking-[0.06em] text-gold-ink sm:block">{word("home.mostLoved")}</p>
            <p className="text-card-title font-black leading-tight sm:mt-1 sm:text-[1.375rem] lg:text-[1.625rem]">{word("home.gotAHandwrittenList")}</p>
            <p className="mt-0.5 text-caption text-muted sm:mb-4 sm:mt-2 sm:text-body sm:leading-relaxed lg:text-card-title">{word("home.justSnapItYour")}</p>
            <TileButton href="/photo-order" className="mt-2 sm:mt-0">{word("common.snapYourList")}</TileButton>
          </div>
        </div>
        {ways.length ? (
          <div className="mt-2.5 grid grid-cols-[repeat(var(--ways),minmax(0,1fr))] gap-2 sm:mt-0 sm:grid-cols-1 sm:grid-rows-[repeat(var(--ways),minmax(0,1fr))] sm:gap-3" style={{ "--ways": ways.length } as React.CSSProperties}>
            {ways.map((w) => (
              <Link key={w.key} href={w.href} className={`flex flex-col gap-1 rounded-card p-2.5 hover:brightness-[.97] sm:flex-row sm:items-center sm:gap-3.5 sm:rounded-box sm:px-4 sm:py-3.5 ${w.tone}`}>
                <span className={`text-micro font-black tracking-[0.06em] sm:grid sm:h-11 sm:w-11 sm:shrink-0 sm:place-items-center sm:rounded-xl sm:bg-card sm:text-primary-ink ${w.eye}`}>{w.eyebrow}</span>
                <span className="flex min-w-0 flex-col gap-1 sm:flex-1 sm:gap-0.5">
                  <span className="text-caption font-extrabold leading-tight sm:text-card-title lg:text-[1rem]">{w.title}</span>
                  <span className={`text-micro leading-snug sm:text-caption lg:text-label ${w.key === "voice" ? "text-on-gold" : "text-muted"}`}>{w.line}</span>
                </span>
                <span aria-hidden className="hidden text-title font-extrabold sm:block">›</span>
              </Link>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
