import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

import { getBlogPosts } from "./blog/utils";

const pages: { path: string; priority: number }[] = [
  { path: "", priority: 1 },
  { path: "/plugins", priority: 0.8 },
  { path: "/mcp", priority: 0.8 },
  { path: "/blog", priority: 0.7 },
  { path: "/creators", priority: 0.7 },
  { path: "/support", priority: 0.5 },
  { path: "/privacy", priority: 0.3 },
  { path: "/terms", priority: 0.3 },
  { path: "/creators/terms", priority: 0.3 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  return [
    ...pages.map((page) => ({
      changeFrequency: "monthly" as const,
      lastModified,
      priority: page.priority,
      url: `${siteUrl}${page.path}`,
    })),
    ...getBlogPosts().map((post) => ({
      changeFrequency: "monthly" as const,
      lastModified: new Date(post.metadata.publishedAt),
      priority: 0.6,
      url: `${siteUrl}/blog/${post.slug}`,
    })),
  ];
}
