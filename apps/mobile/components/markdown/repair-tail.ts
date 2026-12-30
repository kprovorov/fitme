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

/** Holds nothing but symbols, a list's number among them. */
const ONLY_MARKERS = /^(?:[\s>#*+\-=_|`~:]|\d{1,9}[.)])*$/u;

/** A number that may be a list's once its dot is there. */
const LIST_NUMBER = /^[\s>]*\d{1,9}$/u;

/** A line starting a block of its own, where no emphasis carries over to. */
const BLOCK_START = /^[\s>]*(?:\||(?:[-*+]|#{1,6}|\d{1,9}[.)])\s)/u;

/** A block that ends with its line. */
const HEADING = /^[\s>]*#{1,6}\s/u;

/** Nothing on it, in a quote or not. */
const BLANK = /^[\s>]*$/u;

const TABLE_ROW = /^\s*\|/u;

/**
 * Emphasis, code or a link opened with nothing in it yet, or being closed. A
 * bracket with a number after it is one too, as it may be a range's.
 */
const TRAILING_MARKERS = /(?:!(?=\[)|[*_`[<\\])+$|(?:^|\s)!$|\[\d+(?:\.\d+)?$/u;

/** Brackets just closed, which may be a link's or an image's. */
const TRAILING_BRACKETS = /(?<image>!?)\[(?<label>[^[\]]*)\]$/u;

/** Stands for a line break to `remend`, which closes nothing across a real one. */
const LINE_BREAK = "\uE000";

/** Brackets no link opens or closes with: escaped, or a range's (`[8, 12)`). */
const LITERAL_BRACKETS = /\\\[|\\\]|\[(?=\s|\d+(?:\.\d+)?,)/gu;

/** What stands for each of them, so none is taken for half a link. */
const BRACKET_STAND_INS = new Map([
  ["\\[", "\uE001"],
  ["\\]", "\uE002"],
  ["[", "\uE003"],
]);

const hideLiteralBrackets = (text: string) =>
  text.replaceAll(
    LITERAL_BRACKETS,
    (bracket) => BRACKET_STAND_INS.get(bracket) ?? bracket
  );

const showLiteralBrackets = (text: string) => {
  let shown = text;

  for (const [bracket, standIn] of BRACKET_STAND_INS) {
    shown = shown.replaceAll(standIn, bracket);
  }

  return shown;
};

/** The last code block's line it's opened on, and the one closing it, if any. */
const findLastFence = (lines: readonly string[]) => {
  let fence: { closedAt?: number; marker: string; openedAt: number } | null =
    null;

  for (const [index, line] of lines.entries()) {
    if (fence && fence.closedAt === undefined) {
      const text = line.replace(/^[ \t>]+/u, "").trimEnd();

      if (
        text.length >= fence.marker.length &&
        text === fence.marker.charAt(0).repeat(text.length)
      ) {
        fence.closedAt = index;
      }
    } else {
      const marker = FENCE_START.exec(line)?.groups?.marker;

      if (marker) {
        fence = { marker, openedAt: index };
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
    !BLANK.test(lines[start - 1] ?? "") &&
    !HEADING.test(lines[start - 1] ?? "")
  ) {
    start -= 1;
  }

  return start;
};

/** A closing marker only counts right after a character that isn't a space. */
const TRAILING_SPACE = /[\s\uE000]+$/u;

const closeInline = (lines: readonly string[]) =>
  remend(lines.join(LINE_BREAK).replace(TRAILING_SPACE, ""), {
    // Each would change text that is drawn as it is once it's complete.
    comparisonOperators: false,
    katex: false,
    linkMode: "text-only",
    setextHeadings: false,
    singleTilde: false,
    strikethrough: false,
  }).replaceAll(LINE_BREAK, "\n");

/** The line without what only opens or closes something at its end. */
const dropTrailingMarkers = (line: string): string => {
  const dropped = line
    .replace(TRAILING_BRACKETS, (_match, image: string, label: string) =>
      image ? "" : label
    )
    .replace(TRAILING_MARKERS, "");

  return dropped === line ? line : dropTrailingMarkers(dropped);
};

/**
 * The text with its end repaired. `isWriting` when more is still to come: a
 * number alone on the last line may then be a list's, so it waits for its dot.
 */
export const repairTail = (markdown: string, isWriting: boolean): string => {
  const lines = markdown.split("\n");
  const lastIndex = lines.length - 1;
  const fence = findLastFence(lines);

  if (fence?.closedAt === lastIndex) {
    return markdown;
  }

  if (fence && fence.closedAt === undefined) {
    const isHeld =
      fence.openedAt === lastIndex ||
      PARTIAL_FENCE_END.test(lines[lastIndex] ?? "");

    return isHeld ? [...lines.slice(0, -1), ""].join("\n") : markdown;
  }

  const textStart = fence?.closedAt === undefined ? 0 : fence.closedAt + 1;
  const text = holdTableStart(lines.slice(textStart)).map(hideLiteralBrackets);
  const lastLine = dropTrailingMarkers(text.at(-1) ?? "");

  const isHeld =
    ONLY_MARKERS.test(lastLine) || (isWriting && LIST_NUMBER.test(lastLine));

  const held = [...text.slice(0, -1), isHeld ? "" : lastLine];

  const blockStart = findLastBlock(held);

  return [
    ...lines.slice(0, textStart),
    ...held.slice(0, blockStart).map(showLiteralBrackets),
    showLiteralBrackets(closeInline(held.slice(blockStart))),
  ].join("\n");
};
