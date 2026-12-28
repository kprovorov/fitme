import { GoogleTagManager } from "@next/third-parties/google";

import "./globals.css";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Nunito_Sans } from "next/font/google";

import { CookieBanner } from "@/components/cookie-banner";
import Footer from "@/components/footer";
import Header from "@/components/header";
import { siteUrl } from "@/lib/site";

const nunitoSans = Nunito_Sans({
  subsets: ["latin"],
  variable: "--font-nunito-sans",
  weight: ["400", "600", "700", "800"],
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
  colorScheme: "dark",
};

const RootLayout = ({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) => (
  <html
    className={`${nunitoSans.variable} ${plexMono.variable} motion-safe:scroll-smooth`}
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
      {/* Early, so a keyboard or screen reader reaches it before the page */}
      <CookieBanner />
      <Header />
      <main className="flex min-h-screen w-full flex-col" id="main-content">
        {children}
      </main>
      <Footer />
      <SpeedInsights />
    </body>
  </html>
);

export default RootLayout;
