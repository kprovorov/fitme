import { describe, expect, it } from "vitest";

import { createI18n } from "..";
import {
  formatCompactVolume,
  formatCount,
  formatDuration,
  formatHeight,
  formatNumber,
  formatShortDuration,
  formatTrainingTime,
  formatUnit,
  formatVolume,
  formatWeight,
  formatWorkoutDuration,
  setDeviceConventions,
  spokenCompactVolume,
  spokenDuration,
  spokenTrainingTime,
  spokenUnit,
  spokenVolume,
  unitName,
} from "../format";
import type { CountKind, Unit } from "../format";

const en = createI18n("en");
const uk = createI18n("uk");

// Intl writes Ukrainian thousands with a no-break space.
const NBSP = " ";

describe("count formatting", () => {
  const counts = [1, 2, 5, 11, 21, 22] as const;

  it.each<[CountKind, string[]]>([
    [
      "sets",
      [
        "1 підхід",
        "2 підходи",
        "5 підходів",
        "11 підходів",
        "21 підхід",
        "22 підходи",
      ],
    ],
    [
      "reps",
      [
        "1 повторення",
        "2 повторення",
        "5 повторень",
        "11 повторень",
        "21 повторення",
        "22 повторення",
      ],
    ],
    [
      "exercises",
      ["1 вправа", "2 вправи", "5 вправ", "11 вправ", "21 вправа", "22 вправи"],
    ],
    [
      "workouts",
      [
        "1 тренування",
        "2 тренування",
        "5 тренувань",
        "11 тренувань",
        "21 тренування",
        "22 тренування",
      ],
    ],
    [
      "routines",
      [
        "1 комплекс",
        "2 комплекси",
        "5 комплексів",
        "11 комплексів",
        "21 комплекс",
        "22 комплекси",
      ],
    ],
    [
      "workoutSessions",
      [
        "1 тренування",
        "2 тренування",
        "5 тренувань",
        "11 тренувань",
        "21 тренування",
        "22 тренування",
      ],
    ],
    [
      "entries",
      [
        "1 запис",
        "2 записи",
        "5 записів",
        "11 записів",
        "21 запис",
        "22 записи",
      ],
    ],
    [
      "hours",
      ["1 година", "2 години", "5 годин", "11 годин", "21 година", "22 години"],
    ],
    [
      "minutes",
      [
        "1 хвилина",
        "2 хвилини",
        "5 хвилин",
        "11 хвилин",
        "21 хвилина",
        "22 хвилини",
      ],
    ],
  ])("counts %s in Ukrainian", (kind, expected) => {
    expect(counts.map((count) => formatCount(uk, kind, count))).toStrictEqual(
      expected
    );
  });

  it.each<[CountKind, string, string]>([
    ["sets", "set", "sets"],
    ["reps", "rep", "reps"],
    ["exercises", "exercise", "exercises"],
    ["workouts", "workout", "workouts"],
    ["routines", "routine", "routines"],
    ["workoutSessions", "workout session", "workout sessions"],
    ["hours", "hour", "hours"],
    ["minutes", "minute", "minutes"],
    ["entries", "entry", "entries"],
  ])("counts %s in English", (kind, one, other) => {
    expect(counts.map((count) => formatCount(en, kind, count))).toStrictEqual([
      `1 ${one}`,
      `2 ${other}`,
      `5 ${other}`,
      `11 ${other}`,
      `21 ${other}`,
      `22 ${other}`,
    ]);
  });

  it("formats the count for the language", () => {
    expect(formatCount(en, "reps", 1250)).toBe("1,250 reps");
    expect(formatCount(uk, "reps", 1250)).toBe(`1${NBSP}250 повторень`);
  });
});

describe("number formatting", () => {
  it("writes a number as the language does", () => {
    expect(formatNumber(en, 62.5)).toBe("62.5");
    expect(formatNumber(uk, 62.5)).toBe("62,5");
    expect(formatNumber(en, 12_500)).toBe("12,500");
    expect(formatNumber(uk, 12_500)).toBe(`12${NBSP}500`);
  });

  it("accepts field precision and grouping options without changing defaults", () => {
    const translator = createI18n("en");
    setDeviceConventions(translator, { region: "DE", uses24hourClock: null });
    expect(
      formatNumber(translator, 10_000.125, {
        maximumFractionDigits: 2,
        useGrouping: false,
      })
    ).toBe("10000,13");
    expect(formatNumber(translator, 10_000.125)).toBe("10.000,125");
    expect(formatNumber(en, 10_000)).toBe("10,000");
  });
});

