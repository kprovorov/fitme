import type { Node, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTable } from "micromark-extension-gfm-table";

import { repairTail } from "./repair-tail";
import type { TextState } from "./types";
import { getKeyFromMarkdown, padTableRows, resolveReference } from "./utils";

/** The writing cursor, at the end of a text still arriving. */
export const CURSOR = "▌";

/** A top-level paragraph, heading, list, table or code block. */
interface MarkdownBlock {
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

/** A code block, closed or still open to the end of the text, or a newline. */
const CODE_OR_NEWLINE = /[ \t]*```[\s\S]*?```|^[ \t]*```[\s\S]*|\n/gmu;

/**
 * Convert single newlines to hard breaks (two trailing spaces), so a line
 * Arnold ends is one on screen. Skips fenced code blocks.
 */
const preserveNewlines = (markdown: string): string =>
  markdown.replaceAll(CODE_OR_NEWLINE, (match) =>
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

    // Only what's written has a position: the cells a row still misses don't
    last =
      "children" in last
        ? last.children.findLast(({ position }) => position)
        : undefined;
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
      key: node.position ? String(tailStart + startOf(node)) : "cursor",
      node,
    }));

  return (markdown: string, state: TextState): MarkdownBlock[] => {
    const text = preserveNewlines(markdown);
    // An address can be for a link in any block, so they're read together
    const hasDefinitions = DEFINITION.test(text);

    if (hasDefinitions || !text.startsWith(source)) {
      finished = [];
      tailStart = 0;
    }

    source = text;

    const readTail = () => {
      const tail = text.slice(tailStart);

      return parse(
        state === "done" ? tail : repairTail(tail, state === "writing")
      );
    };

    let nodes = readTail();

    if (nodes.length > 1 && !hasDefinitions) {
      // Kept for good, so from the text as it is: nothing is left to repair
      // once another block has started
      const written = parse(text.slice(tailStart));
      const last = written[nodes.length - 1];

      if (last) {
        finished = [
          ...finished,
          ...toBlocks(written.slice(0, nodes.length - 1)),
        ];
        tailStart += startOf(last);
        nodes = readTail();
      }
    }

    return [
      ...finished,
      ...toBlocks(state === "writing" ? addCursor(nodes) : nodes),
    ];
  };
};
