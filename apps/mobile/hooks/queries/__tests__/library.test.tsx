/**
 * The Library hooks over the fake Public API's Exercise routes (FIT-755):
 * the per-language MMKV copies, the lookup's batching and its answers matched
 * by their own slug, unknown slugs, and the offline fallbacks.
 */
import type * as ApiClient from "@fitme/api-client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { i18n } from "~/lib/i18n";
import { readCachedExercise, readCachedSummary } from "~/lib/library-cache";
import { storage } from "~/lib/mmkv";
import {
  EXERCISES_UNAVAILABLE,
  FAKE_SUPABASE_URL,
  failExercises,
  fakeExercise,
  serveExercises,
} from "~/test-utils/fake-exercises";
import { fakePublicApi } from "~/test-utils/fake-public-api";
import type * as FakePublicApi from "~/test-utils/fake-public-api";
import { createTestQueryClient } from "~/test-utils/query-client";

import { useExerciseDetailQuery, useExercises } from "../library";

/** An Exercise as the lookup (`?slugs=`) or the read (`/{slug}`) answers it. */
type AnsweredExercise =
  | ApiClient.components["schemas"]["Exercise"]
  | ApiClient.components["schemas"]["ExerciseLookup"]["data"][number];

/**
 * While set, every Exercise the lookup and the read answer goes through it,
 * as another API version could answer it (see `rewriteExerciseAnswers`).
 */
let mockRewrite: ((exercise: AnsweredExercise) => object) | null = null;

// The fake Public API, its Exercise answers rewritten while `mockRewrite` is set.
jest.mock("~/lib/public-api", () => {
  const { createPublicApi } =
    jest.requireActual<typeof ApiClient>("@fitme/api-client");

  const { FAKE_SESSION_TOKEN, fakePublicApi: api } = jest.requireActual<
    typeof FakePublicApi
  >("~/test-utils/fake-public-api");

  const fetch: ApiClient.PublicApiFetch = async (url, init) => {
    const response = await api.fetch(url, init);
    const rewrite = mockRewrite;
    const { pathname, searchParams } = new URL(url);

    const isExercises =
      searchParams.has("slugs") || pathname.startsWith("/v1/exercises/");

    if (!(rewrite && isExercises && response.ok)) {
      return response;
    }

    // SAFETY: a lookup answers `{ data: Exercise[], missing }`, a read `{ data: Exercise }`.
    const body = (await response.json()) as {
      data: AnsweredExercise | AnsweredExercise[];
    };

    const data = Array.isArray(body.data)
      ? body.data.map(rewrite)
      : rewrite(body.data);

    return Response.json(
      { ...body, data },
      { headers: response.headers, status: response.status }
    );
  };

  return {
    globalApi: createPublicApi({
      baseUrl: () => api.baseUrl,
      fetch,
      token: () => Promise.resolve(null),
    }),
    publicApi: createPublicApi({
      baseUrl: () => api.baseUrl,
      fetch,
      token: () => Promise.resolve(FAKE_SESSION_TOKEN),
    }),
  };
});

/** Rewrites each Exercise the lookup and the read answer, for the rest of the test. */
const rewriteExerciseAnswers = (
  rewrite: (exercise: AnsweredExercise) => object
) => {
  mockRewrite = rewrite;
};

/** A fresh query cache, as after a restart of the app. */
const newWrapper = () => {
  const client = createTestQueryClient();

  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
};

/** The queries of the lookups sent (`GET /v1/exercises?slugs=`). */
const lookups = () =>
  fakePublicApi.requests
    .filter(
      (request) =>
        request.route === "GET /v1/exercises" &&
        request.query.slugs !== undefined
    )
    .map((request) => request.query);

/** The Exercise reads sent (`GET /v1/exercises/{slug}`), by path. */
const detailReads = () =>
  fakePublicApi.requests
    .filter((request) => request.route === "GET /v1/exercises/{slug}")
    .map((request) => request.path);

/** Every Exercise request sent, lookups and reads alike. */
const exerciseRequests = () =>
  fakePublicApi.requests.filter((request) =>
    request.route.startsWith("GET /v1/exercises")
  );

beforeEach(() => {
  storage.clearAll();
  mockRewrite = null;
});

// The App language is the i18n instance's, shared by every test of the file.
afterEach(async () => {
  await i18n.changeLanguage("en");
});

const BENCH_PRESS = fakeExercise("bench-press", {
  name: "Bench Press",
  translations: {
    uk: { name: "Жим лежачи", short_description: "Про жим лежачи." },
  },
});

