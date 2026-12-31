import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { render, screen } from "@testing-library/react-native";

import { ChatMarkdown } from "../chat-markdown";

jest.mock("uniwind", () => {
  const styles = new Map<string, object>();

  return {
    useCSSVariable: (names: string[]) => names,
    // The same object for the same class, as uniwind answers it
    useResolveClassNames: (className: string) => {
      const style = styles.get(className) ?? { fontFamily: className };
      styles.set(className, style);

      return style;
    },
  };
});

jest.mock("expo-web-browser", () => ({}));

// Syntax highlighting pulls in an ESM-only tree and isn't under test here. It
// says what it's given each time it's drawn.
const mockDrawnCode: string[] = [];

jest.mock("../code-block", () => {
  const { Text } =
    jest.requireActual<typeof import("react-native")>("react-native");

  return {
    CodeBlock: ({ code }: { code: string }) => {
      mockDrawnCode.push(code);

      return <Text>{code}</Text>;
    },
  };
});

const CURSOR = "▌";

type Json = ReturnType<typeof screen.toJSON>;

/** Every text on screen, in order. */
const textsOf = (node: Json | string): string[] => {
  if (node === null) {
    return [];
  }

  return typeof node === "string"
    ? [node]
    : (node.children ?? []).flatMap((child) => textsOf(child));
};

const shownText = () =>
  textsOf(screen.toJSON()).join("").replaceAll(/\s/gu, "");

/** What's on screen without the cursor, a text or the end of some code. */
const withoutCursor = (node: Json): unknown =>
  node && {
    ...node,
    // A link's handler is made anew each time it's drawn
    props: { ...node.props, onPress: undefined },
    children: (node.children ?? []).flatMap((child) => {
      if (typeof child === "string") {
        return child.replace(CURSOR, "");
      }

      return child.children?.[0] === CURSOR ? [] : [withoutCursor(child)];
    }),
  };

const streaming = (text: string) => (
  <ChatMarkdown state="writing">{text}</ChatMarkdown>
);

/** What's on screen for each beginning of the answer, as it arrives. */
const stream = async (answer: string) => {
  const { rerender, unmount } = await render(streaming(""));
  const shown: { arrived: string; text: string }[] = [];

  for (let end = 1; end <= answer.length; end += 1) {
    const arrived = answer.slice(0, end);
    // oxlint-disable-next-line no-await-in-loop -- one character at a time
    await rerender(streaming(arrived));
    shown.push({ arrived, text: shownText() });
  }

  await rerender(<ChatMarkdown>{answer}</ChatMarkdown>);

  const finished = shownText();
  // As text: each one mounted has handlers of its own
  const tree = JSON.stringify(screen.toJSON());

  // The same as an answer read at once, as in a Conversation opened again
  await unmount();
  await render(<ChatMarkdown>{answer}</ChatMarkdown>);
  expect(JSON.stringify(screen.toJSON())).toBe(tree);

  return { finished, shown };
};

const ANSWERS = {
  "a code block":
    "Run it:\n\n```ts\nconst sets = 3;\nlog(`${sets}`);\n\nconst __all *x\n```\n\nDone.",
  "a heading and a rule": "## Your **week**\n\nGood.\n\n---\n\n### Next\nRest.",
  "a list":
    "Here's the plan:\n- **Bench Press:** 3 × 8–10 at 62.5 kg\n- Row\n\n1. **Squat**\n   - Keep the *chest* up\n2. ***Lunge*** x 10\n\n10. Ten\n12.5 kg is fine.",
  "a table":
    "Your lifts:\n\n| Exercise | Best |\n| :--- | ---: |\n| Squat | **100 kg** |\n| Bench | 80 kg |\n\nNice.",
  "a Ukrainian answer":
    "## Підсумок **тижня**\n\n**Жим лежачи**: 3×8, _добре_!\n\n* Перше\n* **Друге:** `80 кг`\n\n| Вправа | Вага |\n|:--|--:|\n| Присід | **100 кг** |",
  "bold, italics and inline code":
    "You did **three workouts** and *one* `3x10`, 5 * 3 and 3*4.\n**Total:** 12 sets, +2.5 kg!",
  "bold across lines":
    "**First line\nsecond line** and *one\nmore*.\n\n- **Row\n  slowly**\n\n> **Rest\n> well**",
  "links and quotes":
    "> Rest *well*\n\nRead [the **guide**](https://fitme.app/a_b), **[this](https://fitme.app/c)** or ![a photo](https://fitme.app/a.png) first.",
  "numbers and ranges":
    "## Reps [8, 12)\nKeep it.\n\n- 12\n- 8\n\nStay in [8, 12) or [ 5 min ]\n> Note\n\n\\[ 1RM = w \\] is *it*.",
  "text that only looks like Markdown":
    "\\*Not bold\\*, snake_case and 2**3.\nx < 5\n---\nEnd",
};

