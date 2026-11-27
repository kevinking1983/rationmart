"use client";

import { SECTION_LABEL, SECTIONS, type Section, type SectionStatus } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button } from "@/components/ui";
import { queryKeys, sectionsApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

/** Each section's switch, invite status and waitlist state for the signed-in user (or a visitor). */
export const useSections = () => {
  const userId = useAuth((s) => s.session?.user.id ?? "anon");
  return useQuery({ queryKey: queryKeys.sections(userId), queryFn: sectionsApi.status, staleTime: 5 * 60_000 });
};

export const useSectionStatus = (section: Section): SectionStatus | undefined => useSections().data?.find((s) => s.channel === section);

/** 10 min · 2 day · B2B under the header, as one segmented switch (the mockup). Switching keeps each section's own cart. */
export function SectionSwitcher() {
  const section = useLocation((s) => s.section);
  const setSection = useLocation((s) => s.setSection);
  const sections = useSections().data;
  return (
    <nav aria-label="Sections" className="mx-auto max-w-6xl px-4 pb-3 sm:px-6">
      <div className="grid grid-cols-3 rounded-[14px] bg-white/15 p-[3px] text-center sm:max-w-md">
      {SECTIONS.map((s) => {
        const st = sections?.find((x) => x.channel === s);
        const active = s === section;
        return (
          <button
            key={s}
            type="button"
            onClick={() => setSection(s)}
            aria-pressed={active}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-[11px] px-1 py-2 text-label font-extrabold ${active ? "bg-card text-primary-ink" : "text-on-primary hover:bg-white/10"}`}
          >
            {st?.name ?? SECTION_LABEL[s]}
            {st && !st.is_enabled ? <span className={`rounded-full px-1.5 text-micro uppercase ${active ? "bg-mint" : "bg-white/15"}`}>Soon</span> : null}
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
  if (joined || join.isSuccess) return <p className="font-semibold text-mint-ink">You are on the list. We will message you when it opens.</p>;
  if (!signedIn) {
    return (
      <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="inline-block rounded-xl bg-gold px-4 py-2 font-semibold text-on-gold">
        Log in to join the waitlist
      </Link>
    );
  }
  return (
    <Button variant="accent" loading={join.isPending} onClick={() => join.mutate()}>
      Notify me
    </Button>
  );
}

/** Shown instead of the catalogue when a section is switched off (or B2B, until its ordering opens). */
export function SectionClosed({ status }: { status: SectionStatus }) {
  return (
    <div className="py-16 text-center">
      <h2 className="text-xl font-bold">{status.name}: coming soon</h2>
      <p className="mx-auto mt-2 max-w-md text-muted">{status.closed_message ?? "This section is not taking orders right now."}</p>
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
      <p><b>RationMart is invite-only right now.</b> You can look around; ordering is open to invited phone numbers.</p>
      <div className="mt-2">
        <WaitlistButton section={status.channel} joined={status.on_waitlist} />
      </div>
    </div>
  );
}
