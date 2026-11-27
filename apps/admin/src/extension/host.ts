// What a Console extension uses of the Console: the module "@ration/console-host" (next.config.ts).
// The Supabase client the Console is signed in with, the sign-in state, the UI kit, the API helpers,
// query keys and error texts, and the contract's types (types.ts). The rest of the Console may change
// without notice.
export { env } from "@/lib/env";
export { supabase } from "@/lib/supabase";
export * from "@/lib/api";
export * from "@/components/ui";
export * from "@/components/option-row";
// console-b build (wave 2): the page header, tags and empty states every Console page uses (console-a's page-head.tsx), Console 2 too.
export { EmptyState, LinkButton, PageHead, Tag } from "@/components/page-head";
export { CompanyPanel } from "@/components/company";
export { VIEW_AS_LABEL, homeFor, isAccountant, isAdmin, isPartner, isStaff, isSupport, useAuth, type ViewAs } from "@/stores/auth";
export type * from "./types";
