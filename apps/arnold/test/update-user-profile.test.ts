import type * as Db from "@fitme/db";
import type * as ProfileServices from "@fitme/services/profile";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { contextFor, inputSchemaOf, userIdFields } from "./tool-context";

type AsUser = (
  userId: string,
  fn: (
    transaction: Db.Transaction | typeof tx
  ) => Promise<ProfileServices.ProfileWithUnits | null>
) => Promise<ProfileServices.ProfileWithUnits | null>;

const db = vi.hoisted(() => ({ asUser: vi.fn<AsUser>() }));

const services = vi.hoisted(() => ({
  updateProfile: vi.fn<typeof ProfileServices.updateProfile>(),
}));

vi.mock<{ asUser: AsUser }>(import("@fitme/db"), () => db);

vi.mock<typeof ProfileServices>(
  import("@fitme/services/profile"),
  () => services
);

const { default: updateUserProfile } =
  await import("../agent/tools/update_user_profile");

const tx = { fake: "transaction" };

const profile: ProfileServices.ProfileWithUnits = {
  age: 30,
  gender: "female",
  height: 66.93,
  measurement_system: "us",
  units: { height: "in", weight: "lbs" },
  weight: 132.28,
};

describe("update_user_profile", () => {
  beforeEach(() => {
    db.asUser.mockImplementation(async (_userId, fn) => await fn(tx));
    services.updateProfile.mockResolvedValue(profile);
  });

  it("updates the Profile as the session's User", async () => {
    const changes = { measurement_system: "us", weight: 132.28 } as const;

    const result = await updateUserProfile.execute(
      changes,
      contextFor("user_alice")
    );

    expect(result).toStrictEqual({ profile, success: true });
    expect(db.asUser).toHaveBeenCalledWith("user_alice", expect.any(Function));
    expect(services.updateProfile).toHaveBeenCalledWith(
      tx,
      "user_alice",
      changes
    );
  });

  it("ignores any User id in its input", async () => {
    const input = inputSchemaOf(updateUserProfile).parse({
      ...userIdFields,
      age: 31,
    });

    await updateUserProfile.execute(input, contextFor("user_alice"));

    expect(input).toStrictEqual({ age: 31 });
    expect(services.updateProfile).toHaveBeenCalledWith(tx, "user_alice", {
      age: 31,
    });
    expect(
      JSON.stringify([db.asUser.mock.calls, services.updateProfile.mock.calls])
    ).not.toContain("user_mallory");
  });

  it("keeps the inputs it had in ai-agent", () => {
    expect(
      inputSchemaOf(updateUserProfile).parse({
        age: 30,
        gender: "male",
        height: 180,
        measurement_system: "uk",
        weight: 80,
      })
    ).toStrictEqual({
      age: 30,
      gender: "male",
      height: 180,
      measurement_system: "uk",
      weight: 80,
    });
  });

  it("sets each Training preference, and leaves out what wasn't given", async () => {
    const changes = {
      experience_level: "beginner",
      frequency: 3,
      goal: "fat-loss",
      place: "home",
      workout_duration: 45,
    } as const;

    const input = inputSchemaOf(updateUserProfile).parse(changes);
    await updateUserProfile.execute(input, contextFor("user_alice"));

    expect(input).toStrictEqual(changes);
    expect(services.updateProfile).toHaveBeenCalledWith(
      tx,
      "user_alice",
      changes
    );
  });

  it("changes one Training preference without naming any other field", async () => {
    const input = inputSchemaOf(updateUserProfile).parse({ frequency: 3 });
    await updateUserProfile.execute(input, contextFor("user_alice"));

    expect(services.updateProfile).toHaveBeenCalledWith(tx, "user_alice", {
      frequency: 3,
    });
  });

  it("clears each Training preference with null", async () => {
    const cleared = {
      experience_level: null,
      frequency: null,
      goal: null,
      place: null,
      workout_duration: null,
    };

    const input = inputSchemaOf(updateUserProfile).parse(cleared);
    await updateUserProfile.execute(input, contextFor("user_alice"));

    expect(input).toStrictEqual(cleared);
    expect(services.updateProfile).toHaveBeenCalledWith(
      tx,
      "user_alice",
      cleared
    );
  });

  it.each([
    { frequency: 1 },
    { frequency: 7 },
    { workout_duration: 1 },
    { workout_duration: 600 },
    { goal: "general-health-fitness" },
    { experience_level: "advanced" },
    { place: "gym" },
  ])(
    "takes a Training preference at the edge of a Plan's lists: %j",
    (edge) => {
      expect(inputSchemaOf(updateUserProfile).parse(edge)).toStrictEqual(edge);
    }
  );

  it("says an empty answer means the User hasn't said, and never touches a Plan", () => {
    expect(updateUserProfile.description).toContain("hasn't said");
    expect(updateUserProfile.description).toContain("never changes a plan");
  });

  it.each([
    { frequency: 0 },
    { frequency: 8 },
    { frequency: 3.5 },
    { workout_duration: 0 },
    { workout_duration: 601 },
    { workout_duration: 45.5 },
    { goal: "bulk" },
    { experience_level: "expert" },
    { place: "park" },
    { age: null },
    { gender: null },
    { height: null },
    { weight: null },
    { measurement_system: null },
    { age: 9 },
    { age: 30.5 },
    { gender: "other" },
    { height: 0 },
    { measurement_system: "imperial" },
    { weight: -1 },
  ])("rejects invalid Profile changes: %j", (invalid) => {
    expect(
      inputSchemaOf(updateUserProfile).safeParse(invalid).success
    ).toBeFalsy();
  });

  it("tells the model when the User has no Profile yet", async () => {
    services.updateProfile.mockResolvedValue(null);

    await expect(
      updateUserProfile.execute({ age: 31 }, contextFor("user_alice"))
    ).resolves.toStrictEqual({ error: "Profile not found" });
  });

  it("acts as the session's owner, never the turn's caller", async () => {
    await updateUserProfile.execute(
      { age: 31 },
      contextFor("user_alice", "user_mallory")
    );

    expect(db.asUser).toHaveBeenCalledWith("user_alice", expect.any(Function));
    expect(
      JSON.stringify([db.asUser.mock.calls, services.updateProfile.mock.calls])
    ).not.toContain("user_mallory");
  });

  it("refuses to run without a Clerk User owning the session", async () => {
    await expect(
      updateUserProfile.execute({ age: 31 }, contextFor(null))
    ).rejects.toThrow("This Conversation has no signed-in owner");
    expect(db.asUser).not.toHaveBeenCalled();
  });
});
