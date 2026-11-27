import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";

import { WakeListener } from "@/components/ai/WakeListener";
import { Providers } from "@/components/providers";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { LocationModal } from "@/components/location/LocationModal";
import { Footer } from "@/components/layout/Footer";
import { GetTheAppPopup } from "@/components/layout/GetTheApp";
import { Header } from "@/components/layout/Header";
import { InstallableSite } from "@/components/layout/InstallableSite";
import { PrivacyNoticeGate } from "@/components/legal/PrivacyNoticeGate";
import { getCompany } from "@/lib/company";
import { env } from "@/lib/env";
import { brandMark } from "@ration/shared";

import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(env.siteUrl),
  title: { default: "RationMart · Groceries in minutes", template: "%s · RationMart" },
  description: "Fresh groceries and daily essentials delivered to your door in minutes.",
  applicationName: "RationMart",
  // Added to the home screen, it opens full screen like an app (manifest.ts).
  appleWebApp: { capable: true, title: "RationMart", statusBarStyle: "default" },
  openGraph: { type: "website", siteName: "RationMart", locale: "en_IN", images: [{ url: "/logo.png", width: 512, height: 512, alt: "RationMart" }] },
};

export const viewport: Viewport = { themeColor: "#123C2D", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const company = await getCompany();
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only z-50 rounded-lg bg-primary px-3 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-2 focus:top-2">Skip to content</a>
        <Providers>
          <Header mark={brandMark(company)} />
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 outline-none sm:px-6">{children}</main>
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
