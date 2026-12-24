import type { Goal, Place } from "@fitme/core";
import type { SFSymbol } from "sf-symbols-typescript";

/** The SF Symbol for a Plan's goal, on Plan cards and the planner's tiles. */
export const goalSymbol = (goal: Goal): SFSymbol => {
  if (goal === "muscle-gain") {
    return "figure.strengthtraining.traditional";
  }

  if (goal === "fat-loss") {
    return "flame";
  }

  if (goal === "recomposition") {
    return "arrow.triangle.2.circlepath";
  }

  if (goal === "strength-performance") {
    return "bolt";
  }

  return "waveform.path.ecg";
};

/** The SF Symbol for where a Plan is trained. */
export const placeSymbol = (place: Place): SFSymbol =>
  place === "gym" ? "dumbbell" : "house";

/** The Plan's experience level. */
export const LEVEL_SYMBOL: SFSymbol = "chart.bar.fill";

/** Workouts per week: a Plan's frequency, wherever it's shown. */
export const FREQUENCY_SYMBOL: SFSymbol = "calendar";
