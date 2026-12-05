import { GoogleTagManager } from "@next/third-parties/google";

import "./globals.css";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import {
  Anton,
  IBM_Plex_Mono,
  Roboto,
  Roboto_Condensed,
} from "next/font/google";

import Footer from "@/components/footer";
import Header from "@/components/header";
import { siteUrl } from "@/lib/site";

const roboto = Roboto({
  subsets: ["latin"],
  variable: "--font-roboto",
  weight: ["400", "700"],
});

const robotoCondensed = Roboto_Condensed({
  style: "italic",
  subsets: ["latin"],
  variable: "--font-roboto-condensed",
  weight: "900",
});

const anton = Anton({
  subsets: ["latin"],
  variable: "--font-anton",
  weight: "400",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-plex-mono",
  weight: ["400", "600"],
});

const description =
  "Get a plan built around your goals and schedule. Track every set, see your progress, and chat with Arnold, an AI that knows your plan and workout history.";

export const metadata: Metadata = {
  description,
  itunes: {
    appId: process.env.NEXT_PUBLIC_APPSTORE_ID || "",
  },
  metadataBase: new URL(siteUrl),
  openGraph: {
    description,
    locale: "en_US",
    siteName: "Fitme",
    title: "Fitme — AI Workout Tracker & Fitness Coach for iPhone",
    type: "website",
    url: siteUrl,
  },
  title: {
    default: "Fitme — AI Workout Tracker & Fitness Coach for iPhone",
    template: "%s | Fitme — AI Gym Workout Tracker",
  },
  twitter: {
    card: "summary_large_image",
    description,
    title: "Fitme — AI Workout Tracker & Fitness Coach for iPhone",
  },
};

export const viewport: Viewport = {
  colorScheme: "light",
};

const RootLayout = ({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) => (
  <html
    className={`${roboto.variable} ${robotoCondensed.variable} ${anton.variable} ${plexMono.variable} motion-safe:scroll-smooth`}
    lang="en"
  >
    <GoogleTagManager gtmId={process.env.NEXT_PUBLIC_GTM_ID || ""} />
    <body className="antialiased">
      <a
        className="bg-primary text-primary-foreground text-body-emphasized fixed -top-20 left-3 z-100 rounded-full px-4 py-2 focus:top-3"
        href="#main-content"
      >
        Skip to content
      </a>
      <Header />
      <main className="flex min-h-screen w-full flex-col" id="main-content">
        {children}
      </main>
      <Footer />
      <Analytics />
      <SpeedInsights />
    </body>
  </html>
);

export default RootLayout;