describe("units", () => {
  it.each<[Unit, string, string, string, string]>([
    ["kg", "kg", "62.5 kg", "кг", "62,5 кг"],
    ["lbs", "lbs", "62.5 lbs", "фунт", "62,5 фунт"],
    ["cm", "cm", "62.5 cm", "см", "62,5 см"],
    ["in", "in", "62.5 in", "дюйм", "62,5 дюйм"],
  ])("%s in both languages", (unit, enName, enValue, ukName, ukValue) => {
    expect(unitName(en, unit)).toBe(enName);
    expect(formatUnit(en, 62.5, unit)).toBe(enValue);
    expect(unitName(uk, unit)).toBe(ukName);
    expect(formatUnit(uk, 62.5, unit)).toBe(ukValue);
  });

  it("spells English units out for VoiceOver, counted", () => {
    expect(spokenUnit(en, 1, "kg")).toBe("1 kilogram");
    expect(spokenUnit(en, 32.5, "kg")).toBe("32.5 kilograms");
    expect(spokenUnit(en, 225, "lbs")).toBe("225 pounds");
  });

  it("spells Ukrainian kilograms out for VoiceOver, counted", () => {
    expect(spokenUnit(uk, 1, "kg")).toBe("1 кілограм");
    expect(spokenUnit(uk, 2, "kg")).toBe("2 кілограми");
    expect(spokenUnit(uk, 5, "kg")).toBe("5 кілограмів");
    expect(spokenUnit(uk, 32.5, "kg")).toBe("32,5 кілограма");
  });

  it("spells other Ukrainian units out for VoiceOver, counted", () => {
    expect(spokenUnit(uk, 21, "lbs")).toBe("21 фунт");
    expect(spokenUnit(uk, 180, "cm")).toBe("180 сантиметрів");
    expect(spokenUnit(uk, 3, "in")).toBe("3 дюйми");
  });
});

describe("weight formatting", () => {
  it("uses the measurement system's unit, whatever the language", () => {
    expect(formatWeight(en, 70, "metric")).toBe("70 kg");
    expect(formatWeight(en, 155, "us")).toBe("155 lbs");
    expect(formatWeight(en, 155, "uk")).toBe("155 lbs");
    expect(formatWeight(uk, 62.5, "metric")).toBe("62,5 кг");
    expect(formatWeight(uk, 155, "us")).toBe("155 фунт");
  });
});

describe("height formatting", () => {
  it("shows metric heights in centimeters", () => {
    expect(formatHeight(en, 180, "metric")).toBe("180 cm");
    expect(formatHeight(uk, 180.5, "metric")).toBe("180,5 см");
  });

  it("shows imperial heights in feet and inches", () => {
    expect(formatHeight(en, 71, "us")).toBe("5′ 11″");
    expect(formatHeight(en, 60, "us")).toBe("5′ 0″");
    expect(formatHeight(en, 71.6, "us")).toBe("6′ 0″");
    expect(formatHeight(uk, 72, "uk")).toBe("6′ 0″");
  });
});

describe("workout duration formatting", () => {
  const start = "2026-10-29T10:00:00.000Z";

  it("shows minutes, then hours and minutes past an hour", () => {
    expect(formatWorkoutDuration(en, start, "2026-10-29T10:42:00.000Z")).toBe(
      "42min"
    );
    expect(formatWorkoutDuration(en, start, "2026-10-29T11:05:00.000Z")).toBe(
      "1h 5min"
    );
    expect(formatWorkoutDuration(uk, start, "2026-10-29T10:42:00.000Z")).toBe(
      "42 хв"
    );
    expect(formatWorkoutDuration(uk, start, "2026-10-29T11:05:00.000Z")).toBe(
      "1 год 5 хв"
    );
  });

  it("reads clock skew as no time at all", () => {
    expect(formatWorkoutDuration(en, start, "2026-10-29T09:00:00.000Z")).toBe(
      "0min"
    );
  });
});

