import { execFileSync } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import path from "node:path";

import { appLanguages } from "@fitme/core";
import type { AppLanguage } from "@fitme/core";
import { afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import { z } from "zod";

import { startFixtureServer } from "~/capture/server/fixture-server";
import type { FixtureServer } from "~/capture/server/fixture-server";
import type { LibrarySnapshot } from "~/capture/server/scene";
import { captureScenes } from "~/capture/server/scenes";
import {
  PLAN_ROUTINES,
  ROUTINE_EXERCISES,
} from "~/capture/server/scenes/plan-detail";
import { fakeExercise } from "~/test-utils/fake-exercises";
import { FAKE_SESSION_TOKEN } from "~/test-utils/fake-identity";

const AS_USER = { Authorization: `Bearer ${FAKE_SESSION_TOKEN}` };

const THUMBNAIL = "/storage/v1/render/image/public/library";

/** The checkout's content loader (`scripts/marketing-content.mjs`). */
const CONTENT_SCRIPT = path.join(
  // oxlint-disable-next-line unicorn/prefer-module -- Jest runs this as CommonJS
  __dirname,
  "../../../../../scripts/marketing-content.mjs"
);

/** A made-up email: the real one is a secret of the trusted runner. */
const EMAIL = "athlete@example.com";

/** The Folder each App language is captured in (the run plan's). */
const FOLDERS: Record<AppLanguage, string> = {
  ca: "ca-ES",
  de: "de-DE",
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  it: "it-IT",
  ja: "ja-JP",
  ko: "ko-KR",
  nl: "nl-NL",
  pl: "pl-PL",
  "pt-BR": "pt-BR",
  "pt-PT": "pt-PT",
  uk: "uk-UA",
  "zh-Hans": "zh-Hans-CN",
  "zh-Hant": "zh-Hant-TW",
};

const setSchema = z.object({
  reps_recommended: z.number(),
  rest_recommended: z.number(),
  weight_recommended: z.number(),
});

const planSchema = z.object({
  experience_level: z.string(),
  frequency: z.number(),
  goal: z.string(),
  id: z.string(),
  is_active: z.boolean(),
  name: z.string(),
  place: z.string(),
  routines: z.array(
    z.object({
      exercises: z.array(
        z.object({
          exercise_slug: z.string(),
          id: z.string(),
          order: z.number(),
          sets: z.array(setSchema.extend({ id: z.string() })),
        })
      ),
      id: z.string(),
      name: z.string(),
      order: z.number(),
    })
  ),
  weight_unit: z.string(),
  workout_duration: z.number(),
});

type Plan = z.infer<typeof planSchema>;

/** The content's Plan as it is, every field kept, for a test to alter. */
const rawPlanSchema = z.looseObject({
  routines: z.array(
    z.looseObject({
      exercises: z.array(z.looseObject({ exercise_slug: z.string() })),
      id: z.string(),
    })
  ),
});

/** Arnold's Plan Proposal of a new Plan: `propose_plan`'s input. */
const proposalSchema = z.object({
  details: z.object({
    experience_level: z.string(),
    frequency: z.number(),
    goal: z.string(),
    name: z.string(),
    place: z.string(),
    workout_duration: z.number(),
  }),
  routines: z.array(
    z.object({
      exercises: z.array(
        z.object({ exercise_slug: z.string(), sets: z.array(setSchema) })
      ),
      name: z.string(),
    })
  ),
});

const loadedSchema = z.record(
  z.string(),
  z.object({
    planDetail: z.record(z.string(), z.unknown()),
    proposal: proposalSchema,
  })
);

/**
 * Every App language's `plan-detail` content and Arnold's Plan Proposal in
 * the same language, through the real loader in one Node process: it's an
 * ES module, which Jest doesn't load.
 */
const loadContent = () => {
  const script = `
    import { loadSceneContent } from ${JSON.stringify(CONTENT_SCRIPT)};
    const folders = ${JSON.stringify(FOLDERS)};
    const loaded = {};
    for (const [appLanguage, folder] of Object.entries(folders)) {
      const load = (scene) =>
        loadSceneContent({ appLanguage, folder, scene }, { email: ${JSON.stringify(EMAIL)} });
      const [call] = load("arnold-plan-proposal").conversation.toolCalls;
      loaded[appLanguage] = { planDetail: load("plan-detail"), proposal: call.input };
    }
    process.stdout.write(JSON.stringify(loaded));
  `;

  return loadedSchema.parse(
    JSON.parse(
      execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        encoding: "utf-8",
      })
    )
  );
};

