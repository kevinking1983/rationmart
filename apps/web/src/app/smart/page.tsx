"use client";

import { Assistant } from "@ration/api";
import { brandMark } from "@ration/shared";
import Link from "next/link";

import { useAiFeature } from "@/components/ai";
import { BackToTop } from "@/components/home/ending";
import { TileButton } from "@/components/home/parts";
import { AiBadge } from "@/components/ui";
import { useCompany } from "@/lib/discover";
import { word } from "@ration/shared/src/words";

const { WAKE_WORD } = Assistant;

function Way({ eyebrow, ai, title, line, example, href, action, className = "" }: { eyebrow: string; ai: "ai" | "helps" | null; title: string; line: string; example?: string; href: string; action: string; className?: string }) {
  return (
    <section className={`mt-3.5 flex flex-col rounded-[20px] border border-line bg-card p-4 sm:mt-0 lg:p-5 ${className}`}>
      <p className="flex items-center gap-2">
        <span className="text-small font-extrabold tracking-[0.06em] text-mint-ink">{eyebrow}</span>
        {ai === "ai" ? <AiBadge /> : ai === "helps" ? <span className="rounded-[5px] bg-primary px-1.5 py-px text-micro font-black text-on-primary">{word("common.aiHelps")}</span> : null}
      </p>
      <h2 className="mt-1 text-heading font-extrabold">{title}</h2>
      <p className="text-caption text-muted">{line}</p>
      {example ? <p className="mt-2.5 rounded-box bg-mint px-3 py-2.5 text-body">“{example}”</p> : null}
      <TileButton href={href} className="mt-3 sm:mt-auto">{action}</TileButton>
    </section>
  );
}

/**
 * Smart ways to order (the mockup's Smart board; "How it works" on the home's Order your way): each
 * way, most used first, with where it lives. Each AI way only while its feature is on for the customer.
 */
export default function SmartPage() {
  const company = useCompany();
  const smart = useAiFeature("smart_search");
  const list = useAiFeature("list_to_cart");
  const reading = useAiFeature("photo_reading");
  const voice = useAiFeature("voice_order");
  const lens = useAiFeature("lens_search");
  const photo = useAiFeature("photo_search");
  const ways = 2 + (smart ? 1 : 0) + (voice ? 1 : 0) + (lens || photo ? 1 : 0);
  return (
    <div className="pb-2">
      <div className="-mx-4 rounded-b-sheet bg-primary-dark px-4 pb-5 pt-5 text-on-primary sm:mx-0 sm:mt-4 sm:rounded-sheet">
        <h1 className="text-display font-black leading-tight">{word("smart.smartWaysToOrder")}</h1>
        <p className="mt-1 text-caption text-on-primary-muted">{word("common.ourAssistantSuggestsYou")}</p>
      </div>
      {/* web build: the ways side by side in whole lines on a tablet and a laptop; with an odd number
          the handwritten list (most used) takes the wider place so no line is left short. */}
      <div className={`sm:mt-[var(--section-gap)] sm:grid sm:grid-cols-2 sm:gap-4 ${ways === 3 || ways === 5 ? "lg:grid-cols-3" : ""}`}>
      <Way className={ways % 2 ? (ways === 3 ? "sm:col-span-2 lg:col-span-1" : "sm:col-span-2") : ""} eyebrow={word("common.yourHandwrittenList")} ai={reading ? "helps" : null} title={word("common.gotAHandwrittenList")}
        line={word("smart.yourStoreTeamReads")} href="/photo-order" action={word("common.snapYourList")} />
      <Way eyebrow={word("common.pasteOrTypeAnything")} ai={list ? "ai" : null} title={word("smart.aWhatsappMessageA")}
        line={word("smart.weTurnItInto")}
        example={word("smart.n2kgOnionsSomeDal")} href="/list" action={word("smart.pasteYourList")} />
      {smart ? (
        <Way eyebrow={word("smart.askInTheSearch")} ai="ai" title={word("smart.askInASentence")} line={word("smart.typeARequestIn")}
          example={word("smart.breakfastFor4Under")} href={`/search?q=${encodeURIComponent("breakfast for 4 under 300")}`} action={word("common.tryIt")} />
      ) : null}
      {voice ? (
        <Way eyebrow={word("common.talkToUs")} ai="ai" title={word("smart.tapAndTalkOr")} line={word("smart.tapTheMicTo", { WAKE_WORD })}
          example={word("smart.add2KgOnions", { WAKE_WORD })} href="/assistant" action={word("common.talkToUs2")} />
      ) : null}
      {lens || photo ? (
        <Way eyebrow={word("common.findByPhoto")} ai="ai" title={word("common.pointTheCameraAt")} line={word("smart.weShowTheClosest")} href="/search?lens=1" action={word("common.findByPhoto2")} />
      ) : null}
      </div>
      <p className="mt-4 text-center text-caption text-muted"><Link href="/assistant/help" className="font-bold text-primary-ink underline">{word("common.howTheAssistantWorks")}</Link></p>
      <BackToTop />
      <section className="-mx-4 mt-7 bg-primary-dark px-4 py-6 text-on-primary sm:mx-0 sm:mt-[var(--section-gap)] sm:rounded-tile">
        <p className="text-title font-black leading-tight">{word("common.howeverYouLikeTo")}</p>
        <p className="mt-1 text-caption text-on-primary-muted">{brandMark(company)}{word("common.aBrandOf")}{company.legalName}</p>
      </section>
    </div>
  );
}
