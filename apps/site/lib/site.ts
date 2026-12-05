export const siteUrl = "https://fitmeproject.com";

export const appStoreUrl =
  process.env.NEXT_PUBLIC_APPSTORE_URL ||
  "https://apps.apple.com/us/app/id6741153628";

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
