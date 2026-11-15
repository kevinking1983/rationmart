// What a Console extension uses of the Console: the module "@ration/console-host" (next.config.ts).
// The Supabase client the Console is signed in with, the sign-in state, the UI kit, the API helpers,
// query keys and error texts, and the contract's types (types.ts). The rest of the Console may change
// without notice.
export { env } from "@/lib/env";
export { supabase } from "@/lib/supabase";
export * from "@/lib/api";
export * from "@/components/ui";
export * from "@/components/option-row";
export { CompanyPanel } from "@/components/company";
export { VIEW_AS_LABEL, homeFor, isAccountant, isAdmin, isPartner, isStaff, isSupport, useAuth, type ViewAs } from "@/stores/auth";
export type * from "./types";