describe("duration formatting", () => {
  const MINUTE_MS = 60_000;

  it("shows hours and minutes, rounded to the minute", () => {
    expect(formatDuration(en, 0)).toBe("0min");
    expect(formatDuration(en, 42 * MINUTE_MS + 20_000)).toBe("42min");
    expect(formatDuration(en, 12 * 60 * MINUTE_MS + 5 * MINUTE_MS)).toBe(
      "12h 5min"
    );
    expect(formatDuration(uk, 125 * MINUTE_MS)).toBe("2 год 5 хв");
  });

  it("reads a negative span as no time at all", () => {
    expect(formatDuration(en, -MINUTE_MS)).toBe("0min");
  });
});

describe("short duration formatting", () => {
  const MINUTE_MS = 60_000;

  it("writes hours and two-digit minutes", () => {
    expect(formatShortDuration(en, 135 * MINUTE_MS)).toBe("2h 15m");
    expect(formatShortDuration(en, 185 * MINUTE_MS)).toBe("3h 05m");
    expect(formatShortDuration(en, 60 * MINUTE_MS)).toBe("1h 00m");
    expect(formatShortDuration(uk, 185 * MINUTE_MS)).toBe("3 год 05 хв");
  });

  it("writes minutes alone under an hour", () => {
    expect(formatShortDuration(en, 42 * MINUTE_MS + 20_000)).toBe("42m");
    expect(formatShortDuration(en, 0)).toBe("0m");
    expect(formatShortDuration(uk, 25 * MINUTE_MS)).toBe("25 хв");
  });

  it("reads a negative span as no time at all", () => {
    expect(formatShortDuration(en, -MINUTE_MS)).toBe("0m");
  });

  it("spells a duration out for VoiceOver", () => {
    expect(spokenDuration(en, 135 * MINUTE_MS)).toBe("2 hours 15 minutes");
    expect(spokenDuration(en, 60 * MINUTE_MS)).toBe("1 hour");
    expect(spokenDuration(en, 25 * MINUTE_MS)).toBe("25 minutes");
    expect(spokenDuration(en, 0)).toBe("0 minutes");
    expect(spokenDuration(uk, 125 * MINUTE_MS)).toBe("2 години 5 хвилин");
  });

  it("joins hours and minutes the language's way", () => {
    expect(spokenDuration(createI18n("de"), 135 * MINUTE_MS)).toBe(
      "2 Stunden und 15 Minuten"
    );
    expect(spokenDuration(createI18n("ja"), 135 * MINUTE_MS)).toBe("2時間15分");
  });
});

describe("volume formatting", () => {
  it("shows a Workout Session's volume in whole kilograms or pounds", () => {
    expect(formatVolume(en, 0, "kg")).toBe("0 kg");
    expect(formatVolume(en, 12_505.4, "kg")).toBe("12,505 kg");
    expect(formatVolume(en, 661.4, "lbs")).toBe("661 lbs");
    expect(formatVolume(en, 661.5, "lbs")).toBe("662 lbs");
    expect(formatVolume(uk, 661.4, "lbs")).toBe("661 фунт");
  });

  it("spells the same whole volume out for VoiceOver", () => {
    expect(spokenVolume(en, 661.4, "lbs")).toBe("661 pounds");
    expect(spokenVolume(en, 1.2, "kg")).toBe("1 kilogram");
  });
});

