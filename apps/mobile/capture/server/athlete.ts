/**
 * The simulated athlete every content-driven Scene signs in as: the Scene
 * content's athlete, Profile and capture day (`scripts/marketing-content.mjs`'
 * snapshot), seeded the same way in every Scene.
 */
import { z } from "zod";

import { FAKE_USER_ID } from "../../test-utils/fake-identity";
import type { CaptureStartup } from "../contract";
import { solidPng } from "./png";
import type { SceneContext, ScenePreparation } from "./scene";

/** The athlete's Profile photo, served at `/capture/media/<name>`. */
const PROFILE_PHOTO = "profile-photo.png";

/** What a Scene reads of its content for the athlete and the capture's day. */
export const athleteContentSchema = z.object({
  athlete: z.object({
    email: z.email(),
    first_name: z.string().min(1),
    last_name: z.string().min(1),
  }),
  capturedAt: z.iso.datetime(),
  profile: z.object({
    age: z.int(),
    gender: z.string(),
    height: z.number(),
    measurement_system: z.string(),
    weight: z.number(),
  }),
});

export type AthleteContent = z.infer<typeof athleteContentSchema>;

/**
 * Seeds the athlete's Profile and answers the Scene's media and startup
 * record for them: signed in on Fitme Pro, the clock at the capture's day,
 * opening on `route`.
 */
export const startAthlete = (
  { athlete, capturedAt, profile }: AthleteContent,
  {
    backend,
    origin,
    route,
  }: Pick<SceneContext, "backend" | "origin"> & { readonly route: string }
): Pick<ScenePreparation, "media"> & {
  readonly startup: Omit<CaptureStartup, "launch" | "scene">;
} => {
  backend.seedProfile(FAKE_USER_ID, {
    age: profile.age,
    gender: profile.gender,
    height: profile.height,
    measurement_system: profile.measurement_system,
    weight: profile.weight,
  });

  return {
    media: { [PROFILE_PHOTO]: solidPng(256, 256, [72, 72, 80]) },
    startup: {
      clockHold: null,
      media: { videoSeconds: null },
      now: capturedAt,
      pro: "renewing",
      route,
      user: {
        createdAt: "2025-03-14T12:00:00.000Z",
        email: athlete.email,
        firstName: athlete.first_name,
        imageUrl: `${origin}/capture/media/${PROFILE_PHOTO}`,
        lastName: athlete.last_name,
      },
    },
  };
};
