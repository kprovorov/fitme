import { describe, expect, it, jest } from "@jest/globals";
import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { CodeBlock } from "../code-block";
import { CURSOR } from "../read-blocks";

jest.mock("uniwind", () => ({ useCSSVariable: (name: string) => name }));

// An ESM-only tree: a row of one token a line stands in for it
jest.mock("react-syntax-highlighter", () => ({
  __esModule: true,
  default: ({
    children,
    renderer,
  }: {
    children: string;
    renderer: (props: { rows: unknown[] }) => ReactNode;
  }) =>
    renderer({
      rows: children
        .split("\n")
        .map((value) => ({ children: [{ value: `${value}\n` }] })),
    }),
}));

jest.mock("react-syntax-highlighter/dist/esm/styles/hljs", () => ({
  irBlack: {},
}));

describe("CodeBlock", () => {
  it("draws the cursor after the code, as faint as in any other text", async () => {
    await render(<CodeBlock code={`const sets = 3;\nconst re${CURSOR}`} />);

    expect(screen.getByText("const sets = 3;")).toBeTruthy();
    expect(screen.getByText(`const re${CURSOR}`)).toBeTruthy();
    expect(screen.getByText(CURSOR)).toHaveStyle({ opacity: 0.4 });
  });
});
