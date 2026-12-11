/**
 * The instance's Library (`./library`) under its old `./v2/library` names,
 * kept until the Public API, MCP and Arnold import `./library` (ADR 0030).
 * Deleted in the package's final cleanup.
 */
export {
  createLibrary as createLibraryV2,
  LIBRARY_LOAD_TIMEOUT_MS as LIBRARY_V2_LOAD_TIMEOUT_MS,
} from "./library";

export type {
  Library as LibraryV2,
  LibraryAnswer as LibraryV2Answer,
} from "./library";
