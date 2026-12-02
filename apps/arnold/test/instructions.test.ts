import { readFileSync } from "node:fs";

import { appLanguages } from "@fitme/core";
import { catalogs } from "@fitme/i18n";
import { describe, expect, it } from "vitest";

const instructions = readFileSync(
  new URL("../agent/instructions.md", import.meta.url),
  "utf-8"
);

/** The heading the prompt's Routine word list sits under. */
const WORD_LIST_HEADING =
  "Call a routine, in the user's language, by the word the app's screens use:";

/** The `- \`<language>\`: <word>` lines right under the heading. */
const routineWords = (prompt: string): Record<string, string> => {
  const start = prompt.indexOf(WORD_LIST_HEADING);

  if (start === -1) {
    throw new Error("The prompt has no Routine word list");
  }

  const words: Record<string, string> = {};

  for (const line of prompt
    .slice(start + WORD_LIST_HEADING.length)
    .split("\n")
    .slice(1)) {
    const match = /^\s+- `([^`]+)`: (.+)$/u.exec(line);

    if (!match) {
      break;
    }

    const [, language, word] = match;
    words[language] = word;
  }

  return words;
};

describe("Arnold's prompt (ADR 0029)", () => {
  it("names a Routine in every App language by the catalogs' own word", () => {
    expect(routineWords(instructions)).toStrictEqual(
      Object.fromEntries(
        appLanguages.map((language) => [
          language,
          catalogs[language].terms.routine,
        ])
      )
    );
  });
});
