import type { Metadata } from "next";

import { WhereAnswer } from "@/components/forOthers/WhereAnswer";
import { word } from "@ration/shared/src/words";

// forothers build (0120): "Ask them for their location". customer build (r1): the receiver answers on the
// website too (after logging in), not only in the app.
type Props = { params: Promise<{ token: string }> };

export const metadata: Metadata = { title: word("where.whereShouldItGo"), description: word("where.someoneWantsToSendYou"), robots: { index: false, follow: false } };

export default async function WherePage({ params }: Props) {
  const { token } = await params;
  return <WhereAnswer token={token} />;
}
