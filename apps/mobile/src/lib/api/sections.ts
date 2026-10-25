import { createSectionsApi, type Section, type SectionStatus } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

export type { DeliverySlot, Section, SectionStatus } from "@ration/api";
export const sectionsApi = createSectionsApi(supabase);

/** Each section's switch, invite status and waitlist state for the signed-in user. */
export const useSections = () => {
  const userId = useAuth((s) => s.session?.user.id ?? "anon");
  return useQuery({ queryKey: ["sections", userId], queryFn: sectionsApi.status, staleTime: 5 * 60_000 });
};

export const useSectionStatus = (section: Section): SectionStatus | undefined => useSections().data?.find((s) => s.channel === section);
