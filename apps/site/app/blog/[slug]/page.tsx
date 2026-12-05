import { IconArrowLeft } from "@tabler/icons-react";
import type { Metadata } from "next";
import { MDXRemote } from "next-mdx-remote-client/rsc";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import remarkGfm from "remark-gfm";

import { DownloadCta } from "@/components/download-cta";
import { ProseArticle } from "@/components/prose";
import { ProseTable } from "@/components/prose-table";
import { Eyebrow } from "@/components/section";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Container } from "@/components/ui/container";

import { getBlogPosts, publishedDateFormatter } from "../utils";

interface Props {
  params: Promise<{ slug: string }>;
}

const findPost = async ({ params }: Props) => {
  const { slug } = await params;
  const post = getBlogPosts().find((item) => item.slug === slug);

  if (!post) {
    notFound();
  }

  return post;
};

export const generateStaticParams = () =>
  getBlogPosts().map((post) => ({ slug: post.slug }));

export const dynamicParams = false;

export const generateMetadata = async (props: Props): Promise<Metadata> => {
  const post = await findPost(props);
  const { title, publishedAt, summary } = post.metadata;
  const url = `/blog/${encodeURIComponent(post.slug)}`;
  const images = post.cover ? [{ url: post.cover }] : undefined;

  return {
    alternates: { canonical: url },
    description: summary,
    openGraph: {
      description: summary,
      images,
      publishedTime: publishedAt,
      title,
      type: "article",
      url,
    },
    title: { absolute: title },
    twitter: {
      card: post.cover ? "summary_large_image" : "summary",
      description: summary,
      images: images?.map((image) => image.url),
      title,
    },
  };
};

const BlogPost = async (props: Props) => {
  const post = await findPost(props);

  return (
    <>
      <Container>
        <div className="mx-auto flex max-w-3xl flex-col gap-10 py-16 sm:py-20">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/">Fitme</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/blog">Blog</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{post.metadata.title}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <article className="flex flex-col gap-10">
            <header className="flex flex-col gap-5 border-b pb-10">
              <Eyebrow>Workout planning &amp; tracking</Eyebrow>
              <h1 className="sm:text-display-0 text-balance">
                {post.metadata.title}
              </h1>
              <time
                className="text-subhead text-muted-foreground"
                dateTime={post.metadata.publishedAt}
              >
                {publishedDateFormatter.format(
                  new Date(post.metadata.publishedAt)
                )}
              </time>
            </header>
            {post.cover ? (
              <Image
                alt=""
                className="rounded-card w-full"
                height={400}
                priority
                src={post.cover}
                width={800}
              />
            ) : null}
            <ProseArticle className="prose-table:text-subhead prose-th:text-left max-w-none">
              <MDXRemote
                options={{
                  mdxOptions: {
                    format: post.format,
                    remarkPlugins: [remarkGfm],
                  },
                }}
                components={{ table: ProseTable }}
                source={post.content}
              />
            </ProseArticle>
          </article>
          <Link
            className="text-body-emphasized text-foreground inline-flex min-h-11 items-center gap-2 self-start"
            href="/blog"
          >
            <IconArrowLeft aria-hidden="true" className="size-5" />
            All guides
          </Link>
        </div>
      </Container>
      <DownloadCta
        accent="Keep going with Arnold."
        description="A plan built around you. A record of every set. An AI that knows your training."
        eyebrow="Your next workout is waiting"
        title="Show up with a plan."
      />
    </>
  );
};

export default BlogPost;
