import { IconArrowRight } from "@tabler/icons-react";
import type { Metadata } from "next";
import Link from "next/link";

import { PageHero } from "@/components/page-hero";
import { Section } from "@/components/section";

import { getBlogPosts, publishedDateFormatter } from "./utils";

const description =
  "Source-linked guides to choosing an iPhone workout planner and gym log, with practical comparisons and clear trade-offs.";

export const metadata: Metadata = {
  alternates: { canonical: "/blog" },
  description,
  openGraph: {
    description,
    title: "Workout Planning & Tracking Guides | Fitme Blog",
    url: "/blog",
  },
  title: { absolute: "Workout Planning & Tracking Guides | Fitme Blog" },
};

const BlogPage = () => {
  const posts = getBlogPosts();

  return (
    <>
      <PageHero
        description="Practical guides to workout planning and logging, with sources and trade-offs you can check for yourself."
        eyebrow="The Fitme blog"
        title="A clearer direction for your training."
      />
      <Section aria-label="Guides" className="pt-12 sm:pt-16">
        <ul className="grid grid-cols-1 gap-x-10 md:grid-cols-2">
          {posts.map((post) => {
            const href = `/blog/${encodeURIComponent(post.slug)}`;

            return (
              <li className="border-b" key={post.slug}>
                <article className="group relative flex h-full flex-col gap-3 py-8">
                  <time
                    className="text-footnote text-muted-foreground"
                    dateTime={post.metadata.publishedAt}
                  >
                    {publishedDateFormatter.format(
                      new Date(post.metadata.publishedAt)
                    )}
                  </time>
                  <h2 className="text-title-3-emphasized group-focus-within:text-primary group-hover:text-primary text-balance transition-colors">
                    <Link
                      className="focus-visible:after:ring-ring after:absolute after:-inset-x-2 after:inset-y-2 after:rounded-lg focus-visible:outline-hidden focus-visible:after:ring-2"
                      href={href}
                    >
                      {post.metadata.title}
                    </Link>
                  </h2>
                  <p className="text-subhead text-muted-foreground flex-1">
                    {post.metadata.summary}
                  </p>
                  <span
                    aria-hidden="true"
                    className="text-subhead-emphasized text-muted-foreground group-focus-within:text-primary group-hover:text-primary inline-flex items-center gap-1.5 transition-colors"
                  >
                    Read the guide
                    <IconArrowRight className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                  </span>
                </article>
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
};

export default BlogPage;
