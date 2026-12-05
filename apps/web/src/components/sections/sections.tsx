"use client";

import { SECTIONS, type Section, type SectionStatus } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { FRAME } from "@/components/layout/frame";
import { Button } from "@/components/ui";
import { queryKeys, sectionsApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** Each section's switch, invite status and waitlist state for the signed-in user (or a visitor). */
export const useSections = () => {
  const userId = useAuth((s) => s.session?.user.id ?? "anon");
  return useQuery({ queryKey: queryKeys.sections(userId), queryFn: sectionsApi.status, staleTime: 5 * 60_000 });
};

export const useSectionStatus = (section: Section): SectionStatus | undefined => useSections().data?.find((s) => s.channel === section);

/**
 * What each way to shop is for, under its name on a tablet or laptop. The name itself is the one set
 * in the Console (sections.name), as in the app; these titles only stand in until it loads.
 * Switching keeps each section's own cart; a section that is off says "Soon".
 */
const LOOK: Record<Section, { title: string; sub: string }> = {
  ten_min: { title: word("common.n10Min"), sub: word("common.dailyNeeds") },
  two_day: { title: word("common.n2Day"), sub: word("common.monthlyBulk") },
  b2b: { title: word("common.business"), sub: word("common.forShopsGst") },
};

/** 10 min · 2-day · Business under the header, as one segmented switch (the mockup). */
export function SectionSwitcher() {
  const section = useLocation((s) => s.section);
  const setSection = useLocation((s) => s.setSection);
  const sections = useSections().data;
  return (
    <nav aria-label={word("sections.sections")} className={`${FRAME} pb-3`}>
      <div className="mx-auto grid w-full grid-cols-3 rounded-[14px] bg-white/15 p-[3px] text-center sm:max-w-[560px] sm:rounded-2xl sm:p-1">
      {SECTIONS.map((s) => {
        const st = sections?.find((x) => x.channel === s);
        const active = s === section;
        const soon = !!st && !st.is_enabled;
        const title = st?.name ?? LOOK[s].title;
        return (
          <button
            key={s}
            type="button"
            onClick={() => setSection(s)}
            aria-pressed={active}
            aria-label={`${title}, ${soon ? word("sections.comingSoon2") : LOOK[s].sub}`}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-[11px] px-1 py-2 sm:rounded-xl ${active ? "bg-card text-primary-ink" : "text-on-primary hover:bg-white/10"}`}
          >
            <span className="flex items-center gap-1.5 text-label font-extrabold sm:text-card-title">
              {title}
              {soon ? <span className={`rounded-full px-1.5 text-micro uppercase ${active ? "bg-mint" : "bg-white/15"}`}>{word("sections.soon")}</span> : null}
            </span>
            <span className={`hidden text-caption font-semibold sm:block ${active ? "text-primary-ink" : "text-on-primary-muted"}`}>{LOOK[s].sub}</span>
          </button>
        );
      })}
      </div>
    </nav>
  );
}

/** "Notify me": signed-out visitors log in first; the waitlist remembers the delivery location. */
export function WaitlistButton({ section, joined }: { section: Section; joined: boolean }) {
  const qc = useQueryClient();
  const pathname = usePathname();
  const signedIn = useAuth((s) => s.status === "signed_in");
  const location = useLocation((s) => s.location);
  const join = useMutation({
    mutationFn: () => sectionsApi.joinWaitlist(section, location ? { lat: location.lat, lng: location.lng, pincode: location.pincode } : undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sections"] }),
  });
  if (joined || join.isSuccess) return <p className="font-semibold text-mint-ink">{word("sections.youAreOnThe")}</p>;
  if (!signedIn) {
    return (
      <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="inline-block rounded-xl bg-gold px-4 py-2 font-semibold text-on-gold">
        {word("sections.logInToJoin")}
      </Link>
    );
  }
  return (
    <Button variant="accent" loading={join.isPending} onClick={() => join.mutate()}>
      {word("sections.notifyMe")}
    </Button>
  );
}

/** Shown instead of the catalogue when a section is switched off (or B2B, until its ordering opens). */
export function SectionClosed({ status }: { status: SectionStatus }) {
  return (
    <div className="py-16 text-center">
      <h2 className="text-xl font-bold">{status.name}{word("sections.comingSoon")}</h2>
      <p className="mx-auto mt-2 max-w-md text-muted">{status.closed_message ?? word("sections.thisSectionIsNot")}</p>
      <div className="mt-4">
        <WaitlistButton section={status.channel} joined={status.on_waitlist} />
      </div>
    </div>
  );
}

/** Invite-only: everyone can browse; only invited numbers can order. */
export function InviteOnlyNotice({ status, compact = false }: { status: SectionStatus; compact?: boolean }) {
  return (
    <div className={`rounded-xl bg-cream ${compact ? "p-3 text-sm" : "p-4"}`}>
      <p><b>{word("sections.rationmartIsInviteOnly")}</b>{word("sections.youCanLookAround")}</p>
      <div className="mt-2">
        <WaitlistButton section={status.channel} joined={status.on_waitlist} />
      </div>
    </div>
  );
}