describe("compact volume formatting", () => {
  it("shows kilograms below a tonne, then switches to tonnes", () => {
    expect(formatCompactVolume(en, 0, "kg")).toBe("0 kg");
    expect(formatCompactVolume(en, 999.4, "kg")).toBe("999 kg");
    expect(formatCompactVolume(en, 999.6, "kg")).toBe("1 t");
    expect(formatCompactVolume(en, 1000, "kg")).toBe("1 t");
  });

  it("localizes kilograms and tonnes to one decimal", () => {
    expect(formatCompactVolume(en, 136_249, "kg")).toBe("136.2 t");
    expect(formatCompactVolume(uk, 136_249, "kg")).toBe("136,2 т");
    expect(formatCompactVolume(uk, 850, "kg")).toBe("850 кг");
    expect(formatCompactVolume(en, 1_250_000, "kg")).toBe("1,250 t");
  });

  it("shows pounds below a thousand, then thousands of pounds", () => {
    expect(formatCompactVolume(en, 0, "lbs")).toBe("0 lbs");
    expect(formatCompactVolume(en, 940, "lbs")).toBe("940 lbs");
    expect(formatCompactVolume(en, 300_420, "lbs")).toBe("300.4K lbs");
    expect(formatCompactVolume(uk, 300_420, "lbs")).toBe("300,4 тис. фунт");
  });

  it("spells English kilograms and tonnes out for VoiceOver", () => {
    expect(spokenCompactVolume(en, 0, "kg")).toBe("0 kilograms");
    expect(spokenCompactVolume(en, 850, "kg")).toBe("850 kilograms");
    expect(spokenCompactVolume(en, 1000, "kg")).toBe("1 tonne");
    expect(spokenCompactVolume(en, 136_249, "kg")).toBe("136.2 tonnes");
  });

  it("spells Ukrainian and imperial compact volumes out for VoiceOver", () => {
    expect(spokenCompactVolume(uk, 5000, "kg")).toBe("5 тонн");
    expect(spokenCompactVolume(uk, 136_249, "kg")).toBe("136,2 тонни");
    expect(spokenCompactVolume(en, 300_420, "lbs")).toBe(
      "300.4 thousand pounds"
    );
    expect(spokenCompactVolume(uk, 2000, "lbs")).toBe("2 тисячі фунтів");
  });
});

describe("training time formatting", () => {
  const SECOND = 1000;
  const MINUTE = 60 * SECOND;
  const HOUR = 60 * MINUTE;

  it("shows whole hours from an hour on, rounding down", () => {
    expect(formatTrainingTime(en, HOUR)).toBe("1h");
    expect(formatTrainingTime(en, 36 * HOUR + 59 * MINUTE)).toBe("36h");
    expect(formatTrainingTime(en, 1234 * HOUR)).toBe("1,234h");
    expect(formatTrainingTime(uk, 36 * HOUR)).toBe("36 год");
    expect(formatTrainingTime(uk, 1234 * HOUR)).toBe(`1${NBSP}234 год`);
  });

  it("shows minutes while under an hour", () => {
    expect(formatTrainingTime(en, 42 * MINUTE + 20 * SECOND)).toBe("42min");
    expect(formatTrainingTime(uk, 42 * MINUTE)).toBe("42 хв");
  });

  it("rounds to the minute, so 59.5 minutes is an hour", () => {
    expect(formatTrainingTime(en, 59 * MINUTE + 30 * SECOND)).toBe("1h");
  });

  it("shows no training as zero hours", () => {
    expect(formatTrainingTime(en, 0)).toBe("0h");
    expect(formatTrainingTime(en, 20 * SECOND)).toBe("0h");
    expect(formatTrainingTime(uk, 0)).toBe("0 год");
  });

  it("reads a negative or unreadable length as no training", () => {
    expect(formatTrainingTime(en, -MINUTE)).toBe("0h");
    expect(formatTrainingTime(en, Number.NaN)).toBe("0h");
    expect(spokenTrainingTime(en, Number.NaN)).toBe("0 hours");
  });

  it("spells it out for VoiceOver in English", () => {
    expect(spokenTrainingTime(en, 0)).toBe("0 hours");
    expect(spokenTrainingTime(en, HOUR)).toBe("1 hour");
    expect(spokenTrainingTime(en, 36 * HOUR)).toBe("36 hours");
    expect(spokenTrainingTime(en, MINUTE)).toBe("1 minute");
    expect(spokenTrainingTime(en, 42 * MINUTE)).toBe("42 minutes");
  });

  it("spells Ukrainian hours out for VoiceOver, with each plural form", () => {
    expect(spokenTrainingTime(uk, HOUR)).toBe("1 година");
    expect(spokenTrainingTime(uk, 3 * HOUR)).toBe("3 години");
    expect(spokenTrainingTime(uk, 36 * HOUR)).toBe("36 годин");
  });

  it("spells Ukrainian minutes out for VoiceOver, with each plural form", () => {
    expect(spokenTrainingTime(uk, 21 * MINUTE)).toBe("21 хвилина");
    expect(spokenTrainingTime(uk, 42 * MINUTE)).toBe("42 хвилини");
    expect(spokenTrainingTime(uk, 45 * MINUTE)).toBe("45 хвилин");
  });
});
