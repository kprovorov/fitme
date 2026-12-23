import type { Metadata } from "next";

interface PageMetadataOptions {
  description: string;
  path: string;
  title: string;
}

/** A text page's metadata: one title and description for the tab, search and link previews. */
export const pageMetadata = ({
  description,
  path,
  title,
}: PageMetadataOptions): Metadata => ({
  alternates: { canonical: path },
  description,
  openGraph: { description, title, url: path },
  title,
});
