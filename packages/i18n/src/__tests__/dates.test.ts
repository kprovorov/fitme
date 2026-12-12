import type { AppLanguage } from "@fitme/core";
import { describe, expect, it, vi } from "vitest";

import { createI18n } from "..";
import {
  formatDate,
  formatLocale,
  formatNumber,
  formatTime,
  setDeviceConventions,
} from "../format";

/** An instance in an App language, on a device with a region and a clock. */
const on = (
  language: AppLanguage,
  region: string | null,
  uses24hourClock: boolean | null = null
) => {
  const instance = createI18n(language);
  setDeviceConventions(instance, { region, uses24hourClock });

  return instance;
};

const viewOf = (
  instance: ReturnType<typeof on>,
  properties: PropertyDescriptorMap = {}
) => {
  const view: unknown = Object.create(instance, properties);

  const inheritsInstance = (value: unknown): value is typeof instance =>
    value !== null &&
    typeof value === "object" &&
    Object.prototype.isPrototypeOf.call(instance, value);

  if (!inheritsInstance(view)) {
    throw new TypeError("Expected a view inheriting from the instance");
  }

  return view;
};

// A 12-hour Ukrainian time: `6:05 пп`, whatever space ICU puts before it.
const SIX_OH_FIVE_12_HOUR = /^6:05\s/u;

// 2026-10-21 18:05, local time.
const evening = new Date(2026, 9, 21, 18, 5);

describe("date locales", () => {
  it("is the App language plus the device region", () => {
    expect(formatLocale(on("uk", "UA"))).toBe("uk-UA");
    expect(formatLocale(on("en", "GB"))).toBe("en-GB");
    // A Ukrainian speaker in Poland: Ukrainian words, Polish conventions.
    expect(formatLocale(on("uk", "PL"))).toBe("uk-PL");
  });

  it("replaces a Portuguese catalog's region with the device region", () => {
    const portuguese = on("pt-PT", "BR");
    expect(formatLocale(portuguese)).toBe("pt-BR");
    expect(formatNumber(portuguese, 1234.5)).toBe("1.234,5");
    expect(formatNumber(on("pt-BR", "PT"), 1234.5)).toBe(
      new Intl.NumberFormat("pt-PT").format(1234.5)
    );
  });

  it("preserves Chinese script when applying the device region", () => {
    expect(formatLocale(on("zh-Hant", "HK"))).toBe("zh-Hant-HK");
    expect(formatLocale(on("zh-Hans", "CN"))).toBe("zh-Hans-CN");
    expect(() =>
      formatDate(on("zh-Hant", "TW"), evening, "monthYear")
    ).not.toThrow();
  });

  it("is the App language alone without a usable region", () => {
    expect(formatLocale(createI18n("uk"))).toBe("uk");
    expect(formatLocale(on("en", null))).toBe("en");
    expect(formatLocale(on("en", "not a region"))).toBe("en");
  });

  it("reads the instance's device through a copy or view of it", () => {
    const instance = on("uk", "UA");
    // react-i18next's copy of the instance, and a view inheriting from it.
    const copy = viewOf(instance, { __original: { value: instance } });

    expect(formatLocale(copy)).toBe("uk-UA");
    expect(formatLocale(viewOf(copy))).toBe("uk-UA");
    expect(formatLocale(viewOf(instance))).toBe("uk-UA");
  });

  it("reads the instance's device through react-i18next 18's proxy of it", () => {
    const instance = on("uk", "UA");

    // react-i18next 18 forwards to the instance through a Proxy that answers
    // `__original` from its `get` trap only, so `"__original" in` is false.
    const proxy = new Proxy(instance, {
      get: (target, prop: keyof typeof instance | "__original") =>
        prop === "__original" ? target : target[prop],
    });

    expect(formatLocale(proxy)).toBe("uk-UA");
    expect(formatLocale(viewOf(proxy))).toBe("uk-UA");

    setDeviceConventions(proxy, { region: "PL", uses24hourClock: null });
    expect(formatLocale(instance)).toBe("uk-PL");
  });

  it("follows the App language when it changes", async () => {
    const instance = on("en", "UA");
    await instance.changeLanguage("uk");
    expect(formatLocale(instance)).toBe("uk-UA");
  });
});

