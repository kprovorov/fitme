import { reportQuietly } from "./report";

/**
 * Tells the fixture server an image from it was drawn on screen or failed to
 * load, by its URL's path: the runner waits for a Scene's media to show.
 */
export const reportMedia = (path: string, status: "displayed" | "failed") => {
  void reportQuietly({ kind: "media", path, status });
};
