import type { MDXComponents } from "mdx/types";
import Link from "next/link";
import type { ComponentProps } from "react";

import { ProseTable } from "@/components/prose-table";

/** A Markdown link: one of the site's own pages opens without a reload. */
const ProseLink = ({ children, href = "", ...props }: ComponentProps<"a">) =>
  href.startsWith("/") ? (
    <Link href={href} {...props}>
      {children}
    </Link>
  ) : (
    <a href={href} {...props}>
      {children}
    </a>
  );

const components: MDXComponents = { a: ProseLink, table: ProseTable };

/** What Markdown renders as in the `page.mdx` routes (`@next/mdx` reads this file). */
export const useMDXComponents = () => components;
