import fs from "node:fs";
import path from "node:path";

const FRONTMATTER_REGEX = /---\s*(?<frontMatter>[\s\S]*?)\s*---/u;
const QUOTED_VALUE_REGEX = /^['"](?<value>.*)['"]$/u;

interface Metadata {
  publishedAt: string;
  summary: string;
  title: string;
}

export interface BlogPost {
  content: string;
  /** The post's cover in `public/blog`, when it has one. */
  cover: string | null;
  /** `md` posts are plain Markdown (with GFM tables); `mdx` may hold JSX. */
  format: "md" | "mdx";
  metadata: Metadata;
  slug: string;
}

const parseFrontmatter = (fileContent: string) => {
  const [, frontMatterBlock] = FRONTMATTER_REGEX.exec(fileContent) ?? [];

  if (frontMatterBlock === undefined) {
    throw new Error("Blog post is missing a frontmatter block");
  }

  const content = fileContent.replace(FRONTMATTER_REGEX, "").trim();
  const metadata: Partial<Metadata> & Record<string, string> = {};

  for (const line of frontMatterBlock.trim().split("\n")) {
    const [key, ...valueParts] = line.split(": ");

    metadata[key.trim()] = valueParts
      .join(": ")
      .trim()
      .replace(QUOTED_VALUE_REGEX, "$<value>");
  }

  // SAFETY: Repository-owned blog frontmatter supplies title, publishedAt and summary; each value is parsed as a string.
  return { content, metadata: metadata as Metadata };
};

const POST_EXTENSIONS = new Set([".md", ".mdx"]);

const coverOf = (publishedAt: string) => {
  const cover = `/blog/${publishedAt}.png`;

  return fs.existsSync(path.join(process.cwd(), "public", cover))
    ? cover
    : null;
};

const readPosts = (dir: string): BlogPost[] =>
  fs.readdirSync(dir).flatMap((file) => {
    const extension = path.extname(file);

    if (!POST_EXTENSIONS.has(extension)) {
      return [];
    }

    const { content, metadata } = parseFrontmatter(
      fs.readFileSync(path.join(dir, file), "utf-8")
    );

    return [
      {
        content,
        cover: coverOf(metadata.publishedAt),
        format: extension === ".md" ? ("md" as const) : ("mdx" as const),
        metadata,
        slug: path.basename(file, extension),
      },
    ];
  });

/** Every post, newest first; posts of one day by slug, as the old blog listed them. */
export const getBlogPosts = () =>
  readPosts(path.join(process.cwd(), "blog")).toSorted(
    (a, b) =>
      b.metadata.publishedAt.localeCompare(a.metadata.publishedAt) ||
      a.slug.localeCompare(b.slug)
  );

export const publishedDateFormatter = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  year: "numeric",
});
