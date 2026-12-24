import { appLanguages } from "@fitme/core";
import { describe, expect, it } from "vitest";

import { catalogs } from "..";

describe.each(appLanguages)("the %s catalog", (language) => {
  const catalog = catalogs[language];

  // The "Your profile is saved" sheet sends the User back through the Workout
  // tab's Ask Arnold, so it names both exactly as the app shows them.
  it("names Ask Arnold and the Workout tab as the app does on the profile saved sheet", () => {
    const line = catalog.onboarding.profileSaved.description;

    expect(line).toContain(catalog.planBuilder.askArnold);
    expect(line).toContain(catalog.tabs.workout);
  });
});
