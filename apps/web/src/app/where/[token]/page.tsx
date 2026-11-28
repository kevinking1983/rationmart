import type { Metadata } from "next";

import { OpenInApp } from "@/components/forOthers/OpenInApp";

// forothers build (0120): "Ask them for their location". The receiver picks the point in the app (logged in).
type Props = { params: Promise<{ token: string }> };

export const metadata: Metadata = { title: "Where should it go?", description: "Someone wants to send you something from RationMart.", robots: { index: false, follow: false } };

export default async function WherePage({ params }: Props) {
  const { token } = await params;
  return (
    <OpenInApp
      path={`/where/${encodeURIComponent(token)}`}
      eyebrow="Where should it go?"
      title="Someone wants to send you something"
      body="Open this in the RationMart app to show where it should go. You choose whether to share your phone number too."
    />
  );
}
