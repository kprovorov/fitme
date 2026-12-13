import { describe, expect, it } from "@jest/globals";

import {
  checkScreen,
  parseHierarchy,
  visibleArea,
} from "~/capture/driver/screen";
import type { SceneExpectation } from "~/capture/server/scene";

interface Node {
  label?: string;
  bounds: string;
  children?: Node[];
  /** Its test id, as Maestro names an iOS accessibility identifier. */
  id?: string;
}

/** A hierarchy as `maestro hierarchy` prints it, from a tree of nodes. */
const hierarchy = (children: Node[]) => {
  const toJson = ({
    bounds,
    children: nested = [],
    id = "",
    label = "",
  }: Node): unknown => ({
    attributes: {
      accessibilityText: label,
      bounds,
      "resource-id": id,
      text: "",
      title: "",
    },
    children: nested.map(toJson),
  });

  return JSON.stringify(
    toJson({
      bounds: "[0,0][402,874]",
      children: [{ bounds: "[0,0][402,874]", children }],
    })
  );
};

const TABS = ["Workout", "History", "Arnold AI", "Library"];

/** The tab bar: four labelled buttons at the bottom of the screen. */
const TAB_BAR: Node[] = TABS.map((label, index) => ({
  bounds: `[${20 + index * 90},800][${100 + index * 90},850]`,
  label,
}));

/** A row of the list, `top` points from the top, 70 tall. */
const row = (label: string, top: number): Node => ({
  bounds: `[16,${top}][386,${top + 70}]`,
  children: [{ bounds: `[80,${top + 10}][300,${top + 30}]`, label: "inner" }],
  label: `${label}, Chest`,
});

const EXPECTATION: SceneExpectation = {
  video: null,
  list: {
    items: ["A", "B", "C", "D"].map((label) => ({
      id: `slug-${label.toLowerCase()}`,
      label,
      media: `/media/${label}.jpg`,
    })),
    required: 2,
  },
  visible: [{ id: "title", label: "Library", media: null }],
};

const TITLE: Node = { bounds: "[150,60][250,90]", label: "Library" };

const check = (nodes: Node[]) =>
  checkScreen(parseHierarchy(hierarchy(nodes)), EXPECTATION, TABS);

