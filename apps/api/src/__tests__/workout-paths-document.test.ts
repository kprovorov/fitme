import { describe, expect, it } from "vitest";

import { testApp } from "../test/harness.js";

/** The committed document's paths, from the same route definitions. */
const { paths } = testApp().app.getOpenAPIDocument({
  info: { title: "Fitme API", version: "1.0.0" },
  openapi: "3.0.3",
});

const OLD = "/v1/workout-sessions";
const NEW = "/v1/workouts";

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

describe("the Workout paths in the OpenAPI document", () => {
  it("gives every operation under /v1/workout-sessions a twin under /v1/workouts", () => {
    const names = (base: string) =>
      operationsUnder(base).map(({ name }) => name.replace(base, ""));

    expect(names(OLD)).toHaveLength(9);
    expect(names(NEW)).toStrictEqual(names(OLD));
  });

  it("says on each old operation which path replaces it", () => {
    const silent = operationsUnder(OLD).filter(
      ({ name, operation }) =>
        !operation.description?.includes(
          `Replaced by \`${name.replace(OLD, NEW)}\``
        )
    );

    expect(silent.map(({ name }) => name)).toStrictEqual([]);
  });

  it("documents the new paths with no old name in them", () => {
    const documented = JSON.stringify(operationsUnder(NEW));

    expect(documented).not.toMatch(/Workout ?Session|session_/u);
    expect(documented).not.toContain("Replaced by");
  });
});
