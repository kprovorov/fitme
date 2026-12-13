/**
 * The capture build's `Image` (`./expo-image.ts`): the real image view, which
 * also reports when an image from the fixture server is drawn on screen
 * (`onDisplay`) or fails to load, by the URL's path alone, with every static
 * of the real one (`prefetch`, the cache calls).
 */
import { Image as RealImage } from "expo-image";
import type { ImageProps } from "expo-image";
import type { Ref } from "react";
import { z } from "zod";

import { CAPTURE_ORIGIN } from "../contract";
import { reportMedia } from "./media";

/** An image source's URI: the first one of a list, as expo-image picks it. */
const sourceUriSchema = z
  .union([
    z.string(),
    z.object({ uri: z.string() }).transform((source) => source.uri),
    z
      .array(z.object({ uri: z.string() }))
      .transform((sources) => sources[0]?.uri),
  ])
  .optional()
  .catch(() => undefined);

/** The fixture server's path of an image source, or `null` for another. */
const capturePathOf = (source: ImageProps["source"]): string | null => {
  const uri = sourceUriSchema.parse(source);

  if (uri === undefined) {
    return null;
  }

  try {
    const url = new URL(uri);

    return url.origin === CAPTURE_ORIGIN ? url.pathname : null;
  } catch {
    return null;
  }
};

type CaptureImageProps = ImageProps & { readonly ref?: Ref<RealImage> };

/** The real image view, reporting what it draws from the fixture server. */
export const CaptureImage = ({
  onDisplay,
  onError,
  ...props
}: CaptureImageProps) => {
  const path = capturePathOf(props.source);

  return (
    <RealImage
      {...props}
      onDisplay={() => {
        if (path !== null) {
          reportMedia(path, "displayed");
        }

        onDisplay?.();
      }}
      onError={(event) => {
        if (path !== null) {
          reportMedia(path, "failed");
        }

        onError?.(event);
      }}
    />
  );
};

/**
 * The real `Image`'s statics (`prefetch`, the cache calls), copied as they
 * are. Not inherited: React would read the real one's `prototype` through
 * the chain, take this function for a class and construct it.
 */
const {
  length: _length,
  name: _name,
  prototype: _prototype,
  ...statics
} = Object.getOwnPropertyDescriptors(RealImage);

Object.defineProperties(CaptureImage, statics);
