import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import QRCode from "qrcode";

import { InfoShell } from "@/components/legal/InfoShell";
import { APPS, appBuild, appFile, type AppBuild } from "@/lib/apps";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Get the RationMart apps", description: "Download the RationMart apps for Android." };

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;
/** "version 0.1.0 (build 12)": the build is what the installed apps compare to offer the new one. */
const buildLabel = (b: AppBuild) => (b.version_name ? `version ${b.version_name} (build ${b.version_code})` : `build ${b.version_code}`);

export default async function DownloadPage() {
  const apps = await Promise.all(
    APPS.map(async (a) => {
      const found = appFile(a.file);
      const build = found ? appBuild(a.file) : null;
      const href = `/download/${a.file}`;
      const qr = found && siteUrl() ? await QRCode.toString(`${siteUrl()}${href}`, { type: "svg", margin: 1, width: 160 }) : null;
      return { ...a, found, build, href, qr };
    }),
  );
  return (
    <InfoShell current="/download" className="py-8">
    <div className="space-y-6">
      <div>
        <h1 className="text-display font-black">Get the RationMart apps</h1>
        <p className="mt-2 text-muted">
          RationMart is invite-only for now. Install the app, then log in with the phone number we invited. On an iPhone or a computer, use this website instead.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {apps.map((a) => (
          <section key={a.file} className="flex flex-col gap-3 rounded-card border border-line bg-card p-5">
            {"logo" in a ? <Image src={a.logo} alt="" width={56} height={56} className="h-14 w-14" /> : <p className="text-display" aria-hidden>{a.icon}</p>}
            <h2 className="text-title font-extrabold">{a.name}</h2>
            <p className="text-body text-muted">{a.who}</p>
            {a.found ? (
              <>
                <a href={a.href} className="mt-auto rounded-xl bg-primary px-4 py-3 text-center font-semibold text-on-primary hover:bg-primary-dark" download>
                  Download for Android
                </a>
                <p className="text-caption text-muted">
                  {mb(a.found.size)}
                  {a.build ? ` · ${buildLabel(a.build)}` : ""} · updated {a.found.updated.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                </p>
                {a.qr ? (
                  <figure className="hidden flex-col items-center gap-1 sm:flex">
                    <div className="rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: a.qr }} />
                    <figcaption className="text-caption text-muted">On a computer? Scan with your phone.</figcaption>
                  </figure>
                ) : null}
              </>
            ) : (
              <p className="mt-auto rounded-xl bg-sunken px-4 py-3 text-center text-body text-muted">Coming soon</p>
            )}
          </section>
        ))}
      </div>
      <section className="rounded-card bg-mint p-5 text-body">
        <h2 className="text-card-title font-extrabold">Installing on Android</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
          <li>Tap <b className="text-ink">Download for Android</b> and open the file when it finishes.</li>
          <li>The first time, Android asks to allow installing apps from your browser: tap <b className="text-ink">Settings</b>, turn on <b className="text-ink">Allow from this source</b>, and go back.</li>
          <li>Tap <b className="text-ink">Install</b>, then open the app and allow notifications so you hear about your orders.</li>
          <li>Updating later: download again and install over the old app; your login and orders stay.</li>
        </ol>
      </section>
      <p className="text-body text-muted">Trouble installing? <Link href="/contact" className="text-primary-ink underline">Contact us</Link>.</p>
    </div>
    </InfoShell>
  );
}