describe("dates", () => {
  it("writes a Ukrainian date with a Ukrainian month, day before month", () => {
    const uk = on("uk", "UA");
    expect(formatDate(uk, evening, "dayMonth")).toBe("21 жовтня");
    expect(formatDate(uk, evening, "dayMonthYear")).toBe("21 жовтня 2026 р.");
    expect(formatDate(uk, evening, "monthYear")).toBe("жовтень 2026 р.");
    expect(formatDate(uk, evening, "shortDayMonth")).toBe("21 жовт.");
  });

  it("writes a day's initial and its full name for a week's day circles", () => {
    expect(formatDate(on("en", "US"), evening, "narrowWeekday")).toBe("W");
    expect(formatDate(on("en", "US"), evening, "longWeekday")).toBe(
      "Wednesday"
    );
    expect(formatDate(on("uk", "UA"), evening, "narrowWeekday")).toBe("С");
    expect(formatDate(on("uk", "UA"), evening, "longWeekday")).toBe("середа");
  });

  it("orders an English date the device region's way", () => {
    expect(formatDate(on("en", "US"), evening, "dayMonth")).toBe("October 21");
    expect(formatDate(on("en", "GB"), evening, "dayMonth")).toBe("21 October");
    expect(formatDate(on("en", "US"), evening, "shortDayMonth")).toBe("Oct 21");
    expect(formatDate(on("en", "GB"), evening, "shortDayMonth")).toBe("21 Oct");
    expect(formatDate(on("en", "US"), evening, "weekdayDayMonthYear")).toBe(
      "Wed, Oct 21, 2026"
    );
  });

  it.each<[AppLanguage, string | null, string, string]>([
    ["pt-BR", null, "21 set.", "5 out."],
    ["pt-PT", null, "21/09", "5/10"],
    ["pt-PT", "BR", "21 set.", "5 out."],
    ["pt-BR", "PT", "21/09", "5/10"],
  ])(
    "compacts Portuguese chart dates in %s with region %s",
    (language, region, september, october) => {
      const instance = on(language, region);

      expect(
        formatDate(instance, new Date(2026, 8, 21, 12), "shortDayMonth")
      ).toBe(september);
      expect(
        formatDate(instance, new Date(2026, 9, 5, 12), "shortDayMonth")
      ).toBe(october);
      expect(formatDate(instance, new Date(2026, 8, 21, 12), "dayMonth")).toBe(
        "21 de setembro"
      );
    }
  );

  it("normalizes split Portuguese connector literals from native Intl", () => {
    const instance = on("pt-BR", "BR");

    const parts = vi
      .spyOn(Intl.DateTimeFormat.prototype, "formatToParts")
      .mockReturnValueOnce([
        { type: "literal", value: "\u00A0" },
        { type: "day", value: "21" },
        { type: "literal", value: "\u00A0" },
        { type: "literal", value: "de" },
        { type: "literal", value: "\u202F" },
        { type: "month", value: "set." },
        { type: "literal", value: " " },
      ]);

    try {
      expect(formatDate(instance, evening, "shortDayMonth")).toBe("21 set.");
    } finally {
      parts.mockRestore();
    }
  });

  it.each<[AppLanguage, string, string, string]>([
    ["ja", "JP", "10/12", "10月12日"],
    ["ko", "KR", "10.12.", "10월 12일"],
    ["zh-Hans", "CN", "10/12", "10月12日"],
    ["zh-Hant", "TW", "10/12", "10月12日"],
  ])(
    "compacts two-digit %s chart ticks while preserving full dates",
    (language, region, compact, full) => {
      const instance = on(language, region);
      const date = new Date(2026, 9, 12, 12);
      expect(formatDate(instance, date, "shortDayMonth")).toBe(compact);
      expect(formatDate(instance, date, "dayMonth")).toBe(full);
      expect(
        formatDate(instance, new Date(2026, 9, 26, 12), "shortDayMonth")
      ).toBe(language === "ko" ? "10.26." : "10/26");
    }
  );

  it("removes split native CJK whitespace without changing Intl punctuation or order", () => {
    // Native Intl can join split NBSP literals differently from Node.
    // TypeScript declares format as a method; Intl exposes it as a getter.
    const prototype: { readonly format: unknown } =
      Intl.DateTimeFormat.prototype;

    const format = vi
      .spyOn(prototype, "format", "get")
      .mockReturnValueOnce(() => "\u00A010.\u202F \u00A012.\u00A0");

    try {
      expect(formatDate(on("ko", "KR"), evening, "shortDayMonth")).toBe(
        "10.12."
      );
    } finally {
      format.mockRestore();
    }
  });

  it.each<[AppLanguage, string, string]>([
    ["de", "DE", "12. Okt."],
    ["fr", "FR", "12 oct."],
    ["it", "IT", "12 ott"],
    ["nl", "NL", "12 okt"],
    ["pl", "PL", "12 paź"],
  ])(
    "preserves %s chart month words and separators",
    (language, region, expected) => {
      expect(
        formatDate(
          on(language, region),
          new Date(2026, 9, 12, 12),
          "shortDayMonth"
        )
      ).toBe(expected);
    }
  );

  it("writes a month on its own as a heading, with a capital letter", () => {
    const december = new Date(2026, 11, 12, 12);

    expect(formatDate(on("en", "US"), december, "standaloneMonth")).toBe(
      "December"
    );
    // The nominative a heading takes, never the genitive of a date ("грудня").
    expect(formatDate(on("uk", "UA"), december, "standaloneMonth")).toBe(
      "Грудень"
    );
    expect(formatDate(on("pl", "PL"), december, "standaloneMonth")).toBe(
      "Grudzień"
    );
    expect(formatDate(on("es", "ES"), december, "standaloneMonth")).toBe(
      "Diciembre"
    );
    expect(formatDate(on("ca", "ES"), december, "standaloneMonth")).toBe(
      "Desembre"
    );
  });

  it("capitalises a lower-case standalone month, keeping a CJK one as written", () => {
    const december = new Date(2026, 11, 12, 12);

    expect(formatDate(on("nl", "NL"), december, "standaloneMonth")).toBe(
      "December"
    );
    expect(formatDate(on("ja", "JP"), december, "standaloneMonth")).toBe(
      "12月"
    );
    expect(formatDate(on("ko", "KR"), december, "standaloneMonth")).toBe(
      "12월"
    );
  });

  it.each<[AppLanguage, string]>([
    ["zh-Hans", "CN"],
    ["zh-Hant", "TW"],
  ])("writes a %s standalone month with its number", (language, region) => {
    expect(
      formatDate(
        on(language, region),
        new Date(2026, 11, 12, 12),
        "standaloneMonth"
      )
    ).toBe("12月");
  });

  it("writes an English month and year", () => {
    expect(formatDate(on("en", "US"), evening, "monthYear")).toBe(
      "October 2026"
    );
  });

  it("follows a language change", async () => {
    const instance = on("en", "UA");
    expect(formatDate(instance, evening, "dayMonth")).toBe("21 October");
    await instance.changeLanguage("uk");
    expect(formatDate(instance, evening, "dayMonth")).toBe("21 жовтня");
  });
});

