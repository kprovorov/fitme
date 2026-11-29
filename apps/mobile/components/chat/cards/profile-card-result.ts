import { z } from "zod";

export const PROFILE_CARD = "arnold-profile-card";

/** What `show_profile` answers: nothing but that it found a Profile. */
const ShownProfile = z.object({});

/**
 * Whether a `show_profile` result is one: it names no id, since a User has
 * one Profile, so anything but an object draws no card.
 */
export const isShownProfile = (result: unknown): boolean =>
  ShownProfile.safeParse(result).success;
