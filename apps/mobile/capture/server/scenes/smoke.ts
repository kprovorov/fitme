import { fakeExercise } from "../../../test-utils/fake-exercises";
import { FAKE_USER_ID } from "../../../test-utils/fake-identity";
import { solidPng } from "../png";
import type { CaptureScene } from "../scene";

/** The Profile photo's file, served at `/capture/media/<name>`. */
const PROFILE_PHOTO = "profile-photo.png";

/** Made-up Exercises with made-up names, for the Library tab. */
const SMOKE_EXERCISES = [
  fakeExercise("example-press", { name: "Example Press" }),
  fakeExercise("example-row", {
    muscle_groups: ["back"],
    name: "Example Row",
  }),
  fakeExercise("example-squat", {
    muscle_groups: ["quadriceps"],
    name: "Example Squat",
  }),
];

/**
 * The smoke Scene: the simulated User (made up) on Fitme Pro, opening on
 * Profile, with a metric Profile and three made-up Exercises. Every input is
 * synthetic, so it runs with no private access. `capture/smoke.sh` drives it
 * twice to prove a launch starts clean.
 */
export const scene: CaptureScene = {
  id: "smoke",
  prepare: ({ backend, origin, serveExercises }) => {
    backend.seedProfile(FAKE_USER_ID, {
      age: 34,
      gender: "male",
      height: 180,
      measurement_system: "metric",
      weight: 80,
    });
    serveExercises(SMOKE_EXERCISES);

    return {
      media: { [PROFILE_PHOTO]: solidPng(256, 256, [192, 255, 56]) },
      startup: {
        clockHold: null,
        media: { videoSeconds: null },
        now: "2026-11-21T09:41:00.000Z",
        pro: "renewing",
        route: "/profile",
        user: {
          createdAt: "2025-03-14T12:00:00.000Z",
          email: "sam.capture@example.com",
          firstName: "Sam",
          imageUrl: `${origin}/capture/media/${PROFILE_PHOTO}`,
          lastName: "Capture",
        },
      },
    };
  },
};
