import type { Metadata } from "next";

import { OpenInApp } from "@/components/forOthers/OpenInApp";

// forothers build (0120): a shared order. The order itself shows only in the app (logged in).
type Props = { params: Promise<{ token: string }> };

export const metadata: Metadata = { title: "Follow your RationMart order", description: "Someone shared a RationMart delivery with you.", robots: { index: false, follow: false } };

export default async function TrackPage({ params }: Props) {
  const { token } = await params;
  return (
    <OpenInApp
      path={`/track/${encodeURIComponent(token)}`}
      eyebrow="A delivery for you"
      title="Someone sent you a delivery"
      body="Open this in the RationMart app to follow the order: where it is, who's bringing it and when it arrives."
    />
  );
}
