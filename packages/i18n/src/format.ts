import { inchesToFeetAndInches } from "@fitme/core";
import type { MeasurementSystem } from "@fitme/core";
import type { i18n } from "i18next";

/**
 * What the helpers read from an i18next instance: its `t`, and its language
 * for numbers. `createI18n`'s instance, or the app's.
 */
export type Translator = Pick<i18n, "language" | "t">;

/** The unit codes heights and weights are stored and shown in (the Profile's `units`). */
export type Unit = "cm" | "in" | "kg" | "lbs";

/** Everything the app counts, each a plural in the catalogs (`counts.<kind>`). */
export type CountKind =
  | "entries"
  | "exercises"
  | "hours"
  | "minutes"
  | "reps"
  | "routines"
  | "sets"
  | "workoutSessions"
  | "workouts";

/**
 * The device's conventions dates and numbers follow, next to the App
 * language's words: its region (`UA`, `GB`) and its clock.
 */
export interface DeviceConventions {
  /** The device region, `null` for none. */
  region: string | null;
  /** The device's clock: 24-hour, 12-hour, or `null` for the locale's own. */
  uses24hourClock: boolean | null;
}

const NO_CONVENTIONS: DeviceConventions = {
  region: null,
  uses24hourClock: null,
};

// Per instance, so tests' instances never share the app's device.
const conventionsByInstance = new WeakMap<object, DeviceConventions>();

const isObject = (value: unknown): value is object =>
  (typeof value === "object" && value !== null) || typeof value === "function";

/**
 * What a wrapper of an instance points back at as `__original`. Read as a
 * property, never with `in`: react-i18next 18's wrapper is a Proxy whose `get`
 * answers it with no `has` trap, so `"__original" in wrapper` is false.
 */
const originalOf = (wrapper: unknown): unknown => {
  if (!isObject(wrapper)) {
    return undefined;
  }

  const { __original: original }: { readonly __original?: unknown } = wrapper;

  return original;
};

/**
 * Sets the device's region and clock for an instance's dates and numbers,
 * the catalogs' `{{…, number}}` placeholders included. Without them, the App
 * language's own conventions apply.
 */
export const setDeviceConventions = (
  translator: Translator,
  conventions: DeviceConventions
): void => {
  const original = originalOf(translator);

  conventionsByInstance.set(
    isObject(original) ? original : translator,
    conventions
  );
};

/**
 * The instance behind a translator. react-i18next's `useTranslation().i18n`
 * is a Proxy of it pointing back at it as `__original` (a copy before
 * react-i18next 18), and the app's `useI18n()` a view inheriting from either.
 */
const instanceOf = (translator: Translator): object => {
  let current: unknown = translator;

  while (isObject(current)) {
    if (conventionsByInstance.has(current)) {
      return current;
    }

    const original = originalOf(current);

    current =
      isObject(original) && original !== current
        ? original
        : Object.getPrototypeOf(current);
  }

  return translator;
};

const conventionsOf = (translator: Translator): DeviceConventions =>
  conventionsByInstance.get(instanceOf(translator)) ?? NO_CONVENTIONS;

/** The device region set for an instance, `null` for none. */
export const regionOf = (translator: Translator): string | null =>
  conventionsOf(translator).region;

// A BCP 47 region subtag: two letters (`UA`) or three digits (`419`).
const REGION = /^(?:[A-Z]{2}|\d{3})$/u;
const REGION_SUFFIX = /-(?:[A-Z]{2}|\d{3})$/u;

/** A language with a region, when the region is a usable one: `uk-UA`. */
export const withRegion = (language: string, region: string | null): string =>
  region !== null && REGION.test(region)
    ? `${language.replace(REGION_SUFFIX, "")}-${region}`
    : language;

/**
 * The locale dates and numbers are written in: the App language plus the
 * device region (`uk-UA`, `en-GB`), so a Ukrainian speaker gets Ukrainian
 * month names in their region's order.
 */
export const formatLocale = (translator: Translator): string =>
  withRegion(translator.language, regionOf(translator));

// Intl number formatters are costly to build, and the app formats in lists.
const numberFormats = new Map<string, Intl.NumberFormat>();

