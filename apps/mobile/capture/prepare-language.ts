/** Let CI pay for the locale restart before the first Scene's deadline. */
import { runCommand } from "./driver/commands";
import { setLanguage } from "./driver/device";

const [udid, folder] = process.argv.slice(2);

if (!udid || !folder) {
  throw new Error("Expected a simulator UDID and a language folder");
}

console.log(`Preparing the simulator for ${folder}`);

setLanguage(runCommand, udid, folder).catch(() => {
  console.error("Could not prepare the language. The capture will retry it.");
  process.exitCode = 1;
});
