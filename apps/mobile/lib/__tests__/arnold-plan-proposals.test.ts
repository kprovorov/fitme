import { beforeEach, describe, expect, it } from "@jest/globals";

import {
  countedProposals,
  forgetCountedProposals,
  rememberCountedProposals,
} from "~/lib/arnold-plan-proposals";
import { storage } from "~/lib/mmkv";

beforeEach(() => {
  storage.clearAll();
});

describe("the Plan Proposals counted on the device", () => {
  it("keeps each User's ids apart, and none until some are kept", () => {
    expect(countedProposals("user_a")).toEqual({ saved: [], suggested: [] });

    rememberCountedProposals("user_a", { saved: ["c1"], suggested: ["c1"] });

    expect(countedProposals("user_a")).toEqual({
      saved: ["c1"],
      suggested: ["c1"],
    });
    expect(countedProposals("user_b")).toEqual({ saved: [], suggested: [] });
  });

  it("keeps only the newest hundred of each kind", () => {
    const ids = Array.from({ length: 120 }, (_, index) => `c${index}`);
    rememberCountedProposals("user_a", { saved: ids, suggested: ids });

    const { saved, suggested } = countedProposals("user_a");

    expect(saved).toHaveLength(100);
    expect(saved[0]).toBe("c20");
    expect(suggested.at(-1)).toBe("c119");
  });

  it("reads a value it can't parse as none, and forgets them", () => {
    storage.set("arnold.planProposals.v1.user_a", "not json");

    expect(countedProposals("user_a")).toEqual({ saved: [], suggested: [] });

    rememberCountedProposals("user_a", { saved: ["c1"], suggested: [] });
    forgetCountedProposals("user_a");

    expect(countedProposals("user_a")).toEqual({ saved: [], suggested: [] });
  });
});
