/**
 * Runs the fixture server on the capture build's port until it's stopped
 * (`capture/smoke.sh` starts and stops it): `tsx capture/server/main.ts`.
 */
import { once } from "node:events";

import { CAPTURE_PORT } from "../contract";
import { startFixtureServer } from "./fixture-server";
import { captureScenes } from "./scenes";

// A function, not top-level await: the app's TypeScript runs as CommonJS.
const main = async () => {
  const server = await startFixtureServer({
    port: CAPTURE_PORT,
    scenes: captureScenes,
  });

  console.log(`capture: fixture server on ${server.origin}`);

  await Promise.race([once(process, "SIGINT"), once(process, "SIGTERM")]);
  await server.close();
};

void main();