let content: z.infer<typeof loadedSchema>;

/** A thumbnail's path for an Exercise of the made-up snapshot. */
const thumbnailOf = (slug: string, index: number) =>
  `${THUMBNAIL}/${slug}/${index.toString(16).padStart(64, "0")}.jpg`;

/**
 * A snapshot holding the Plan's Exercises, made up but under their real
 * slugs, with a name in every App language and a thumbnail each; `without`
 * leaves one out of the bundle.
 */
const snapshotFor = (slugs: readonly string[], without?: string) => {
  const kept = slugs.filter((slug) => slug !== without);

  return {
    bundle: {
      exercises: kept.map((slug) =>
        fakeExercise(slug, {
          name: `Example ${slug}`,
          thumbnail: {
            extension: "jpg",
            oid: slugs.indexOf(slug).toString(16).padStart(64, "0"),
          },
          translations: Object.fromEntries(
            appLanguages
              .filter((language) => language !== "en")
              .map((language) => [language, { name: `${language} ${slug}` }])
          ),
        })
      ),
      version: 2,
    },
    lookup: () => null,
    manifest: {},
  } satisfies LibrarySnapshot;
};

const slugsOf = (plan: Plan) =>
  plan.routines.flatMap((routine) =>
    routine.exercises.map(({ exercise_slug }) => exercise_slug)
  );

const contentPlan = (appLanguage: AppLanguage) =>
  planSchema.parse(content[appLanguage]?.planDetail.plan);

let server: FixtureServer | null = null;

const start = async (
  appLanguage: AppLanguage,
  options: { planDetail?: unknown; without?: string } = {}
) => {
  const plan = contentPlan(appLanguage);

  server = await startFixtureServer({
    inputs: {
      content: () => options.planDetail ?? content[appLanguage]?.planDetail,
      library: snapshotFor(slugsOf(plan), options.without),
    },
    port: 0,
    scenes: captureScenes,
  });

  return { plan, server };
};

const get = async (origin: string, pathname: string) => {
  const sent = http.request(`${origin}${pathname}`, { headers: AS_USER });
  sent.end();
  const [response] = await once(sent, "response");
  // SAFETY: `once` answers the event's arguments; "response" has one.
  const incoming = response as http.IncomingMessage;
  const chunks: Buffer[] = [];

  for await (const chunk of incoming) {
    chunks.push(Buffer.from(chunk));
  }

  return z
    .object({ data: z.unknown() })
    .parse(JSON.parse(Buffer.concat(chunks).toString("utf-8")));
};

beforeAll(() => {
  content = loadContent();
});

afterEach(async () => {
  await server?.close();
  server = null;
});

