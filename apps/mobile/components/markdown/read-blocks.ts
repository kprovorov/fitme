import type { Node, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";

import { repairTail } from "./repair-tail";
import { getKeyFromMarkdown, padTableRows, resolveReference } from "./utils";

/** The writing cursor, at the end of a text still arriving. */
export const CURSOR = "▌";

/** A top-level paragraph, heading, list, table or code block. */
export interface MarkdownBlock {
  /** Where it starts in the text, so it's the same block as the text grows. */
  key: string;
  node: RootContent;
}

const parse = (markdown: string): RootContent[] =>
  fromMarkdown(markdown, {
    extensions: [gfmTable()],
    mdastExtensions: [
      gfmTableFromMarkdown(),
      resolveReference(),
      padTableRows(),
      getKeyFromMarkdown(),
    ],
  }).children;

/** A link's or image's address given apart from it, anywhere in the text. */
const DEFINITION = /^ {0,3}\[[^\]]+\]:/mu;

/**
 * Convert single newlines to hard breaks (two trailing spaces), so a line
 * Arnold ends is one on screen. Skips fenced code blocks, one still open too.
 */
const preserveNewlines = (markdown: string): string =>
  markdown.replaceAll(/```[\s\S]*?(?:```|$)|\n/gu, (match) =>
    match === "\n" ? "  \n" : match
  );

const startOf = (node: Node | undefined) => node?.position?.start.offset ?? 0;

const cursorNode = () => ({ key: "cursor", type: "cursor" }) as const;

/**
 * Puts the cursor after the last character: in the tree, since in the text it
 * could turn the `**` it follows back into symbols.
 */
const addCursor = (nodes: RootContent[]): RootContent[] => {
  let last: RootContent | undefined = nodes.at(-1);

  while (last) {
    if (last.type === "code") {
      last.value += CURSOR;

      return nodes;
    }

    if (
      last.type === "paragraph" ||
      last.type === "heading" ||
      last.type === "tableCell"
    ) {
      last.children.push(cursorNode());

      return nodes;
    }

    last = "children" in last ? last.children.at(-1) : undefined;
  }

  return [
    ...nodes,
    { children: [cursorNode()], key: "cursor-line", type: "paragraph" },
  ];
};

/**
 * Reads one text into its blocks, again each time it has grown. A block is
 * finished once another has started after it, and is then never read again:
 * its node stays the same object, so only the last one is drawn again
 * (FIT-1440, FIT-1446).
 */
export const createBlockReader = () => {
  let source = "";
  let finished: MarkdownBlock[] = [];
  let tailStart = 0;

  const toBlocks = (nodes: readonly RootContent[]): MarkdownBlock[] =>
    nodes.map((node) => ({
      key: String(tailStart + startOf(node)),
      node,
    }));

  return (markdown: string, isStreaming: boolean): MarkdownBlock[] => {
    const text = preserveNewlines(markdown);
    const isWhole = DEFINITION.test(text);

    if (isWhole || !text.startsWith(source)) {
      finished = [];
      tailStart = 0;
    }

    source = text;

    const readTail = () => {
      const tail = text.slice(tailStart);

      return parse(isStreaming ? repairTail(tail) : tail);
    };

    let nodes = readTail();

    if (nodes.length > 1 && !isWhole) {
      finished = [...finished, ...toBlocks(nodes.slice(0, -1))];
      tailStart += startOf(nodes.at(-1));
      nodes = readTail();
    }

    return [...finished, ...toBlocks(isStreaming ? addCursor(nodes) : nodes)];
  };
};
