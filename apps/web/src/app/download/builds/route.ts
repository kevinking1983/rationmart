import { APPS, appBuild } from "@/lib/apps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /download/builds: which build of each app the download page offers (package and version code),
 * for the installed apps' "A new version is available" notice. Public: it says only what the
 * download page itself offers. An app with no APK, or one published without publish-app, is null.
 */
export function GET() {
  const builds = Object.fromEntries(
    APPS.map((a) => {
      const build = appBuild(a.file);
      return [a.app, build ? { ...build, file: a.file, url: `/download/${a.file}` } : null];
    }),
  );
  return Response.json(builds, { headers: { "Cache-Control": "no-store" } });
}
