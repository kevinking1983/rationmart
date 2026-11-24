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
import { env } from "@/lib/env";

import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(env.siteUrl),
  title: { default: "RATION · Groceries in minutes", template: "%s · RATION" },
  description: "Fresh groceries and daily essentials delivered to your door in minutes.",
  applicationName: "RATION",
  // Added to the home screen, it opens full screen like an app (manifest.ts).
  appleWebApp: { capable: true, title: "RATION", statusBarStyle: "default" },
  openGraph: { type: "website", siteName: "RATION", locale: "en_IN", images: [{ url: "/logo.png", width: 512, height: 512, alt: "RATION" }] },
};

export const viewport: Viewport = { themeColor: "#123C2D", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only z-50 rounded-lg bg-primary px-3 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-2 focus:top-2">Skip to content</a>
        <Providers>
          <Header />
          <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 outline-none sm:px-6">{children}</main>
          <Footer />
          <CartDrawer />
          <LocationModal />
          <WakeListener />
          <InstallableSite />
          <GetTheAppPopup />
        </Providers>
      </body>
    </html>
  );
}
