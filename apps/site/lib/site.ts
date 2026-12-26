import type { AppStoreLinkLocation } from "@/lib/analytics";

export const siteUrl = "https://fitmeproject.com";

export const appStoreUrl =
  process.env.NEXT_PUBLIC_APPSTORE_URL ||
  "https://apps.apple.com/us/app/id6741153628";

/**
 * App Store Connect's provider token, which ties an install to the link that
 * brought it (App Analytics → Campaigns). Public: it's in every link.
 */
const appStoreProviderToken = process.env.NEXT_PUBLIC_APPSTORE_PROVIDER_TOKEN;

/**
 * The App Store URL one of the site's links opens: with the provider token,
 * App Store Connect's campaign parameters (`pt`, `ct` named `site-<location>`,
 * `mt=8`), so App Analytics counts the installs each link brings; without
 * it, the plain App Store URL.
 */
export const appStoreLinkUrl = (
  location: AppStoreLinkLocation,
  {
    providerToken = appStoreProviderToken,
    url = appStoreUrl,
  }: { providerToken?: string; url?: string } = {}
) => {
  const token = providerToken?.trim();

  if (!token) {
    return url;
  }

  if (!URL.canParse(url)) {
    // A malformed App Store URL keeps its plain link rather than failing
    // every page that renders one
    return url;
  }

  const link = new URL(url);

  link.searchParams.set("pt", token);
  // App Store Connect takes at most 40 characters
  link.searchParams.set("ct", `site-${location}`);
  link.searchParams.set("mt", "8");

  return link.toString();
};

export const supportEmail =
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@fitmeproject.com";

export const mcpServerUrl = "https://mcp.fitmeproject.com";

export const navLinks = [
  { href: "/#how-it-works", title: "How it works" },
  { href: "/#features", title: "Features" },
  { href: "/#faq", title: "FAQ" },
  { href: "/plugins", title: "Plugins" },
  { href: "/mcp", title: "MCP" },
];

export const footerLinks = [
  { href: "/blog", title: "Blog" },
  { href: "/plugins", title: "Plugins" },
  { href: "/mcp", title: "Fitme MCP" },
  { href: "/creators", title: "Creator program" },
  { href: "/support", title: "App support" },
  { href: "/privacy", title: "App privacy policy" },
  { href: "/terms", title: "Terms of use" },
];

export const socialLinks = [
  {
    href: process.env.NEXT_PUBLIC_TWITTER_URL,
    id: "twitter",
    label: "Fitme on X (Twitter)",
  },
  {
    href: process.env.NEXT_PUBLIC_THREADS_URL,
    id: "threads",
    label: "Fitme on Threads",
  },
  {
    href: process.env.NEXT_PUBLIC_INSTAGRAM_URL,
    id: "instagram",
    label: "Fitme on Instagram",
  },
].filter((link): link is typeof link & { href: string } => !!link.href);
