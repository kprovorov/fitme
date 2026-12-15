/// <reference types="node" />

// Join the language artifacts in the guard's plan order. Only plan paths
// are ever copied. Stage still checks every hash, frame and cross-language
// duplicate before publishing the combined run or opening a pull request.
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

import { parseProvenance, prepareOut, runManifest } from "./marketing-run.mjs";

/**
 * @typedef {import("./marketing-screenshots.mjs").Plan} Plan
 * @typedef {import("./marketing-run.mjs").CaptureResult} CaptureResult
 * @typedef {ReturnType<typeof runManifest>} Manifest
 */

/**
 * @param {string} dir One language's downloaded artifact.
 * @param {Plan} plan Its exact selection.
 * @param {string} commit The dispatch commit.
 * @returns {Manifest} The successful run for that language.
 */
const readLanguage = (dir, plan, commit) => {
  const manifest = /** @type {Manifest} */ (
    JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf-8"))
  );

  const { provenance } = parseProvenance(manifest.provenance, "provenance");

  if (
    !provenance ||
    provenance.sourceCommit !== commit ||
    !manifest.ok ||
    manifest.captures.length !== plan.captures.length ||
    manifest.captures.some((entry, index) => {
      const expected = plan.captures[index];

      return (
        entry.outcome !== "captured" ||
        entry.appLanguage !== expected?.appLanguage ||
        entry.scene !== expected?.scene ||
        entry.bare?.path !== expected?.bare ||
        entry.framed?.path !== expected?.framed
      );
    }) ||
    !isDeepStrictEqual(
      manifest,
      runManifest(plan, manifest.captures, provenance, manifest.runner.node)
    )
  ) {
    throw new Error("unexpected capture results");
  }

  return manifest;
};

/**
 * @param {{from?: string, out?: string, plan: Plan}} options The downloaded artifacts and dispatch.
 * @returns {number} Exit code.
 */
export const combineRuns = ({ from = "", out = "", plan }) => {
  const commit = process.env.GITHUB_SHA;

  if (!commit) {
    console.error("combine requires the dispatch commit in GITHUB_SHA");

    return 1;
  }

  const problem = prepareOut(out);

  if (problem !== null) {
    console.error(problem);

    return 1;
  }

  /** @type {Manifest | undefined} */
  let first;
  /** @type {CaptureResult[]} */
  const captures = [];

  // download-artifact extracts a single match directly into the target.
  const flat =
    plan.languages.length === 1 &&
    fs.existsSync(path.join(from, "manifest.json"));

  for (const language of plan.languages) {
    const { appLanguage } = language;

    const dir = flat
      ? from
      : path.join(from, `marketing-language-${appLanguage}`);

    const selected = plan.captures.filter(
      (pair) => pair.appLanguage === appLanguage
    );

    const partial = {
      captures: selected,
      complete: plan.complete && plan.languages.length === 1,
      languages: [language],
      scenes: plan.scenes,
    };

    try {
      const result = readLanguage(dir, partial, commit);
      first ??= result;

      if (
        !isDeepStrictEqual(result.provenance, first.provenance) ||
        !isDeepStrictEqual(result.runner, first.runner)
      ) {
        console.error(
          `${appLanguage}: capture inputs or tools differ across languages`
        );

        return 1;
      }

      for (const { bare, framed } of selected) {
        for (const file of [bare, framed]) {
          const target = path.join(out, file);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.copyFileSync(
            path.join(dir, file),
            target,
            fs.constants.COPYFILE_EXCL
          );
        }
      }

      captures.push(...result.captures);
    } catch {
      console.error(
        `${appLanguage}: missing or invalid language artifact for this dispatch`
      );

      return 1;
    }
  }

  if (!first) {
    return 1;
  }

  const combined = runManifest(
    plan,
    captures,
    first.provenance,
    first.runner.node
  );

  fs.writeFileSync(
    path.join(out, "manifest.json"),
    `${JSON.stringify(combined, null, 2)}\n`
  );
  console.log(
    `Collected ${combined.counts.captured} pairs across ${plan.languages.length} languages`
  );

  return 0;
};
