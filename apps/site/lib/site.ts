export const siteUrl = "https://fitmeproject.com";

export const appStoreUrl =
  process.env.NEXT_PUBLIC_APPSTORE_URL ||
  "https://apps.apple.com/us/app/id6741153628";

export const supportEmail =
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@fitmeproject.com";

export const mcpServerUrl = "https://mcp.fitmeproject.com";

export const navLinks = [
  { href: "/#plan", title: "Plan" },
  { href: "/#track", title: "Track" },
  { href: "/#ai", title: "AI" },
  { href: "/#download", title: "Download" },
];

export const footerColumns = [
  {
    links: [
      { href: "/#plan", title: "Plan" },
      { href: "/#track", title: "Track" },
      { href: "/#ai", title: "AI" },
      { href: "/#download", title: "Download" },
      { href: "/blog", title: "Blog" },
      { href: "/support", title: "Support" },
    ],
    title: "Product",
  },
  {
    links: [
      { href: "/plugins", title: "Plugins" },
      { href: "/mcp", title: "MCP Server" },
      { href: "/privacy", title: "Privacy Policy" },
      { href: "/terms", title: "Terms of Service" },
    ],
    title: "Company",
  },
];

export const socialLinks = [
  {
    href: process.env.NEXT_PUBLIC_TWITTER_URL,
    id: "twitter",
    title: "X / Twitter",
  },
  {
    href: process.env.NEXT_PUBLIC_THREADS_URL,
    id: "threads",
    title: "Threads",
  },
  {
    href: process.env.NEXT_PUBLIC_INSTAGRAM_URL,
    id: "instagram",
    title: "Instagram",
  },
].filter((link): link is typeof link & { href: string } => !!link.href);