/** A cached `Intl.NumberFormat` for a locale and its options. */
export const numberFormat = (
  locale: string,
  options: Intl.NumberFormatOptions = {}
): Intl.NumberFormat => {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = numberFormats.get(key);

  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    numberFormats.set(key, format);
  }

  return format;
};

// Never cached: a date formatter keeps the time zone it was built in, and
// the device may move to another one while the app stays open.
const dateFormat = (
  locale: string,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat => new Intl.DateTimeFormat(locale, options);

/**
 * A number as the App language and device region write it: `62.5` / `62,5`,
 * `12,500` / `12 500`. The catalogs' `{{…, number}}` placeholders format the
 * same way.
 */
export const formatNumber = (
  translator: Translator,
  value: number,
  options?: Intl.NumberFormatOptions
): string => numberFormat(formatLocale(translator), options).format(value);

/** The dates the app shows, each in the locale's own order and words. */
const DATE_STYLES = {
  /** `October 21`, `21 October`, `21 жовтня`. */
  dayMonth: { day: "numeric", month: "long" },
  /** `October 21, 2026`, `21 жовтня 2026 р.`. */
  dayMonthYear: { day: "numeric", month: "long", year: "numeric" },
  /** A date tile's day: `21`. */
  dayOfMonth: { day: "numeric" },
  /** A month heading: `October 2026`, `жовтень 2026 р.`. */
  monthYear: { month: "long", year: "numeric" },
  /**
   * A month on its own, as a heading: `December`, `Грудень`, `12月`. The
   * nominative form (never a date's genitive, `грудня`), with a capital
   * first letter.
   */
  standaloneMonth: { month: "long" },
  /** A chart column's week: `Oct 21`, `21 Oct`, `21 жовт.`. */
  shortDayMonth: { day: "numeric", month: "short" },
  /** A date tile's weekday: `Wed`, `ср`. */
  weekday: { weekday: "short" },
  /**
   * A day circle's initial: `W`, `С`. Display only: two days can share one
   * (`T` for Tuesday and Thursday), so speak `longWeekday` instead.
   */
  narrowWeekday: { weekday: "narrow" },
  /** A weekday spelled out: `Wednesday`, `середа`. */
  longWeekday: { weekday: "long" },
  /** `Wed, Oct 21`, `ср, 21 жовт.`. */
  weekdayDayMonth: { day: "numeric", month: "short", weekday: "short" },
  /** `Wed, Oct 21, 2026`, `ср, 21 жовт. 2026 р.`. */
  weekdayDayMonthYear: {
    day: "numeric",
    month: "short",
    weekday: "short",
    year: "numeric",
  },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type DateStyle = keyof typeof DATE_STYLES;

const DATE_WHITESPACE = /\s+/gu;
const CJK_DATE_LOCALE = /^(?:ja|ko|zh)(?:-|$)/u;

/**
 * A text with its first letter upper-cased the locale's way. A month name
 * starts with one UTF-16 unit in every App language, so slicing one is safe.
 */
const capitalized = (text: string, locale: string): string =>
  text.slice(0, 1).toLocaleUpperCase(locale) + text.slice(1);

/**
 * A style's options, but where a CJK locale writes it with the month's
 * number: a chart tick (`10/12`) and a month heading (`12月`, `12월`, where
 * Simplified Chinese's long form, `十二月`, reads oddly beside a year).
 */
const cjkOptions = (
  style: DateStyle,
  isCjk: boolean
): Intl.DateTimeFormatOptions => {
  if (isCjk && style === "shortDayMonth") {
    return { day: "numeric", month: "numeric" };
  }

  if (isCjk && style === "standaloneMonth") {
    return { month: "numeric" };
  }

  return DATE_STYLES[style];
};

/** A date in one of the app's styles, as the App language and device region write it. */
export const formatDate = (
  translator: Translator,
  date: Date,
  style: DateStyle
): string => {
  const locale = formatLocale(translator);
  const isCjk = CJK_DATE_LOCALE.test(locale);
  const compactCjk = style === "shortDayMonth" && isCjk;

  const format = dateFormat(locale, cjkOptions(style, isCjk));

  if (
    style === "shortDayMonth" &&
    (locale === "pt" || locale.startsWith("pt-"))
  ) {
    return format
      .formatToParts(date)
      .map(({ type, value }) =>
        type === "literal" && value.trim() === "de" ? " " : value
      )
      .join("")
      .replaceAll(DATE_WHITESPACE, " ")
      .trim();
  }

  const text = format.format(date);

  if (style === "standaloneMonth") {
    return capitalized(text, locale);
  }

  return compactCjk ? text.replaceAll(DATE_WHITESPACE, "") : text;
};

/** A time of day on the device's clock: `18:05` or `6:05 PM`. */
export const formatTime = (translator: Translator, date: Date): string => {
  const { uses24hourClock } = conventionsOf(translator);

  const options: Intl.DateTimeFormatOptions = {
    hour: "numeric",
    minute: "2-digit",
  };

  if (uses24hourClock !== null) {
    options.hour12 = !uses24hourClock;
  }

  return dateFormat(formatLocale(translator), options).format(date);
};

/** `3 sets`, `3 підходи`, `5 підходів`: a count with its plural form. */
export const formatCount = (
  translator: Translator,
  kind: CountKind,
  count: number
): string => translator.t(`counts.${kind}`, { count });

/** A unit's short name on its own, for a column header: `kg`, `кг`. */
export const unitName = (translator: Translator, unit: Unit): string =>
  translator.t(`unitNames.${unit}`);

/** A value with its unit: `62.5 kg`, `62,5 кг`. */
export const formatUnit = (
  translator: Translator,
  value: number,
  unit: Unit
): string => translator.t(`units.${unit}`, { value });

/** A value with its unit spelled out, for VoiceOver: `32.5 kilograms`. */
export const spokenUnit = (
  translator: Translator,
  value: number,
  unit: Unit
): string => translator.t(`spokenUnits.${unit}`, { count: value });

/** The unit a measurement system stores weights in. */
export const weightUnitOf = (measurementSystem: MeasurementSystem): Unit =>
  measurementSystem === "metric" ? "kg" : "lbs";

/** A weight in the measurement system's unit (the User's choice, not the language's). */
export const formatWeight = (
  translator: Translator,
  weight: number,
  measurementSystem: MeasurementSystem
): string => formatUnit(translator, weight, weightUnitOf(measurementSystem));

/** A height: centimeters for metric, otherwise feet and inches (`5′ 11″`). */
export const formatHeight = (
  translator: Translator,
  height: number,
  measurementSystem: MeasurementSystem
): string => {
  if (measurementSystem === "metric") {
    return formatUnit(translator, height, "cm");
  }

  const { feet, inches } = inchesToFeetAndInches(height);

  return `${feet}′ ${inches}″`;
};

const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;

/** A length in whole minutes: rounded, and never negative or not a number. */
const totalMinutesOf = (durationMs: number): number =>
  Number.isFinite(durationMs)
    ? Math.max(0, Math.round(durationMs / MINUTE_MS))
    : 0;

/** A length of time in hours and minutes: `42min`, `12h 5min` (`12 год 5 хв`). */
export const formatDuration = (
  translator: Translator,
  durationMs: number
): string => {
  const totalMinutes = totalMinutesOf(durationMs);
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;

  return hours > 0
    ? translator.t("duration.hoursMinutes", { hours, minutes })
    : translator.t("duration.minutes", { minutes });
};

const TWO_DIGITS = { minimumIntegerDigits: 2 } as const;

/**
 * A length of time, compact: hours and two-digit minutes, or minutes alone
 * under an hour: `2h 15m`, `3h 05m`, `42m` (`3 год 05 хв`).
 */
export const formatShortDuration = (
  translator: Translator,
  durationMs: number
): string => {
  const totalMinutes = totalMinutesOf(durationMs);
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;

  return hours > 0
    ? translator.t("duration.shortHoursMinutes", {
        hours,
        minutes: formatNumber(translator, minutes, TWO_DIGITS),
      })
    : translator.t("duration.shortMinutes", { minutes });
};

/** A length of time spelled out for VoiceOver: `2 hours 15 minutes`, `1 hour`. */
export const spokenDuration = (
  translator: Translator,
  durationMs: number
): string => {
  const totalMinutes = totalMinutesOf(durationMs);
  const hours = Math.floor(totalMinutes / MINUTES_PER_HOUR);
  const minutes = totalMinutes % MINUTES_PER_HOUR;

  if (hours === 0) {
    return formatCount(translator, "minutes", minutes);
  }

  return minutes === 0
    ? formatCount(translator, "hours", hours)
    : translator.t("duration.spokenHoursMinutes", {
        hours: formatCount(translator, "hours", hours),
        minutes: formatCount(translator, "minutes", minutes),
      });
};

/** A finished workout's length: `42min`, `1h 5min` (`42 хв`, `1 год 5 хв`). */
export const formatWorkoutDuration = (
  translator: Translator,
  startedAt: string,
  finishedAt: string
): string =>
  formatDuration(
    translator,
    new Date(finishedAt).getTime() - new Date(startedAt).getTime()
  );

/**
 * Training time, whole hours or minutes under an hour, rounded to the minute:
 * no training at all is in hours, so it reads `0h`, not `0min`.
 */
const trainingTime = (durationMs: number) => {
  const totalMinutes = totalMinutesOf(durationMs);

  return totalMinutes > 0 && totalMinutes < MINUTES_PER_HOUR
    ? ({ kind: "minutes", value: totalMinutes } as const)
    : ({
        kind: "hours",
        value: Math.floor(totalMinutes / MINUTES_PER_HOUR),
      } as const);
};

/**
 * The Lifetime totals' training time: whole hours (`36h`, `36 год`), or
 * minutes while under an hour (`42min`).
 */
export const formatTrainingTime = (
  translator: Translator,
  durationMs: number
): string => {
  const { kind, value } = trainingTime(durationMs);

  return kind === "hours"
    ? translator.t("duration.hours", { hours: value })
    : translator.t("duration.minutes", { minutes: value });
};

/** `formatTrainingTime` spelled out for VoiceOver: `36 hours`, `42 minutes`. */
export const spokenTrainingTime = (
  translator: Translator,
  durationMs: number
): string => {
  const { kind, value } = trainingTime(durationMs);

  return formatCount(translator, kind, value);
};

const THOUSAND = 1000;

/** The units weights are stored in. */
type WeightUnit = Extract<Unit, "kg" | "lbs">;

/**
 * A large volume, compact: whole kilograms or pounds below a thousand, then
 * tonnes (`kg`) or thousands of pounds (`lbs`) to one decimal.
 */
const compactVolume = (volume: number, unit: WeightUnit) => {
  const whole = Math.round(volume);

  if (whole < THOUSAND) {
    return { compact: null, unit, value: whole } as const;
  }

  const thousandsToOneDecimal = Math.round((volume / THOUSAND) * 10) / 10;

  return {
    compact: unit === "kg" ? "t" : "thousandLbs",
    unit,
    value: thousandsToOneDecimal,
  } as const;
};

/**
 * A Workout Session's volume in whole kilograms or pounds: `12,505 kg`,
 * `661 lbs`. History's rows, the Workout Session's stats and the Workout
 * Summary all show it this way, so one session reads the same on each.
 */
export const formatVolume = (
  translator: Translator,
  volume: number,
  unit: WeightUnit
): string => formatUnit(translator, Math.round(volume), unit);

/** `formatVolume` spelled out for VoiceOver: `661 pounds`. */
export const spokenVolume = (
  translator: Translator,
  volume: number,
  unit: WeightUnit
): string => spokenUnit(translator, Math.round(volume), unit);

/**
 * A total volume, compact, in its unit: `850 kg`, `136.2 t`, `300.4K lbs`
 * (`136,2 т`, `300,4 тис. фунт`). Zero is `0 kg`.
 */
export const formatCompactVolume = (
  translator: Translator,
  volume: number,
  unit: WeightUnit
): string => {
  const { compact, value } = compactVolume(volume, unit);

  return compact === null
    ? formatUnit(translator, value, unit)
    : translator.t(`compactUnits.${compact}`, { value });
};

/** `formatCompactVolume` spelled out for VoiceOver: `136.2 tonnes`. */
export const spokenCompactVolume = (
  translator: Translator,
  volume: number,
  unit: WeightUnit
): string => {
  const { compact, value } = compactVolume(volume, unit);

  return compact === null
    ? spokenUnit(translator, value, unit)
    : translator.t(`spokenCompactUnits.${compact}`, { count: value });
};
