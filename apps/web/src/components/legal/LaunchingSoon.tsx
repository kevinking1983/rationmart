import { launchingSoonLine } from "@ration/api";

import { getOpeningSoon } from "@/lib/openingSoon";

/** On the policy pages while "opening soon" is on (Console > Settings, 0116): where and when we start. */
export async function LaunchingSoon() {
  const soon = await getOpeningSoon();
  if (!soon.on) return null;
  return <p className="rounded-xl bg-mint p-3 text-body font-medium text-primary-ink">{launchingSoonLine(soon)}</p>;
}
