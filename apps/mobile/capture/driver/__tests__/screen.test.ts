import { describe, expect, it } from "@jest/globals";

import {
  checkScreen,
  parseHierarchy,
  visibleArea,
} from "~/capture/driver/screen";
import type { ExpectedElement, SceneExpectation } from "~/capture/server/scene";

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
      media: [`/media/${label}.jpg`],
    })),
    required: 2,
  },
  visible: [{ id: "title", label: "Library", media: [] }],
};

const TITLE: Node = { bounds: "[150,60][250,90]", label: "Library" };

const check = (nodes: Node[]) =>
  checkScreen(parseHierarchy(hierarchy(nodes)), EXPECTATION, TABS);

describe("the screen check", () => {
  it("rejects matching labels with no drawable area in both the title and list", () => {
    const result = check([
      { ...TITLE, bounds: "[150,60][150,90]" },
      row("A", 200),
      { ...row("B", 280), bounds: "[16,280][386,280]" },
      ...TAB_BAR,
    ]);

    expect(result.problems.map(({ reason }) => reason)).toEqual([
      "missing-content",
      "missing-content",
    ]);
  });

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

  it("reads a label the same whatever kind of space iOS puts in it", () => {
    const week = (label: string): ExpectedElement[] => [
      { id: "week", label, media: [] },
    ];

    const problems = (expected: string) =>
      checkScreen(
        parseHierarchy(
          hierarchy([
            { bounds: "[16,126][386,227]", label: "грудень 2026\u202Fр. Дні" },
            ...TAB_BAR,
          ])
        ),
        { list: null, video: null, visible: week(expected) },
        TABS
      ).problems;

    expect(problems("грудень 2026\u00A0р. Дні")).toEqual([]);
    expect(problems("грудень 2026р. Дні")).toHaveLength(1);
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

  it("keeps the proposal between Arnold's title and the composer", () => {
    const nodes = [
      { bounds: "[151,64][251,105]", id: "arnold-title" },
      { bounds: "[12,734][390,779]", id: "composer-field" },
      ...TAB_BAR,
    ];

    expect(visibleArea(parseHierarchy(hierarchy(nodes)), TABS)).toEqual({
      bottom: 734,
      left: 0,
      right: 402,
      top: 105,
    });
  });

  it("reports a request under the header and accepts the repositioned proposal", () => {
    const proposal = (request: string, save: string) =>
      checkScreen(
        parseHierarchy(
          hierarchy([
            { bounds: "[151,64][251,104]", id: "arnold-title" },
            { bounds: "[12,733][390,779]", id: "composer-field" },
            { bounds: request, label: "Build a plan" },
            { bounds: save, id: "arnold-plan-proposal-accept" },
          ])
        ),
        {
          list: null,
          video: null,
          visible: [
            { id: "request", label: "Build a plan", media: [] },
            {
              id: "save-plan",
              testId: "arnold-plan-proposal-accept",
              media: [],
            },
          ],
        },
        TABS
      ).problems;

    expect(proposal("[102,73][374,139]", "[205,549][370,599]")).toContainEqual(
      expect.objectContaining({ reason: "clipped", detail: "request-clipped" })
    );
    expect(proposal("[102,160][374,226]", "[205,636][370,686]")).toEqual([]);
  });

  it("keeps the last set above a timer with a second line of controls", () => {
    const bench = (lastRow: string) =>
      checkScreen(
        parseHierarchy(
          hierarchy([
            { bounds: lastRow, id: "set-row-4" },
            { bounds: "[37,732][247,779]", label: "Rest" },
          ])
        ),
        {
          list: null,
          video: null,
          visible: [
            { id: "row-4", testId: "set-row-4", media: [] },
            { id: "rest", label: "Rest", media: [] },
          ],
        },
        TABS
      ).problems;

    expect(bench("[32,702][370,742]")).toContainEqual(
      expect.objectContaining({ reason: "overlay", detail: "set-row-covered" })
    );
    expect(bench("[32,676][370,716]")).toEqual([]);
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
          media: [`/media/${id}.jpg`],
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

  it("asks for every image of a row that shows several", () => {
    const rows: SceneExpectation = {
      list: {
        items: ["Upper A", "Lower A"].map((label, index) => ({
          id: `routine-${index + 1}`,
          label,
          media: [1, 2, 3].map((image) => `/media/${index + 1}-${image}.jpg`),
        })),
        required: 2,
      },
      video: null,
      visible: [],
    };

    const result = checkScreen(
      parseHierarchy(hierarchy([row("Upper A", 200), row("Lower A", 300)])),
      rows,
      TABS
    );

    expect(result.problems).toEqual([]);
    expect(result.media).toEqual([
      "/media/1-1.jpg",
      "/media/1-2.jpg",
      "/media/1-3.jpg",
      "/media/2-1.jpg",
      "/media/2-2.jpg",
      "/media/2-3.jpg",
    ]);
  });

  it("ignores the scroll indicator of a scroll view whose content is nested twice", () => {
    const result = check([
      TITLE,
      {
        bounds: "[0,0][402,874]",
        children: [
          // A ScrollView's content view and its content container, both
          // running past the screen.
          {
            bounds: "[0,116][402,990]",
            children: [
              {
                bounds: "[0,116][402,990]",
                children: [row("A", 200), row("B", 280)],
              },
            ],
          },
          {
            bounds: "[369,116][399,812]",
            label: "Vertical scroll bar, 2 pages",
          },
        ],
      },
      ...TAB_BAR,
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
        media: [`/media/${label}.jpg`],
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
        { id: "card-a", label: "A", media: [] },
        { id: "badge-a", label: "Beginner", media: [], within: "card-a" },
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

  it("never takes content scrolled under a row pinned above its scroll view for an overlay", () => {
    // The Exercise tabs pinned over the content's scroll view, its top (a
    // label over the clip) scrolled up past the scroll view's frame, under
    // them: not drawn there. Reaching into the frame over a tab, it is.
    const tabs: SceneExpectation = {
      list: null,
      video: null,
      visible: [{ id: "tab-1", label: "Bench, 2 of 4", media: [] }],
    };

    const shown = (label: Node) =>
      checkScreen(
        parseHierarchy(
          hierarchy([
            { bounds: "[10,124][78,204]", label: "Bench, 2 of 4" },
            {
              bounds: "[0,200][402,874]",
              children: [{ bounds: "[0,100][402,1200]", children: [label] }],
              id: "scroll",
            },
            ...TAB_BAR,
          ])
        ),
        tabs,
        TABS
      ).problems;

    expect(shown({ bounds: "[16,130][300,160]", label: "How to?" })).toEqual(
      []
    );
    expect(shown({ bounds: "[16,180][300,210]", label: "How to?" })).toEqual([
      expect.objectContaining({ reason: "overlay" }),
    ]);
  });

  it("takes text scrolled under a row pinned above its scroll view for cut off", () => {
    // A badge over the clip: readable below the pinned tabs, not under them.
    // The clip itself, with no text of its own, may run under them.
    const badge: SceneExpectation = {
      list: null,
      video: null,
      visible: [
        { id: "clip", media: [], testId: "exercise-video" },
        { id: "chest", label: "Chest", media: [], over: "clip" },
      ],
    };

    const checked = (badgeTop: number) =>
      checkScreen(
        parseHierarchy(
          hierarchy([
            { bounds: "[10,124][78,200]", label: "Bench, 2 of 4" },
            {
              bounds: "[0,200][402,874]",
              children: [
                {
                  bounds: "[0,100][402,1200]",
                  children: [
                    { bounds: "[16,120][386,400]", id: "exercise-video" },
                    {
                      bounds: `[40,${badgeTop}][72,${badgeTop + 18}]`,
                      label: "Chest",
                    },
                  ],
                },
              ],
            },
            ...TAB_BAR,
          ])
        ),
        badge,
        TABS
      );

    expect(checked(360).problems).toEqual([]);
    expect(checked(190).problems).toEqual([
      { message: '"chest" is cut off', reason: "clipped" },
    ]);

    // The clip's detail is looked for where it's drawn, below the tabs: the
    // thumbnails above it would pass for a frame of a blank player.
    expect(checked(360).bounds.get("clip")).toEqual({
      bottom: 400,
      left: 16,
      right: 386,
      top: 200,
    });
  });

  it("finds an element with no label by its test id, and what sits inside it", () => {
    // A set's row: a container with no text of its own, its cells inside.
    const rows: SceneExpectation = {
      list: null,
      video: null,
      visible: [
        { id: "row-1", media: [], testId: "set-row-1" },
        {
          id: "previous-1",
          label: "Previous: 8",
          media: [],
          within: "row-1",
        },
      ],
    };

    const shown = (rowId: string) =>
      checkScreen(
        parseHierarchy(
          hierarchy([
            {
              bounds: "[16,300][386,344]",
              children: [{ bounds: "[40,310][120,334]", label: "Previous: 8" }],
              id: rowId,
            },
            ...TAB_BAR,
          ])
        ),
        rows,
        TABS
      ).problems;

    expect(shown("set-row-1")).toEqual([]);
    expect(shown("set-row-2")).toEqual([
      { message: '"row-1" isn\'t on screen', reason: "missing-content" },
      { message: '"previous-1" isn\'t on screen', reason: "missing-content" },
    ]);
  });

  it("matches flattened iOS set cells to their own row and still rejects overlays", () => {
    const sets: SceneExpectation = {
      list: null,
      video: null,
      visible: [1, 2].flatMap((number) => [
        { id: `row-${number}`, media: [], testId: `set-row-${number}` },
        {
          id: `previous-${number}`,
          label: "Previous: 8",
          media: [],
          within: `row-${number}`,
        },
        {
          id: `logged-${number}`,
          label: `Set ${number}, logged`,
          media: [],
          testId: `set-number-${number}`,
          within: `row-${number}`,
        },
      ]),
    };

    const cells = (number: number, y: number) => [
      { bounds: `[32,${y}][370,${y + 40}]`, id: `set-row-${number}` },
      { bounds: `[194,${y + 8}][204,${y + 30}]`, label: "8" },
      {
        bounds: `[334,${y - 2}][378,${y + 42}]`,
        id: `set-menu-${number}`,
        label: "More actions",
      },
      {
        bounds: `[32,${y + 9}][60,${y + 31}]`,
        id: `set-number-${number}`,
        label: `Set ${number}, logged`,
      },
      { bounds: `[68,${y + 9}][148,${y + 31}]`, label: "Previous: 8" },
    ];

    const checkRows = (nodes: Node[]) =>
      checkScreen(parseHierarchy(hierarchy(nodes)), sets, TABS).problems;

    const rows = [...cells(1, 535), ...cells(2, 591)];
    expect(checkRows(rows)).toEqual([]);

    // Maestro exposes an empty row marker followed by the same-sized
    // swipe container. The cells sit several levels below that sibling.
    const wrapped = (
      number: number,
      y: number,
      wrapper: Partial<Node> = {}
    ): Node[] => {
      const [marker, ...fields] = cells(number, y);

      if (!marker) {
        throw new Error("Missing row marker");
      }

      const { bounds } = marker;

      return [
        marker,
        {
          bounds,
          children: [{ bounds, children: [{ bounds, children: fields }] }],
          ...wrapper,
        },
      ];
    };

    const first = wrapped(1, 535);
    expect(checkRows([...first, ...wrapped(2, 591)])).toEqual([]);
    // A different branch at the same coordinates cannot supply the cells.
    expect(
      checkRows([...first, ...wrapped(2, 591, { id: "sheet" })])
    ).toContainEqual({
      message: '"previous-2" isn\'t on screen',
      reason: "missing-content",
    });
    expect(
      checkRows([...first, ...wrapped(2, 591, { bounds: "[0,0][402,874]" })])
    ).toContainEqual({
      message: '"logged-2" isn\'t on screen',
      reason: "missing-content",
    });
    expect(checkRows(rows.slice(0, -1))).toEqual([
      { message: '"previous-2" isn\'t on screen', reason: "missing-content" },
    ]);
    expect(
      checkRows([...rows, { bounds: "[0,580][400,625]", label: "Rest" }])
    ).toContainEqual(expect.objectContaining({ reason: "overlay" }));
    expect(
      checkRows([...rows, { bounds: "[211,600][255,620]", label: "Error" }])
    ).toContainEqual(expect.objectContaining({ reason: "overlay" }));
  });

  it("fails an element the Scene must not show, anywhere in the visible area", () => {
    const locked: SceneExpectation = {
      absent: [
        {
          id: "log-button-4",
          label: "Log set 4",
          media: [],
          testId: "log-set-button-4",
        },
      ],
      list: null,
      video: null,
      visible: [{ id: "title", label: "Library", media: [] }],
    };

    const shown = (button: { bounds: string; id: string; label: string }) =>
      checkScreen(
        parseHierarchy(hierarchy([TITLE, button, ...TAB_BAR])),
        locked,
        TABS
      ).problems;

    expect(
      shown({
        bounds: "[340,400][380,440]",
        id: "log-set-button-4",
        label: "Log set 4",
      })
    ).toEqual([
      {
        message: '"log-button-4" is on screen, which the Scene must not show',
        reason: "missing-content",
      },
    ]);
    // Another row's button, or one under the tab bar, is no such state.
    expect(
      shown({
        bounds: "[340,400][380,440]",
        id: "log-set-button-3",
        label: "Log set 3",
      })
    ).toEqual([]);
    expect(
      shown({
        bounds: "[340,810][380,840]",
        id: "log-set-button-4",
        label: "Log set 4",
      })
    ).toEqual([]);
  });

  it("lets an expected element sit over the one it's drawn over, and nothing else", () => {
    const clip = { bounds: "[16,120][386,397]", id: "exercise-video" };
    const badge = { bounds: "[32,360][100,384]", label: "Chest" };
    const timer = { bounds: "[16,150][386,220]", label: "Rest, 1:24 left" };

    const expectation = (overClip: boolean): SceneExpectation => {
      const chest: ExpectedElement = {
        id: "chest",
        label: "Chest",
        media: [],
      };

      if (overClip) {
        chest.over = "clip";
      }

      return {
        list: null,
        video: null,
        visible: [{ id: "clip", media: [], testId: "exercise-video" }, chest],
      };
    };

    const problems = (nodes: Node[], overClip = true) =>
      checkScreen(
        parseHierarchy(hierarchy([...nodes, ...TAB_BAR])),
        expectation(overClip),
        TABS
      ).problems;

    expect(problems([clip, badge])).toEqual([]);
    // Not said to be over it: an overlay like any other.
    expect(problems([clip, badge], false)).toContainEqual(
      expect.objectContaining({ reason: "overlay" })
    );
    // Something else over the clip still is one.
    expect(problems([clip, badge, timer])).toContainEqual(
      expect.objectContaining({ reason: "overlay" })
    );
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
