/**
 * The bundle schema (`./schema`) under its old `./v2` names, kept until the
 * Public API, MCP, Arnold and the mobile fakes import the root export
 * (ADR 0030). Deleted in the package's final cleanup.
 */
export {
  BUNDLE_VERSION as BUNDLE_V2_VERSION,
  BundleExercise as BundleV2Exercise,
  BundleExerciseText as BundleV2ExerciseText,
  LIBRARY_BLOB as LIBRARY_V2_BLOB,
  LibraryBundle as LibraryBundleV2,
} from "./schema";

export type { BundleMedia as BundleV2Media } from "./schema";
