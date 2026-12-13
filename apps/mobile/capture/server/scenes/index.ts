/**
 * Every Scene the fixture server can start, by id, found by its file: each
 * module in this directory but this one exports its Scene as `scene`, so a
 * new Scene is a module of its own here and nothing else lists it.
 */
import { readdirSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import type { CaptureScene } from "../scene";

/** A Scene: an id and a `prepare`, whose signature is its module's own. */
const sceneShapeSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  prepare: z.function(),
});

/** A Scene module's export, checked as it's loaded. */
const sceneModuleSchema = z.object({
  scene: z.custom<CaptureScene>(
    (value) => sceneShapeSchema.safeParse(value).success
  ),
});

/** A Scene module's file: a `.ts` file beside this one, not a test. */
const SCENE_FILE = /^(?<name>[a-z0-9-]+)\.ts$/u;

/**
 * Loads every Scene module of `directory` (this one by default), refusing a
 * module that exports no Scene, a Scene whose id isn't its file's name and
 * two of one id.
 */
export const loadScenes = (
  // oxlint-disable-next-line unicorn/prefer-module -- the server runs as CommonJS (tsx, Jest), where `import.meta` is empty
  directory: string = __dirname
): ReadonlyMap<string, CaptureScene> => {
  const scenes = new Map<string, CaptureScene>();

  for (const file of readdirSync(directory).toSorted()) {
    const name = SCENE_FILE.exec(file)?.groups?.name;

    if (name === undefined || name === "index") {
      continue;
    }

    // A module per Scene, loaded by its path: nothing lists them.
    // oxlint-disable-next-line import/no-dynamic-require, node/global-require, unicorn/prefer-module -- the Scenes are found by their files
    const loaded: unknown = require(path.join(directory, file));
    const parsed = sceneModuleSchema.safeParse(loaded);

    if (!parsed.success) {
      throw new Error(`capture: ${file} exports no Scene as \`scene\``);
    }

    const { scene } = parsed.data;

    if (scene.id !== name) {
      throw new Error(`capture: ${file} exports the Scene "${scene.id}"`);
    }

    scenes.set(scene.id, scene);
  }

  return scenes;
};

export const captureScenes: ReadonlyMap<string, CaptureScene> = loadScenes();
