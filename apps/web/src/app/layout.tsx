import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";

import { WakeListener } from "@/components/ai/WakeListener";
import { Providers } from "@/components/providers";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { LocationModal } from "@/components/location/LocationModal";
import { Footer } from "@/components/layout/Footer";
import { GetTheAppPopup } from "@/components/layout/GetTheApp";
import { FRAME } from "@/components/layout/frame";
import { Header } from "@/components/layout/Header";
import { HomeBand } from "@/components/home/HomeTop";
import { InstallableSite } from "@/components/layout/InstallableSite";
import { PrivacyNoticeGate } from "@/components/legal/PrivacyNoticeGate";
import { APPEARANCE_SCRIPT } from "@/lib/appearance";
import { getCompany } from "@/lib/company";
import { getOpeningSoon } from "@/lib/openingSoon";
import { env } from "@/lib/env";
import { brandMark } from "@ration/shared";

import "./globals.css";
import { word } from "@ration/shared/src/words";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

// Honest while Opening soon (waitlist build): the title and description search engines and shared
// links show say "Opening soon in Hyderabad" instead of "in minutes" until the first store opens.
export async function generateMetadata(): Promise<Metadata> {
  const soon = await getOpeningSoon();
  return {
    metadataBase: new URL(env.siteUrl),
    title: { default: soon.on ? `RationMart · Opening soon in ${soon.city}` : "RationMart · Groceries in minutes", template: "%s · RationMart" },
    description: soon.on ? word("app.freshGroceriesAndDailyEssentialsFrom", { city: soon.city }) : word("app.freshGroceriesAndDaily"),
    applicationName: "RationMart",
    // Added to the home screen, it opens full screen like an app (manifest.ts).
    appleWebApp: { capable: true, title: word("common.rationmart"), statusBarStyle: "default" },
    openGraph: { type: "website", siteName: "RationMart", locale: "en_IN", images: [{ url: "/logo.png", width: 512, height: 512, alt: word("common.rationmart") }] },
  };
}

// The browser bar takes the header's deep green in both modes; colorScheme lets form controls and
// scrollbars follow the page's data-theme (globals.css sets color-scheme per theme).
export const viewport: Viewport = { themeColor: "#123C2D", colorScheme: "light dark", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const company = await getCompany();
  return (
    // data-theme is set by the script below before the first paint (Light / Dark / Auto), so the
    // server's <html> differs from the browser's on purpose.
    <html lang="en" className={`${inter.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Theme build: the saved appearance applied before anything is drawn, so dark never flashes white. */}
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only z-50 rounded-lg bg-primary px-3 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-2 focus:top-2">{word("app.skipToContent")}</a>
        <Providers>
          <Header mark={brandMark(company)} />
          {/* web build: the home's "Hi" and categories continue the green header edge to edge (not
              inside the frame below), with their content on the same 1200 frame. */}
          <HomeBand />
          <main id="main" tabIndex={-1} className={`${FRAME} flex-1 pb-24 outline-none sm:pb-0`}>{children}</main>
          <Footer />
          <CartDrawer />
          <LocationModal />
          <WakeListener />
          <InstallableSite />
          <GetTheAppPopup />
          {/* The privacy notice at first login (DPDP Act): once per version, "I agree" saves the time. */}
          <PrivacyNoticeGate company={company} />
        </Providers>
      </body>
    </html>
  );
}