beforeEach(() => {
  mockDrawnCode.length = 0;
});

describe("ChatMarkdown while the text arrives", () => {
  // Whatever is on screen is how the finished answer begins, so a symbol that
  // isn't in it never shows, not even for one character.
  it.each(Object.entries(ANSWERS))(
    "never flashes a half-written piece of %s",
    async (_name, answer) => {
      const { finished, shown } = await stream(answer);

      const flashes = shown.filter(
        ({ text }) =>
          !(
            text.endsWith(CURSOR) &&
            finished.startsWith(text.slice(0, -CURSOR.length))
          )
      );

      expect(flashes).toEqual([]);
      expect(finished).not.toContain(CURSOR);
    }
  );

  it.each(Object.entries(ANSWERS))(
    "only takes the cursor away once %s is done",
    async (_name, answer) => {
      const { rerender } = await render(streaming(answer));
      const before = withoutCursor(screen.toJSON());
      await rerender(<ChatMarkdown>{answer}</ChatMarkdown>);

      expect(withoutCursor(screen.toJSON())).toEqual(before);
      expect(shownText()).not.toContain(CURSOR);
    }
  );

  it("formats headings, bold and lists before the answer is done", async () => {
    await render(streaming("## Your week\n\n- **Bench Pr"));

    expect(screen.getByText("Your week")).toBeTruthy();
    expect(screen.getByText("•")).toBeTruthy();
    expect(screen.getByText("Bench Pr")).toBeTruthy();
  });

  it("ends a table's row with the cells still to come", async () => {
    await render(
      streaming("| Exercise | Sets | Reps |\n| --- | --- | --- |\n| Squ")
    );

    const row = screen.getByText("Squ").parent?.parent?.parent;

    expect(row?.props).toMatchObject({ role: "row" });
    expect(row?.children).toHaveLength(3);
    // After what's written, not in the last cell
    expect(shownText()).toBe(`ExerciseSetsRepsSqu${CURSOR}`);
  });

  it("draws a finished block once, however much comes after it", async () => {
    const code = "```ts\nconst sets = 3;\n```\n\n";
    const { rerender } = await render(streaming(`${code}Now`));
    mockDrawnCode.length = 0;

    for (const text of [
      "Now rest",
      "Now rest.\n\n- One",
      "Now rest.\n\n- One\n- Two",
    ]) {
      // oxlint-disable-next-line no-await-in-loop -- as the text arrives
      await rerender(streaming(`${code}${text}`));
    }

    await rerender(
      <ChatMarkdown>{`${code}Now rest.\n\n- One\n- Two`}</ChatMarkdown>
    );

    expect(mockDrawnCode).toEqual([]);
    expect(shownText()).toContain("Nowrest.•One•Two");
  });

  // Text here grows with the text size up to a limit: a cursor that grew past
  // it would make its line higher until it goes.
  it("draws the cursor no larger than the text", async () => {
    await render(streaming("Rest"));
    const { maxFontSizeMultiplier } = screen.getByText("Rest").props;

    expect(maxFontSizeMultiplier).toBeGreaterThan(1);
    expect(screen.getByText(CURSOR).props).toMatchObject({
      maxFontSizeMultiplier,
    });
  });

  it("keeps a text stopped midway as it was, without the cursor", async () => {
    const text = "Do **Bench Pr";
    const { rerender } = await render(streaming(text));
    await rerender(<ChatMarkdown state="stopped">{text}</ChatMarkdown>);

    expect(shownText()).toBe("DoBenchPr");
  });

  it("shows a number alone on the last line of a text that's stopped", async () => {
    await render(
      <ChatMarkdown state="stopped">{"Your best is\n100"}</ChatMarkdown>
    );

    expect(shownText()).toBe("Yourbestis100");
  });

  // A finished block is never read again, so what a repair hid would be lost.
  it("keeps a bracket never closed once its block is finished", async () => {
    const { rerender } = await render(
      streaming("Reps in [eight to 12 are fine")
    );

    await rerender(streaming("Reps in [eight to 12 are fine\n> Note"));

    expect(shownText()).toBe(`Repsin[eightto12arefineNote${CURSOR}`);
  });

  it("starts over on another text", async () => {
    const { rerender } = await render(streaming("First\n\nSecond"));
    await rerender(streaming("Other\n\nText"));

    expect(shownText()).toBe(`OtherText${CURSOR}`);
  });

  it("finds a link's address given after it", async () => {
    await render(
      streaming("Read [the guide][1]\n\nNow.\n\n[1]: https://fitme.app")
    );

    expect(shownText()).toBe(`ReadtheguideNow.${CURSOR}`);
  });
});
