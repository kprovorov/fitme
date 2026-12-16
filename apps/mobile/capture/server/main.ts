/**
 * Runs the fixture server on the capture build's port until it's stopped
 * (`capture/smoke.sh` starts and stops it): `tsx capture/server/main.ts`.
 */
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

  const stopped = Promise.withResolvers<NodeJS.Signals>();
  process.once("SIGINT", (signal) => stopped.resolve(signal));
  process.once("SIGTERM", (signal) => stopped.resolve(signal));
  await stopped.promise;
  await server.close();
};

void main();
