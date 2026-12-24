import { describe, expect, it } from "vitest";

import { legacyEquipment } from "../models";

describe("equipment catalog", () => {
  it("lists every Equipment in order", () => {
    expect(legacyEquipment).toStrictEqual([
      "barbell",
      "dumbbell",
      "cable",
      "machine",
      "smith_machine",
      "bench",
      "pull_up_bar",
      "landmine",
      "bodyweight",
    ]);
  });
});
