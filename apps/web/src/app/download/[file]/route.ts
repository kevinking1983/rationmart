import fs from "node:fs";
import { Readable } from "node:stream";

import { appFile } from "@/lib/apps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Streams one of the Android apps (only the files listed in lib/apps.ts). */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const found = appFile(file);
  if (!found) return new Response("Not found", { status: 404 });
  return new Response(Readable.toWeb(fs.createReadStream(found.path)) as ReadableStream, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Content-Length": String(found.size),
      "Cache-Control": "no-store",
    },
  });
}