/** Resolves Bench Press's row and detail in `language`, each on a fresh cache. */
const resolveBenchPressIn = async (language: string) => {
  await i18n.changeLanguage(language);

  const rows = await renderHook(() => useExercises(["bench-press"]), {
    wrapper: newWrapper(),
  });

  await waitFor(() =>
    expect(rows.result.current["bench-press"].isResolved).toBe(true)
  );

  const detail = await renderHook(() => useExerciseDetailQuery("bench-press"), {
    wrapper: newWrapper(),
  });

  await waitFor(() => expect(detail.result.current.data).toBeTruthy());
  await rows.unmount();
  await detail.unmount();
};

/** Bench Press's row and detail in `language` on a fresh cache, not waited for. */
const showBenchPressIn = async (language: string) => {
  await i18n.changeLanguage(language);

  const rows = await renderHook(() => useExercises(["bench-press"]), {
    wrapper: newWrapper(),
  });

  const detail = await renderHook(() => useExerciseDetailQuery("bench-press"), {
    wrapper: newWrapper(),
  });

  return {
    detail: detail.result.current.data,
    row: rows.result.current["bench-press"],
  };
};

describe("the MMKV cache", () => {
  it("caches resolved Exercises per App language under exercises.<language>.*", async () => {
    serveExercises([BENCH_PRESS]);

    await resolveBenchPressIn("en");
    await resolveBenchPressIn("uk");

    const cached = (key: string) => JSON.parse(storage.getString(key) ?? "");
    expect(cached("exercises.en.summary.bench-press")).toMatchObject({
      value: { name: "Bench Press", slug: "bench-press" },
    });
    expect(cached("exercises.en.detail.bench-press")).toMatchObject({
      value: { name: "Bench Press", short_description: "About Bench Press" },
    });
    expect(cached("exercises.uk.summary.bench-press")).toMatchObject({
      value: { name: "Жим лежачи", slug: "bench-press" },
    });
    expect(cached("exercises.uk.detail.bench-press")).toMatchObject({
      value: { name: "Жим лежачи", short_description: "Про жим лежачи." },
    });
  });

  it("shows an Exercise cached in each App language offline in that language", async () => {
    serveExercises([BENCH_PRESS]);

    await resolveBenchPressIn("en");
    await resolveBenchPressIn("uk");

    failExercises(EXERCISES_UNAVAILABLE);
    const sent = exerciseRequests().length;
    const uk = await showBenchPressIn("uk");
    expect(uk.row).toMatchObject({ isResolved: true, name: "Жим лежачи" });
    expect(uk.detail).toMatchObject({
      name: "Жим лежачи",
      short_description: "Про жим лежачи.",
    });
    const en = await showBenchPressIn("en");
    expect(en.row).toMatchObject({ isResolved: true, name: "Bench Press" });
    expect(en.detail).toMatchObject({
      name: "Bench Press",
      short_description: "About Bench Press",
    });
    expect(exerciseRequests()).toHaveLength(sent);
  });

  it("counts a malformed copy as no copy, and asks the Public API", async () => {
    serveExercises([BENCH_PRESS]);
    // A copy without the new Library's fields.
    storage.set(
      "exercises.en.summary.bench-press",
      JSON.stringify({
        savedAt: Date.now(),
        value: { name: "Stale", slug: "bench-press" },
      })
    );

    expect(readCachedSummary("en", "bench-press")).toBeUndefined();

    const { result } = await renderHook(() => useExercises(["bench-press"]), {
      wrapper: newWrapper(),
    });

    expect(result.current["bench-press"].isResolved).toBe(false);
    await waitFor(() =>
      expect(result.current["bench-press"].name).toBe("Bench Press")
    );
    expect(lookups()).toEqual([{ slugs: "bench-press" }]);
  });
});

describe("an older build's copies", () => {
  it("counts a replacement kept under an old slug as no copy, offline too", async () => {
    // An older build kept a replaced slug's replacement under the old slug.
    const replacement = {
      savedAt: Date.now(),
      value: {
        benefits: [],
        common_mistakes: [],
        difficulty: "beginner",
        equipment: ["bodyweight"],
        long_description: "About it",
        movement_patterns: ["push"],
        muscle_groups: ["chest"],
        name: "Barbell Bench Press",
        secondary_muscle_groups: [],
        short_description: "About it",
        slug: "barbell-bench-press",
        steps: ["Press"],
        thumbnail_url: "https://example.test/thumbnail.webp",
        video_url: "https://example.test/video.mp4",
      },
    };

    storage.set(
      "exercises.en.summary.bench-press",
      JSON.stringify(replacement)
    );
    storage.set("exercises.en.detail.bench-press", JSON.stringify(replacement));
    failExercises("network");

    const rows = await renderHook(() => useExercises(["bench-press"]), {
      wrapper: newWrapper(),
    });

    const detail = await renderHook(
      () => useExerciseDetailQuery("bench-press"),
      { wrapper: newWrapper() }
    );

    expect(rows.result.current["bench-press"]).toEqual({
      isResolved: false,
      muscle_groups: [],
      name: "Bench press",
      slug: "bench-press",
      thumbnail_url: null,
      video_url: null,
    });
    expect(detail.result.current.data).toBeUndefined();
  });
});