describe("the Plan detail Scene", () => {
  it("expects the Plan's details and its four Routines in the App language, each with its five thumbnails", async () => {
    const { plan, server: started } = await start("uk");

    const { expect: expectation, startup } = started.pickScene("plan-detail", {
      appLanguage: "uk",
      folder: "uk-UA",
    });

    expect(startup).toMatchObject({
      now: "2026-12-14T09:41:00.000Z",
      pro: "renewing",
      route: `/plans/${plan.id}`,
      user: { email: EMAIL, firstName: "Kirill", lastName: "Provorov" },
    });
    expect(expectation?.visible.map(({ label }) => label)).toEqual([
      "Активний",
      "Спліт верх / низ",
      "Набір м’язової маси",
      "Середній рівень",
      "4 рази на тиждень",
      "60 хв",
      "Спортзал",
      "Комплекси",
    ]);
    expect(expectation?.list?.required).toBe(PLAN_ROUTINES);
    expect(expectation?.list?.items.map(({ label }) => label)).toEqual([
      "Верх A — груди та спина, 5 вправ",
      "Низ A — акцент на квадрицепси, 5 вправ",
      "Верх B — плечі та руки, 5 вправ",
      "Низ B — сідниці та задня поверхня стегна, 5 вправ",
    ]);

    const slugs = slugsOf(plan);

    expect(expectation?.list?.items.map(({ media }) => media)).toEqual(
      plan.routines.map((routine) =>
        routine.exercises.map(({ exercise_slug }) =>
          thumbnailOf(exercise_slug, slugs.indexOf(exercise_slug))
        )
      )
    );
    expect(expectation?.absent).toEqual([
      { id: "open-session-bar", media: [], testId: "open-session-bar" },
    ]);
  });

  it.each(appLanguages)(
    "serves the content's Plan as the active one, with no Workout Session open, in %s",
    async (appLanguage) => {
      const { plan, server: started } = await start(appLanguage);
      started.pickScene("plan-detail", {
        appLanguage,
        folder: FOLDERS[appLanguage],
      });

      const [byId, active, open] = await Promise.all([
        get(started.origin, `/v1/plans/${plan.id}`),
        get(started.origin, "/v1/plans/active"),
        get(started.origin, "/v1/workout-sessions?status=in_progress&limit=1"),
      ]);

      expect(planSchema.parse(byId.data)).toEqual(plan);
      expect(planSchema.parse(active.data)).toEqual(plan);
      expect(open.data).toEqual([]);
      expect(plan.routines).toHaveLength(PLAN_ROUTINES);

      for (const routine of plan.routines) {
        expect(
          new Set(routine.exercises.map(({ exercise_slug }) => exercise_slug))
            .size
        ).toBe(ROUTINE_EXERCISES);
      }
    }
  );

  it("shows the very Plan Arnold proposes, in every App language", () => {
    for (const appLanguage of appLanguages) {
      const plan = contentPlan(appLanguage);
      const proposal = content[appLanguage]?.proposal;

      expect(proposal?.details).toEqual({
        experience_level: plan.experience_level,
        frequency: plan.frequency,
        goal: plan.goal,
        name: plan.name,
        place: plan.place,
        workout_duration: plan.workout_duration,
      });
      expect(
        proposal?.routines.map(({ exercises, name }) => ({
          exercises: exercises.map(({ exercise_slug, sets }) => ({
            exercise_slug,
            sets,
          })),
          name,
        }))
      ).toEqual(
        plan.routines.map(({ exercises, name }) => ({
          exercises: exercises.map(({ exercise_slug, sets }) => ({
            exercise_slug,
            sets: sets.map(({ id: _id, ...targets }) => targets),
          })),
          name,
        }))
      );
    }
  });

  it("refuses an Exercise the Library snapshot hasn't got, by its slug", async () => {
    const { server: started } = await start("en", {
      without: "cable-bar-curl",
    });

    expect(() =>
      started.pickScene("plan-detail", { appLanguage: "en", folder: "en-US" })
    ).toThrow("the Library snapshot has no en name for cable-bar-curl");
  });

  it("refuses a Routine without five different Exercises", async () => {
    const planDetail = content.en?.planDetail;
    const plan = rawPlanSchema.parse(planDetail?.plan);
    const [first, ...rest] = plan.routines;
    const [one, two, ...others] = first?.exercises ?? [];

    if (!(first && one && two)) {
      throw new Error("the content has no Routine of two Exercises");
    }

    const { server: started } = await start("en", {
      planDetail: {
        ...planDetail,
        plan: {
          ...plan,
          routines: [
            {
              ...first,
              exercises: [
                one,
                { ...two, exercise_slug: one.exercise_slug },
                ...others,
              ],
            },
            ...rest,
          ],
        },
      },
    });

    expect(() =>
      started.pickScene("plan-detail", { appLanguage: "en", folder: "en-US" })
    ).toThrow(`the Routine ${first.id} hasn't 5 different Exercises`);
  });
});
