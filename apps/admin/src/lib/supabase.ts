"use client";

import type { Database } from "@ration/shared";
import { createBrowserClient } from "@supabase/ssr";

import { env } from "./env";

// A Console built with its own cookie name keeps its own sign-in beside another Console on this computer.
export const supabase = createBrowserClient<Database>(env.supabaseUrl, env.supabaseAnonKey, env.authCookie ? { cookieOptions: { name: env.authCookie } } : undefined);
