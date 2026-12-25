import { describe, expect, it } from "vitest";

import { testApp } from "../test/harness.js";

/** The committed document's paths, from the same route definitions. */
const document = testApp().app.getOpenAPIDocument({
  info: { title: "Fitme API", version: "1.0.0" },
  openapi: "3.0.3",
});

const { paths } = document;

/** Each old path's base with the one that replaces it. */
const twins = [
  { count: 9, new: "/v1/workouts", old: "/v1/workout-sessions" },
  {
    count: 4,
    new: "/v1/workout-exercises",
    old: "/v1/workout-session-exercises",
  },
  { count: 3, new: "/v1/workout-sets", old: "/v1/workout-session-sets" },
];

const METHODS = ["delete", "get", "patch", "post", "put"] as const;

/** Every operation under `base`, as `METHOD /path`. */
const operationsUnder = (base: string) =>
  Object.entries(paths)
    .filter(([path]) => path === base || path.startsWith(`${base}/`))
    .flatMap(([path, item]) =>
      METHODS.flatMap((method) => {
        const operation = item[method];

        return operation
          ? [{ name: `${method.toUpperCase()} ${path}`, operation }]
          : [];
      })
    );

/** What `value` refers to, with everything those components refer to. */
const componentsIn = (value: unknown, seen = new Map<string, unknown>()) => {
  const references = JSON.stringify(value).matchAll(
    /"#\/components\/schemas\/(?<name>[^"]+)"/gu
  );

  for (const { groups } of references) {
    const name = groups?.name ?? "";

    if (!seen.has(name)) {
      seen.set(name, document.components?.schemas?.[name]);
      componentsIn(seen.get(name), seen);
    }
  }

  return seen;
};

describe("the Workout paths in the OpenAPI document", () => {
  it("has a twin for every one of the 11 old paths", () => {
    const old = Object.keys(paths).filter((path) =>
      path.startsWith("/v1/workout-session")
    );

    expect(old).toHaveLength(11);
    expect(
      old
        .map((path) =>
          path
            .replace("/workout-sessions", "/workouts")
            .replace("/workout-session-", "/workout-")
        )
        .filter((path) => !(path in paths))
    ).toStrictEqual([]);
  });

  it.each(twins)(
    "gives every operation under $old a twin under $new",
    ({ count, new: replacement, old }) => {
      const names = (base: string) =>
        operationsUnder(base).map(({ name }) => name.replace(base, ""));

      expect(names(old)).toHaveLength(count);
      expect(names(replacement)).toStrictEqual(names(old));
    }
  );

  it.each(twins)(
    "says on each operation under $old which path replaces it",
    ({ new: replacement, old }) => {
      const silent = operationsUnder(old).filter(
        ({ name, operation }) =>
          !operation.description?.includes(
            `Replaced by \`${name.replace(old, replacement)}\``
          )
      );

      expect(silent.map(({ name }) => name)).toStrictEqual([]);
    }
  );

  it("says which field carries an Exercise history entry's Workout instead", () => {
    expect(paths["/v1/workout-session-exercises"]?.get?.description).toContain(
      "under `workout` instead of `session`"
    );
  });

  it.each(twins)(
    "documents $new with no old name, its components included",
    ({ new: replacement }) => {
      const operations = operationsUnder(replacement);
      const components = Object.fromEntries(componentsIn(operations));

      // The 401 speaks of Clerk's session token, which isn't a Workout.
      const documented = JSON.stringify({ components, operations }).replaceAll(
        "Clerk session token",
        ""
      );

      expect(documented).not.toMatch(/Workout ?Session|session/u);
      expect(documented).not.toContain("Replaced by");
    }
  );
});
