import type { Database } from "@ration/shared";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Every API module takes the caller's client so RLS applies with their session. */
export type Client = SupabaseClient<Database>;

/**
 * The signed-in user's id, for "my orders/addresses/wallet" lists: admins and support agents may
 * read other people's rows too, so those lists must not rely on row security alone.
 */
export const sessionUserId = async (client: Client): Promise<string | null> => (await client.auth.getSession()).data.session?.user.id ?? null;