describe("times", () => {
  it("follows the device's 24-hour setting, whatever the language", () => {
    expect(formatTime(on("en", "US", true), evening)).toBe("18:05");
    expect(formatTime(on("en", "US", false), evening)).toBe("6:05 PM");
    expect(formatTime(on("uk", "UA", true), evening)).toBe("18:05");
    expect(formatTime(on("uk", "UA", false), evening)).toMatch(
      SIX_OH_FIVE_12_HOUR
    );
  });

  it("follows the device into another time zone while the app stays open", () => {
    const zone = process.env.TZ;
    const instance = on("en", "GB", true);
    const noonUtc = new Date(Date.UTC(2026, 9, 21, 12, 0));
    const times: string[] = [];

    try {
      process.env.TZ = "UTC";
      times.push(formatTime(instance, noonUtc));
      process.env.TZ = "Asia/Tokyo";
      times.push(formatTime(instance, noonUtc));
    } finally {
      // Node stringifies an env value, so assigning an unset `zone` back would
      // set TZ to the string "undefined": an invalid zone that formats as UTC
      // and skews every later test on a device that isn't in UTC (FIT-475).
      if (zone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = zone;
      }
    }

    expect(times).toStrictEqual(["12:00", "21:00"]);
  });

  it("takes the locale's own clock when the device doesn't say", () => {
    expect(formatTime(on("en", "US"), evening)).toBe("6:05 PM");
    expect(formatTime(on("uk", "UA"), evening)).toBe("18:05");
  });
});

describe("numbers with a region", () => {
  it("writes 62.5 the App language's way", () => {
    expect(formatNumber(on("uk", "UA"), 62.5)).toBe("62,5");
    expect(formatNumber(on("en", "US"), 62.5)).toBe("62.5");
  });

  it("takes the region's separators, in the catalogs' numbers too", () => {
    // English in Germany writes a decimal comma, as the device does.
    const instance = on("en", "DE");
    expect(formatNumber(instance, 62.5)).toBe("62,5");
    expect(instance.t("units.kg", { value: 62.5 })).toBe("62,5 kg");
    expect(on("en", "US").t("units.kg", { value: 62.5 })).toBe("62.5 kg");
  });
});
