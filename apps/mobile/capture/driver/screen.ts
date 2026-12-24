/**
 * What the screen shows, from Maestro's view hierarchy (`maestro hierarchy`,
 * bounds in points), checked against a Scene's expectation: the elements it
 * must show whole inside the visible area (below the status bar, above the
 * tab bar), its list read from the first item in order, and nothing drawn
 * over them.
 */
import { z } from "zod";

import type { ExpectedElement, SceneExpectation } from "../server/scene";
import type { AttemptProblem } from "./reasons";

export interface Bounds {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

/** One element of the hierarchy, in drawing order (a later one is on top). */
export interface ScreenElement {
  /** The indices of every element it sits inside. */
  readonly ancestors: readonly number[];
  readonly bounds: Bounds;
  /** Its test id (React Native's `testID`, iOS's accessibility identifier). */
  readonly testId: string;
  readonly index: number;
  /** What VoiceOver reads for it, or its text. */
  readonly label: string;
}

interface HierarchyNode {
  readonly attributes: Readonly<Record<string, string | undefined>>;
  readonly children: readonly HierarchyNode[];
}

const hierarchyNodeSchema: z.ZodType<HierarchyNode> = z.lazy(() =>
  z.object({
    attributes: z.record(z.string(), z.string().optional()),
    children: z.array(hierarchyNodeSchema).default([]),
  })
);

const BOUNDS =
  /^\[(?<left>-?\d+),(?<top>-?\d+)\]\[(?<right>-?\d+),(?<bottom>-?\d+)\]$/u;

const boundsOf = (text: string | undefined): Bounds | null => {
  const groups = BOUNDS.exec(text ?? "")?.groups;

  if (!groups) {
    return null;
  }

  return {
    bottom: Number(groups.bottom),
    left: Number(groups.left),
    right: Number(groups.right),
    top: Number(groups.top),
  };
};

/** The hierarchy as a flat list in drawing order, each with its ancestors. */
export const parseHierarchy = (json: string): ScreenElement[] => {
  const root = hierarchyNodeSchema.parse(JSON.parse(json));
  const elements: ScreenElement[] = [];

  const visit = (node: HierarchyNode, ancestors: readonly number[]) => {
    const bounds = boundsOf(node.attributes.bounds);
    const { accessibilityText, text, title } = node.attributes;
    const index = elements.length;

    if (bounds) {
      elements.push({
        ancestors,
        bounds,
        index,
        label: (accessibilityText || title || text || "").trim(),
        testId: node.attributes["resource-id"] ?? "",
      });
    }

    for (const child of node.children) {
      visit(child, bounds ? [...ancestors, index] : ancestors);
    }
  };

  visit(root, []);

  return elements;
};

/** The screen in points: the iPhone 18 Pro's. */
export const SCREEN = { height: 874, width: 402 } as const;

/** The status bar's height, and the home indicator's at the bottom. */
const STATUS_BAR_HEIGHT = 54;
const HOME_INDICATOR_HEIGHT = 34;

/**
 * Where content shows whole: below the status bar and above the tab bar,
 * found by its items' labels (the tab titles in the App language) in the
 * screen's lower half, or the home indicator on a screen without one.
 */
export const visibleArea = (
  elements: readonly ScreenElement[],
  tabTitles: readonly string[]
): Bounds => {
  const titles = new Set(tabTitles);

  const tabTops = elements.flatMap(({ bounds, label }) =>
    titles.has(label) && bounds.top > SCREEN.height / 2 ? [bounds.top] : []
  );

  // The Conversation scrolls under the glass navigation bar and composer.
  const title = elements.find(({ testId }) => testId === "arnold-title");
  const composer = elements.find(({ testId }) => testId === "composer-field");

  if (title && composer) {
    tabTops.push(composer.bounds.top);
  }

  return {
    bottom:
      tabTops.length > 0
        ? Math.min(...tabTops)
        : SCREEN.height - HOME_INDICATOR_HEIGHT,
    left: 0,
    right: SCREEN.width,
    top:
      title && composer
        ? Math.max(STATUS_BAR_HEIGHT, title.bounds.bottom)
        : STATUS_BAR_HEIGHT,
  };
};

/**
 * A label with every kind of space as the plain one. The Scenes work their
 * labels out in Node, whose language data can put another no-break space in a
 * date than iOS's does (Ukrainian's `2026 р.`), which nobody sees or hears.
 */
const withPlainSpaces = (label: string) => label.replaceAll(/\s/gu, " ");

/**
 * An element showing `expected`: its label, or its label and a comma, with
 * the test id it must have; by its test id alone when it has no label.
 */
const shows = (element: ScreenElement, expected: ExpectedElement) => {
  if (expected.testId !== undefined && element.testId !== expected.testId) {
    return false;
  }

  if (expected.label === undefined) {
    return true;
  }

  const shown = withPlainSpaces(element.label);
  const label = withPlainSpaces(expected.label);

  return shown === label || shown.startsWith(`${label},`);
};

const inside = (inner: Bounds, outer: Bounds) =>
  inner.left >= outer.left &&
  inner.right <= outer.right &&
  inner.top >= outer.top &&
  inner.bottom <= outer.bottom;

const overlaps = (a: Bounds, b: Bounds) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const hasArea = ({ bottom, left, right, top }: Bounds) =>
  right > left && bottom > top;

const setRow = /^set-row-(?<number>\d+)$/u;

// iOS exposes a swipeable row's marker beside the cells. Maestro can
// retain the anonymous swipe container as the marker's next sibling,
// several levels above the actual fields. Only follow that exact branch.
const followsRow = (
  elements: readonly ScreenElement[],
  row: ScreenElement,
  cell: ScreenElement
) => {
  if (!setRow.test(row.testId) || cell.index <= row.index) {
    return false;
  }

  const parent = row.ancestors.at(-1);

  if (cell.ancestors.at(-1) === parent) {
    return true;
  }

  const swipe = elements[row.index + 1];

  return (
    swipe !== undefined &&
    swipe.ancestors.at(-1) === parent &&
    swipe.testId === "" &&
    swipe.label === "" &&
    inside(swipe.bounds, row.bounds) &&
    inside(row.bounds, swipe.bounds) &&
    cell.ancestors.includes(swipe.index)
  );
};

const isFlatCell = (
  elements: readonly ScreenElement[],
  row: ScreenElement,
  cell: ScreenElement
) =>
  hasArea(cell.bounds) &&
  inside(cell.bounds, row.bounds) &&
  followsRow(elements, row, cell);

/** What a screen check found: its problems, and the media it shows. */
export interface ScreenCheck {
  /**
   * Where each `visible` element found whole is drawn (`drawnBounds`), by its
   * id, in points.
   */
  readonly bounds: ReadonlyMap<string, Bounds>;
  /** The paths of the images the expected elements on screen show. */
  readonly media: readonly string[];
  readonly problems: readonly AttemptProblem[];
  /** The expected elements found on screen, for the overlay check. */
  readonly shown: readonly ScreenElement[];
}

/**
 * The `visible` elements: each whole inside the area somewhere, and one that
 * must sit inside another expected element inside the one found for it.
 */
const checkVisible = (
  elements: readonly ScreenElement[],
  expected: readonly ExpectedElement[],
  area: Bounds
) => {
  const problems: AttemptProblem[] = [];
  const shown: ScreenElement[] = [];
  const media: string[] = [];
  const foundById = new Map<string, ScreenElement>();

  for (const item of expected) {
    const container =
      item.within === undefined ? undefined : foundById.get(item.within);

    // In the area at least in part: the tab bar's own title, which can
    // read the same as a screen's, is never the screen's content.
    const found = elements.filter(
      (element) =>
        shows(element, item) &&
        hasArea(element.bounds) &&
        overlaps(element.bounds, area) &&
        (item.within === undefined ||
          (container !== undefined &&
            (element.ancestors.includes(container.index) ||
              isFlatCell(elements, container, element))))
    );

    // Whole in the area, and an element with text of its own drawn whole:
    // text scrolled under a row pinned above its scroll view can't be read.
    const whole = found.find(
      (element) =>
        inside(element.bounds, area) &&
        (element.label === "" || isDrawnWhole(elements, element))
    );

    if (whole) {
      shown.push(whole);
      foundById.set(item.id, whole);

      media.push(...item.media);
    } else {
      problems.push(
        found.length === 0
          ? {
              message: `"${item.id}" isn't on screen`,
              reason: "missing-content",
            }
          : {
              detail: item.id === "request" ? "request-clipped" : undefined,
              message: `"${item.id}" is cut off`,
              reason: "clipped",
            }
      );
    }
  }

  // Where each is drawn: a clip scrolled partly under a pinned row is
  // checked for detail below it only.
  const bounds = new Map(
    [...foundById].map(
      ([id, element]) =>
        [id, drawnBounds(elements, element) ?? element.bounds] as const
    )
  );

  // What each expected element found is drawn over on purpose (`over`).
  const expectedCells = new Set(shown);
  const drawnOver = new Map<number, Set<number>>();

  for (const item of expected) {
    const overlay = foundById.get(item.id);

    // The row's own fields and their children aren't overlays. The native
    // 44 pt menu button extends slightly outside the 40 pt row.
    const number = overlay && setRow.exec(overlay.testId)?.groups?.number;

    if (overlay && number) {
      const cells = elements.filter(
        (cell) =>
          (isFlatCell(elements, overlay, cell) &&
            (expectedCells.has(cell) ||
              /^\d+(?:[.,]\d+)?$/u.test(cell.label) ||
              cell.testId === `set-number-${number}` ||
              cell.testId === `set-reps-input-${number}` ||
              cell.testId === `set-weight-input-${number}`)) ||
          (cell.testId === `set-menu-${number}` &&
            followsRow(elements, overlay, cell) &&
            overlaps(cell.bounds, overlay.bounds))
      );

      drawnOver.set(overlay.index, new Set(cells.map((cell) => cell.index)));
    }

    const target =
      item.over === undefined ? undefined : foundById.get(item.over);

    if (overlay && target) {
      drawnOver.set(
        target.index,
        (drawnOver.get(target.index) ?? new Set()).add(overlay.index)
      );
    }
  }

  return { bounds, drawnOver, media, problems, shown };
};

/**
 * The list's rows on screen, top to bottom, each with the item it shows.
 * A row takes the first item at or after the one the row above it took, so
 * two items with the same name (two translations that read alike) are two
 * rows, not the first one twice; a row showing only an earlier item keeps
 * that one, for the order check to name.
 */
const firstShown = (
  element: ScreenElement,
  items: readonly ExpectedElement[],
  from: number
) => {
  for (let index = from; index < items.length; index += 1) {
    const item = items[index];

    if (item && shows(element, item)) {
      return index;
    }
  }

  return -1;
};

const matchRows = (
  elements: readonly ScreenElement[],
  items: readonly ExpectedElement[],
  area: Bounds
) => {
  const candidates = elements
    .filter(
      (element) =>
        hasArea(element.bounds) &&
        overlaps(element.bounds, area) &&
        items.some((item) => shows(element, item))
    )
    .toSorted((a, b) => a.bounds.top - b.bounds.top);

  const rows: { element: ScreenElement; position: number }[] = [];
  let next = 0;

  for (const element of candidates) {
    const ahead = firstShown(element, items, next);
    const position = ahead === -1 ? firstShown(element, items, 0) : ahead;

    rows.push({ element, position });
    next = Math.max(next, position + 1);
  }

  return rows;
};

/**
 * The list: the items on screen, top to bottom, must be its own from the
 * first, in order with none skipped, and its first `required` whole inside
 * the area. Every item on screen counts for its media, a row half under the
 * tab bar included, since its image shows too.
 */
const checkList = (
  elements: readonly ScreenElement[],
  list: NonNullable<SceneExpectation["list"]>,
  area: Bounds
) => {
  const problems: AttemptProblem[] = [];

  const rows = matchRows(elements, list.items, area);

  const positions = [...new Set(rows.map(({ position }) => position))];

  for (const [order, position] of positions.entries()) {
    if (position !== order) {
      const expected = list.items[order];
      problems.push({
        message: `the list shows item ${position + 1} where "${expected?.id ?? order + 1}" belongs`,
        reason: "missing-content",
      });
      break;
    }
  }

  const shown: ScreenElement[] = [];

  for (const [position, item] of list.items.slice(0, list.required).entries()) {
    const found = rows.filter((row) => row.position === position);
    const whole = found.find(({ element }) => inside(element.bounds, area));

    if (whole) {
      shown.push(whole.element);
    } else {
      problems.push(
        found.length === 0
          ? {
              message: `"${item.id}" isn't on screen`,
              reason: "missing-content",
            }
          : { message: `"${item.id}" is cut off`, reason: "clipped" }
      );
    }
  }

  const media = positions.flatMap(
    (position) => list.items[position]?.media ?? []
  );

  return { media, problems, shown };
};

/** How thin a scroll indicator's bar is, in points. */
const SCROLL_BAR_THICKNESS = 4;

/**
 * Whether `element` is a scroll view's indicator: an element holding nothing
 * but its thin bar, which iOS lays over the content beside it whether or not
 * the content runs past the screen.
 */
const isScrollIndicator = (
  elements: readonly ScreenElement[],
  element: ScreenElement
) => {
  const children = elements.filter(
    ({ ancestors }) => ancestors.at(-1) === element.index
  );

  return (
    children.length > 0 &&
    children.every(
      ({ bounds }) =>
        bounds.right - bounds.left <= SCROLL_BAR_THICKNESS ||
        bounds.bottom - bounds.top <= SCROLL_BAR_THICKNESS
    )
  );
};

/** Whether `bounds` covers the whole screen: a window or toolbar, not an overlay. */
const coversScreen = ({ bottom, left, right, top }: Bounds) =>
  left <= 0 && top <= 0 && right >= SCREEN.width && bottom >= SCREEN.height;

/**
 * The scroll view an element scrolls in, if any: the parent of the scrolled
 * content, its nearest ancestor running past the screen together with every
 * one above it that does too (a ScrollView's content view and its content
 * container both run past). Its scroll indicators sit in it beside the
 * content, over the rows, and are the list's own, never an overlay.
 */
const scrollViewOf = (
  elements: readonly ScreenElement[],
  target: ScreenElement
): number | null => {
  const runsPast = (position: number) => {
    const bounds = elements[target.ancestors[position] ?? -1]?.bounds;

    return bounds !== undefined && bounds.bottom > SCREEN.height;
  };

  let content = target.ancestors.findLastIndex((_index, position) =>
    runsPast(position)
  );

  while (content > 0 && runsPast(content - 1)) {
    content -= 1;
  }

  return content > 0 ? (target.ancestors[content - 1] ?? null) : null;
};

/**
 * The part of `element` drawn on screen: within the frame of the scroll view
 * it scrolls in, if any, since content scrolled past that frame's edge
 * (under a row pinned above the scroll view) isn't drawn there. `null` when
 * none of it is.
 */
const drawnBounds = (
  elements: readonly ScreenElement[],
  element: ScreenElement
): Bounds | null => {
  const frame = elements[scrollViewOf(elements, element) ?? -1]?.bounds;

  if (frame === undefined) {
    return element.bounds;
  }

  const drawn = {
    bottom: Math.min(element.bounds.bottom, frame.bottom),
    left: Math.max(element.bounds.left, frame.left),
    right: Math.min(element.bounds.right, frame.right),
    top: Math.max(element.bounds.top, frame.top),
  };

  return hasArea(drawn) ? drawn : null;
};

/** Whether all of `element` is drawn (`drawnBounds`). */
const isDrawnWhole = (
  elements: readonly ScreenElement[],
  element: ScreenElement
) => {
  const drawn = drawnBounds(elements, element);

  return drawn !== null && inside(element.bounds, drawn);
};

/**
 * Something drawn over an expected element: a later element with text of
 * its own, outside it, its ancestors and the scroll view it scrolls in,
 * over any part of it (an alert, a sheet, a toast, the keyboard over its
 * text or its image). Not what iOS lays over every screen: a window or
 * toolbar spanning it whole, or the list's own scroll indicators; nor an
 * expected element the Scene shows `over` it on purpose (a badge over a
 * clip), or what's inside one. `drawnOver` holds those, by the index of the
 * element they're over. Only the part of it drawn counts (`drawnBounds`):
 * content scrolled under a row pinned above its scroll view isn't over it.
 */
const checkOverlays = (
  elements: readonly ScreenElement[],
  shown: readonly ScreenElement[],
  drawnOver: ReadonlyMap<number, ReadonlySet<number>>
): AttemptProblem[] => {
  const isDrawnOver = (target: ScreenElement, other: ScreenElement) => {
    const allowed = drawnOver.get(target.index);

    return (
      allowed !== undefined &&
      (allowed.has(other.index) ||
        other.ancestors.some((index) => allowed.has(index)))
    );
  };

  const covered = shown.filter((target) => {
    const scrollView = scrollViewOf(elements, target);

    return elements.some((other) => {
      if (
        other.index <= target.index ||
        other.label === "" ||
        isDrawnOver(target, other) ||
        other.ancestors.includes(target.index) ||
        target.ancestors.includes(other.index) ||
        (scrollView !== null && other.ancestors.includes(scrollView)) ||
        !hasArea(other.bounds) ||
        coversScreen(other.bounds) ||
        isScrollIndicator(elements, other)
      ) {
        return false;
      }

      const drawn = drawnBounds(elements, other);

      return drawn !== null && overlaps(drawn, target.bounds);
    });
  });

  return covered.length === 0
    ? []
    : [
        {
          detail: covered.some(({ testId }) => setRow.test(testId))
            ? "set-row-covered"
            : undefined,
          message: `${covered.length} expected elements are covered by something drawn over them`,
          reason: "overlay",
        },
      ];
};

/**
 * The `absent` elements: none of them anywhere in the visible area, even in
 * part, since each tells the Scene's state from another one.
 */
const checkAbsent = (
  elements: readonly ScreenElement[],
  absent: readonly ExpectedElement[],
  area: Bounds
): AttemptProblem[] =>
  absent.flatMap((item) =>
    elements.some(
      (element) => shows(element, item) && overlaps(element.bounds, area)
    )
      ? [
          {
            message: `"${item.id}" is on screen, which the Scene must not show`,
            reason: "missing-content" as const,
          },
        ]
      : []
  );

/** Checks the screen against a Scene's expectation. */
export const checkScreen = (
  elements: readonly ScreenElement[],
  expectation: SceneExpectation,
  tabTitles: readonly string[]
): ScreenCheck => {
  const area = visibleArea(elements, tabTitles);
  const visible = checkVisible(elements, expectation.visible, area);

  const list = expectation.list
    ? checkList(elements, expectation.list, area)
    : { media: [], problems: [], shown: [] };

  const shown = [...visible.shown, ...list.shown];

  return {
    bounds: visible.bounds,
    media: [...visible.media, ...list.media],
    problems: [
      ...visible.problems,
      ...list.problems,
      ...checkAbsent(elements, expectation.absent ?? [], area),
      ...checkOverlays(elements, shown, visible.drawnOver),
    ],
    shown,
  };
};
