import { HOME_PACKAGE_CACHE_CONTROL, isHomeSource } from "@ration/api";

import { env } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /home-package/<source> (home build, 0148): the store's Home package for the website, one call
 * instead of a call per row. It holds nothing personal (the customer's package comes straight from
 * the database with their login), so Cloudflare may keep it briefly (HOME_PACKAGE_CACHE_CONTROL:
 * never more than 30 seconds behind). The version is the ETag: a browser that has it gets a 304.
 */
export async function GET(req: Request, { params }: { params: Promise<{ source: string }> }) {
  const { source } = await params;
  const src = decodeURIComponent(source);
  if (!isHomeSource(src)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const have = (req.headers.get("if-none-match") ?? "").replace(/^W\//, "").replace(/"/g, "").trim() || null;
  let res: Response;
  try {
    res = await fetch(`${env.supabaseUrl}/rest/v1/rpc/home_store`, {
      method: "POST",
      headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_source: src, p_have: have }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return new Response("Unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const status = /NOT_FOUND/.test(text) ? 404 : 502;
    return new Response(status === 404 ? "Not found" : "Unavailable", { status, headers: { "Cache-Control": "no-store" } });
  }
  const body = (await res.json()) as { unchanged?: boolean; version?: string } | null;
  if (!body?.version) return new Response("Unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
  const headers = { ETag: `"${body.version}"`, "Cache-Control": HOME_PACKAGE_CACHE_CONTROL };
  if (body.unchanged) return new Response(null, { status: 304, headers });
  return new Response(JSON.stringify(body), { status: 200, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
}