describe("the App language", () => {
  it("asks the Public API in it, and refetches when it changes", async () => {
    serveExercises([BENCH_PRESS, fakeExercise("squat", { name: "Squat" })]);

    const { result } = await renderHook(
      () => useExercises(["bench-press", "squat"]),
      { wrapper: newWrapper() }
    );

    await waitFor(() =>
      expect(result.current["bench-press"].name).toBe("Bench Press")
    );

    await act(() => i18n.changeLanguage("uk"));

    await waitFor(() =>
      expect(result.current["bench-press"].name).toBe("Жим лежачи")
    );
    // Untranslated, so wholly English.
    expect(result.current.squat.name).toBe("Squat");
    // English is the API's default, so it isn't sent.
    expect(lookups()).toEqual([
      { slugs: "bench-press,squat" },
      { language: "uk", slugs: "bench-press,squat" },
    ]);
  });
});

describe("useExercises", () => {
  it("resolves a large slug set in lookups of 40", async () => {
    const slugs = Array.from(
      { length: 100 },
      (_, index) => `exercise-${index}`
    );

    serveExercises(slugs.map((slug) => fakeExercise(slug)));

    const { result } = await renderHook(() => useExercises(slugs), {
      wrapper: newWrapper(),
    });

    await waitFor(() =>
      expect(slugs.every((slug) => result.current[slug].isResolved)).toBe(true)
    );

    const asked = lookups().map(({ slugs: sent }) => sent?.split(",") ?? []);
    expect(asked.map((batch) => batch.length)).toEqual([40, 40, 20]);
    expect(asked.flat().toSorted()).toEqual([...slugs].toSorted());
    expect(result.current["exercise-7"].name).toBe("Exercise 7");
  });

  it("shares one lookup between the slugs asked for in the same tick", async () => {
    // Held timers keep the batch open while both rows ask.
    jest.useFakeTimers();

    try {
      serveExercises([BENCH_PRESS, fakeExercise("squat")]);
      const wrapper = newWrapper();

      const bench = await renderHook(() => useExercises(["bench-press"]), {
        wrapper,
      });

      const squat = await renderHook(() => useExercises(["squat"]), {
        wrapper,
      });

      await act(() => jest.advanceTimersByTimeAsync(10));

      expect(squat.result.current.squat.isResolved).toBe(true);
      expect(bench.result.current["bench-press"].isResolved).toBe(true);
      expect(lookups()).toEqual([{ slugs: "bench-press,squat" }]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("resolves each row by its answer's own slug, with no requested_slug", async () => {
    serveExercises([BENCH_PRESS, fakeExercise("squat", { name: "Squat" })]);
    // An API without the field: each answer carries its `slug` alone.
    rewriteExerciseAnswers((exercise) => {
      if (!("requested_slug" in exercise)) {
        return exercise;
      }

      const { requested_slug: _dropped, ...entry } = exercise;

      return entry;
    });

    const { result } = await renderHook(
      () => useExercises(["squat", "bench-press"]),
      { wrapper: newWrapper() }
    );

    await waitFor(() =>
      expect(result.current["bench-press"].isResolved).toBe(true)
    );
    expect(result.current["bench-press"]).toMatchObject({
      name: "Bench Press",
      slug: "bench-press",
    });
    expect(result.current.squat).toMatchObject({
      isResolved: true,
      name: "Squat",
      slug: "squat",
    });
    expect(readCachedSummary("en", "squat")?.value.name).toBe("Squat");
  });

  it("never takes an answer for another slug as the one asked for", async () => {
    serveExercises([BENCH_PRESS]);
    // An answer naming the slug asked for, but for another Exercise.
    rewriteExerciseAnswers((entry) => ({
      ...entry,
      slug: "barbell-bench-press",
    }));

    const { result } = await renderHook(() => useExercises(["bench-press"]), {
      wrapper: newWrapper(),
    });

    await waitFor(() => expect(lookups()).toHaveLength(1));
    await waitFor(() =>
      expect(readCachedSummary("en", "bench-press")).toBeUndefined()
    );
    expect(result.current["bench-press"]).toEqual({
      isResolved: false,
      muscle_groups: [],
      name: "Bench press",
      slug: "bench-press",
      thumbnail_url: null,
      video_url: null,
    });
  });

  it("serves resolved Exercises from MMKV after a restart with the network failing", async () => {
    serveExercises([
      fakeExercise("barbell-back-squat", {
        muscle_groups: ["quadriceps", "glutes"],
        name: "Back Squat",
      }),
    ]);

    const first = await renderHook(() => useExercises(["barbell-back-squat"]), {
      wrapper: newWrapper(),
    });

    await waitFor(() =>
      expect(first.result.current["barbell-back-squat"].isResolved).toBe(true)
    );
    await first.unmount();

    failExercises(EXERCISES_UNAVAILABLE);
    const sent = exerciseRequests().length;

    const { result } = await renderHook(
      () => useExercises(["barbell-back-squat"]),
      { wrapper: newWrapper() }
    );

    expect(result.current["barbell-back-squat"]).toEqual({
      isResolved: true,
      muscle_groups: ["quadriceps", "glutes"],
      name: "Back Squat",
      slug: "barbell-back-squat",
      thumbnail_url: expect.stringContaining(FAKE_SUPABASE_URL),
      video_url: expect.stringContaining(FAKE_SUPABASE_URL),
    });
    // Saved just now, so still fresh: nothing to refetch.
    expect(exerciseRequests()).toHaveLength(sent);
  });

  it("names an unknown slug after itself, with nothing to link to", async () => {
    serveExercises([BENCH_PRESS]);

    const { result } = await renderHook(
      () => useExercises(["bench-press", "barbell-back-squat"]),
      { wrapper: newWrapper() }
    );

    expect(result.current["barbell-back-squat"].name).toBe(
      "Barbell back squat"
    );
    await waitFor(() =>
      expect(result.current["bench-press"].isResolved).toBe(true)
    );
    expect(result.current["barbell-back-squat"]).toEqual({
      isResolved: false,
      muscle_groups: [],
      name: "Barbell back squat",
      slug: "barbell-back-squat",
      thumbnail_url: null,
      video_url: null,
    });
  });

  it("answers a slug the API can't take as missing, without failing the others", async () => {
    serveExercises([BENCH_PRESS]);
    const tooLong = "x".repeat(101);

    const { result } = await renderHook(
      () => useExercises(["bench-press", tooLong]),
      { wrapper: newWrapper() }
    );

    await waitFor(() =>
      expect(result.current["bench-press"].isResolved).toBe(true)
    );
    expect(result.current[tooLong].isResolved).toBe(false);
    expect(lookups()).toEqual([{ slugs: "bench-press" }]);
  });

  it("falls back to the slug's name while the Library fails", async () => {
    serveExercises([BENCH_PRESS]);
    failExercises(EXERCISES_UNAVAILABLE);

    const { result } = await renderHook(() => useExercises(["bench-press"]), {
      wrapper: newWrapper(),
    });

    await waitFor(() => expect(lookups().length).toBeGreaterThan(0));
    expect(result.current["bench-press"]).toMatchObject({
      isResolved: false,
      name: "Bench press",
    });
  });
});

describe("useExerciseDetailQuery", () => {
  it("shows an Exercise seen before from MMKV while offline", async () => {
    serveExercises([BENCH_PRESS]);

    const first = await renderHook(
      () => useExerciseDetailQuery("bench-press"),
      {
        wrapper: newWrapper(),
      }
    );

    await waitFor(() => expect(first.result.current.data).toBeTruthy());
    await first.unmount();

    failExercises(EXERCISES_UNAVAILABLE);

    const { result } = await renderHook(
      () => useExerciseDetailQuery("bench-press"),
      { wrapper: newWrapper() }
    );

    expect(result.current.data).toMatchObject({
      name: "Bench Press",
      short_description: "About Bench Press",
      steps: ["Do Bench Press"],
    });
  });

  it("answers null for a slug the API can't take, asking nothing", async () => {
    serveExercises([BENCH_PRESS]);

    const { result } = await renderHook(
      () => useExerciseDetailQuery("x".repeat(101)),
      { wrapper: newWrapper() }
    );

    await waitFor(() => expect(result.current.data).toBeNull());
    expect(detailReads()).toEqual([]);
  });

  it("answers null for an answer under another slug, keeping no copy", async () => {
    serveExercises([BENCH_PRESS]);
    rewriteExerciseAnswers((entry) => ({
      ...entry,
      slug: "barbell-bench-press",
    }));

    const { result } = await renderHook(
      () => useExerciseDetailQuery("bench-press"),
      { wrapper: newWrapper() }
    );

    await waitFor(() => expect(result.current.data).toBeNull());
    expect(detailReads()).toEqual(["/v1/exercises/bench-press"]);
    expect(readCachedExercise("en", "bench-press")).toBeUndefined();
    expect(readCachedExercise("en", "barbell-bench-press")).toBeUndefined();
  });

  it("answers null for a slug the Library doesn't have", async () => {
    serveExercises([]);

    const { result } = await renderHook(
      () => useExerciseDetailQuery("bench-press"),
      { wrapper: newWrapper() }
    );

    await waitFor(() => expect(result.current.data).toBeNull());
  });
});