describe("the screen check", () => {
  it("passes the list from its first item, in order, with the media on screen", () => {
    const result = check([
      TITLE,
      row("A", 200),
      row("B", 280),
      row("C", 760),
      ...TAB_BAR,
    ]);

    expect(result.problems).toEqual([]);
    // C is half under the tab bar: its image shows, so it counts.
    expect(result.media).toEqual([
      "/media/A.jpg",
      "/media/B.jpg",
      "/media/C.jpg",
    ]);
  });

  it("finds the visible area between the status bar and the tab bar", () => {
    expect(visibleArea(parseHierarchy(hierarchy(TAB_BAR)), TABS)).toEqual({
      bottom: 800,
      left: 0,
      right: 402,
      top: 54,
    });
    expect(visibleArea(parseHierarchy(hierarchy([])), TABS).bottom).toBe(840);
  });

  it("fails a required item cut off by the tab bar", () => {
    const result = check([TITLE, row("A", 600), row("B", 760), ...TAB_BAR]);

    expect(result.problems).toEqual([
      { message: '"slug-b" is cut off', reason: "clipped" },
    ]);
  });

  it("fails a list that doesn't start at its first item, or skips one", () => {
    expect(
      check([TITLE, row("B", 200), row("C", 280), ...TAB_BAR]).problems
    ).toContainEqual({
      message: 'the list shows item 2 where "slug-a" belongs',
      reason: "missing-content",
    });
    expect(
      check([TITLE, row("A", 200), row("C", 280), ...TAB_BAR]).problems
    ).toContainEqual({
      message: 'the list shows item 3 where "slug-b" belongs',
      reason: "missing-content",
    });
  });

  it("matches each row once in order when two items share a name", () => {
    const twins: SceneExpectation = {
      video: null,
      list: {
        items: ["slug-a", "slug-b", "slug-c"].map((id, index) => ({
          id,
          label: index < 2 ? "Same" : "Other",
          media: `/media/${id}.jpg`,
        })),
        required: 3,
      },
      visible: [],
    };

    const result = checkScreen(
      parseHierarchy(
        hierarchy([
          row("Same", 200),
          row("Same", 280),
          row("Other", 360),
          ...TAB_BAR,
        ])
      ),
      twins,
      TABS
    );

    expect(result.problems).toEqual([]);
    expect(result.media).toEqual([
      "/media/slug-a.jpg",
      "/media/slug-b.jpg",
      "/media/slug-c.jpg",
    ]);
  });

  it("fails content in another language as missing", () => {
    const result = check([
      { bounds: "[150,60][250,90]", label: "Бібліотека" },
      row("А", 200),
      ...TAB_BAR,
    ]);

    expect(result.problems.map(({ reason }) => reason)).toEqual([
      "missing-content",
      "missing-content",
      "missing-content",
    ]);
  });

  it("fails something with text of its own drawn over the content", () => {
    const result = check([
      TITLE,
      row("A", 200),
      row("B", 280),
      ...TAB_BAR,
      { bounds: "[40,250][360,420]", label: "Couldn't load exercises" },
    ]);

    expect(result.problems).toEqual([
      {
        message: "2 expected elements are covered by something drawn over them",
        reason: "overlay",
      },
    ]);
  });

  it("fails a toast over a row's image or text, its centre left clear", () => {
    const overImage = check([
      TITLE,
      row("A", 200),
      row("B", 280),
      ...TAB_BAR,
      { bounds: "[16,290][70,340]", label: "Saved" },
    ]);

    const overText = check([
      TITLE,
      row("A", 200),
      row("B", 280),
      ...TAB_BAR,
      { bounds: "[230,205][380,225]", label: "Saved" },
    ]);

    for (const result of [overImage, overText]) {
      expect(result.problems).toEqual([
        {
          message:
            "1 expected elements are covered by something drawn over them",
          reason: "overlay",
        },
      ]);
    }
  });

  it("ignores the list's own scroll indicator and chrome spanning the screen", () => {
    const result = check([
      TITLE,
      {
        bounds: "[0,0][402,874]",
        children: [
          // The scrolled content, running past the screen.
          {
            bounds: "[0,116][402,2000]",
            children: [row("A", 200), row("B", 280)],
          },
          {
            bounds: "[16,250][386,300]",
            label: "Horizontal scroll bar, 1 page",
          },
        ],
      },
      ...TAB_BAR,
      { bounds: "[0,0][402,874]", label: "Toolbar" },
    ]);

    expect(result.problems).toEqual([]);
  });

  it("ignores the elements inside a row and unlabelled containers on top", () => {
    const result = check([
      TITLE,
      row("A", 200),
      row("B", 280),
      ...TAB_BAR,
      { bounds: "[0,0][402,874]" },
    ]);

    expect(result.problems).toEqual([]);
  });

  it("tells an element from one reading alike by its test id", () => {
    // Arnold's single Exercise card, which a row of his list card reads like.
    const cards: SceneExpectation = {
      list: null,
      video: null,
      visible: ["A", "B"].map((label) => ({
        id: `slug-${label.toLowerCase()}`,
        label,
        media: `/media/${label}.jpg`,
        testId: "single-card",
      })),
    };

    const shown = (id: string) =>
      checkScreen(
        parseHierarchy(
          hierarchy([
            { ...row("A", 200), id },
            { ...row("B", 280), id },
            ...TAB_BAR,
          ])
        ),
        cards,
        TABS
      );

    expect(shown("single-card").problems).toEqual([]);
    expect(shown("list-row").problems).toEqual([
      { message: '"slug-a" isn\'t on screen', reason: "missing-content" },
      { message: '"slug-b" isn\'t on screen', reason: "missing-content" },
    ]);
  });

  it("finds an element only inside the one it must sit in", () => {
    const badges: SceneExpectation = {
      list: null,
      video: null,
      visible: [
        { id: "card-a", label: "A", media: null },
        { id: "badge-a", label: "Beginner", media: null, within: "card-a" },
      ],
    };

    const shown = (badgeInCard: boolean) => {
      const badge = { bounds: "[32,250][148,270]", label: "Beginner" };

      const card = {
        ...row("A", 200),
        children: badgeInCard ? [badge] : [],
      };

      return checkScreen(
        parseHierarchy(
          hierarchy(
            badgeInCard
              ? [card, ...TAB_BAR]
              : [card, { ...badge, bounds: "[32,500][148,520]" }, ...TAB_BAR]
          )
        ),
        badges,
        TABS
      ).problems;
    };

    expect(shown(true)).toEqual([]);
    expect(shown(false)).toEqual([
      { message: '"badge-a" isn\'t on screen', reason: "missing-content" },
    ]);
  });

  it("never takes a short list's scroll indicators for an overlay", () => {
    // The Conversation fits the screen, so nothing runs past it: the
    // indicators sit beside the content in their scroll view all the same.
    const result = check([
      TITLE,
      {
        bounds: "[0,0][402,874]",
        children: [
          {
            bounds: "[0,0][402,657]",
            children: [row("A", 200), row("B", 280)],
          },
          {
            bounds: "[369,62][399,657]",
            children: [{ bounds: "[396,128][399,608]" }],
            label: "Vertical scroll bar, 2 pages",
          },
        ],
      },
      ...TAB_BAR,
    ]);

    expect(result.problems).toEqual([]);
  });

  it("still finds an overlay with text of its own over the content", () => {
    const result = check([
      TITLE,
      row("A", 200),
      row("B", 280),
      {
        bounds: "[40,190][360,320]",
        label: "Alert",
        children: [
          { bounds: "[60,200][340,240]", label: "Something went wrong" },
        ],
      },
      ...TAB_BAR,
    ]);

    expect(result.problems).toContainEqual(
      expect.objectContaining({ reason: "overlay" })
    );
  });
});
