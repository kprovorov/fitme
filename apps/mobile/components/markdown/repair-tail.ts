import remend from "remend";

/**
 * Text still arriving ends mid-Markdown: a `**` not closed yet, a table with
 * no delimiter row, a `-` that could become a list or an underline. Drawn as
 * it is, its symbols show for a moment and the layout changes once the rest
 * is there. This closes what has content already and holds the rest back
 * until it says what it is.
 */

/** A code fence, after the quote, bullet or number its block may sit in. */
const FENCE_START =
  /^(?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t])*(?<marker>`{3,}(?=[^`]*$)|~{3,})/u;

/** The first characters of a closing fence, which would show as code. */
const PARTIAL_FENCE_END = /^[ \t>]*(?:`+|~+)[ \t]*$/u;

/** Holds nothing but symbols, or a number that may be a list's. */
const ONLY_MARKERS = /^(?:[\s>#*+\-=_|`~:]|\d{1,9}(?:[.)]|$))*$/u;

/** A line starting a block of its own, where no emphasis carries over to. */
const BLOCK_START = /^\s*(?:[-*+>|]|#{1,6}\s|\d{1,9}[.)]\s)/u;

const TABLE_ROW = /^\s*\|/u;

/** Emphasis or code opened with nothing in it yet, or being closed. */
const TRAILING_MARKERS = /(?:\\?[*_`]+|!?\[|(?:^|\s)!|<|\\)$/u;

/** Brackets just closed, which may be a link's or an image's. */
const TRAILING_BRACKETS = /(?<image>!?)\[(?<label>[^[\]]*)\]$/u;

/** Whether the text ends inside a code block, and the line it's opened on. */
const findOpenFence = (lines: readonly string[]) => {
  let fence: { index: number; marker: string } | null = null;

  for (const [index, line] of lines.entries()) {
    if (fence) {
      const end = line.replace(/^[ \t>]+/u, "").trimEnd();

      if (
        end.length >= fence.marker.length &&
        end === fence.marker.charAt(0).repeat(end.length)
      ) {
        fence = null;
      }
    } else {
      const marker = FENCE_START.exec(line)?.groups?.marker;

      if (marker) {
        fence = { index, marker };
      }
    }
  }

  return fence;
};

/** A table is one only from its delimiter row on: its rows are held till then. */
const holdTableStart = (lines: readonly string[]) => {
  const isTerminated = lines.at(-1)?.trim() === "";
  const end = isTerminated ? lines.length - 1 : lines.length;
  let start = end;

  while (start > 0 && TABLE_ROW.test(lines[start - 1] ?? "")) {
    start -= 1;
  }

  const rows = end - start;
  const isPending = rows === 1 || (rows === 2 && !isTerminated);

  return isPending ? [...lines.slice(0, start), ""] : lines;
};

/** Where the paragraph, item, heading or row the text ends in starts. */
const findLastBlock = (lines: readonly string[]) => {
  let start = lines.length - 1;

  while (
    start > 0 &&
    !BLOCK_START.test(lines[start] ?? "") &&
    lines[start - 1]?.trim()
  ) {
    start -= 1;
  }

  return start;
};

const closeInline = (text: string) =>
  remend(text, {
    // Each would change text that is drawn as it is once it's complete.
    comparisonOperators: false,
    katex: false,
    linkMode: "text-only",
    setextHeadings: false,
    singleTilde: false,
    strikethrough: false,
  });

export const repairTail = (markdown: string): string => {
  const lines = markdown.split("\n");
  const fence = findOpenFence(lines);
  const lastLine = lines.at(-1) ?? "";

  if (fence) {
    const isOpening = fence.index === lines.length - 1;

    return isOpening || PARTIAL_FENCE_END.test(lastLine)
      ? [...lines.slice(0, -1), ""].join("\n")
      : markdown;
  }

  const held = [...holdTableStart(lines)];

  const end = (held.pop() ?? "")
    .replace(TRAILING_BRACKETS, (_match, image: string, label: string) =>
      image ? "" : label
    )
    .replace(TRAILING_MARKERS, "");

  held.push(ONLY_MARKERS.test(end) ? "" : end);

  const start = findLastBlock(held);

  return [
    ...held.slice(0, start),
    closeInline(held.slice(start).join("\n")),
  ].join("\n");
};
