import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";

import {
  CREATOR_CODE_PATTERN,
  CreatorCodesUnavailableError,
  normalizeCreatorCode,
} from "../creator-codes.js";
import type { CreatorCodes } from "../creator-codes.js";
import {
  errorResponse,
  PUBLIC_CACHE_CONTROL,
  publicCacheHeaders,
} from "../schemas.js";

const Creator = z
  .object({
    data: z.object({
      code: z.string().openapi({
        description: "The Creator code, always in capitals",
        example: "TESTMIKE",
      }),
      name: z.string().openapi({ example: "Mike" }),
      photo_url: z.string().nullable().openapi({
        description: "The Creator's picture, or `null` without one",
        example: "https://example.com/mike.png",
      }),
    }),
  })
  .openapi("Creator");

const getCreator = createRoute({
  description:
    "Who a Creator code belongs to: an active Creator code answers its Creator, in any case. A code that doesn't exist, is switched off, isn't a Creator's, or can't be a code (4 to 12 letters and digits) answers 404. Cached for a few minutes; a 503 never is.",
  method: "get",
  path: "/{code}",
  request: {
    params: z.object({
      code: z
        .string()
        .regex(CREATOR_CODE_PATTERN)
        // The pattern spelled out: zod would write the regex's `u` flag into it.
        .openapi({ example: "TESTMIKE", pattern: "^[A-Za-z0-9]{4,12}$" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: Creator } },
      description: "The Creator the code belongs to",
      headers: publicCacheHeaders,
    },
    404: {
      ...errorResponse(
        "`not_found`: no active Creator has this code, or it can't be a code"
      ),
      headers: publicCacheHeaders,
    },
    503: {
      ...errorResponse(
        "`creator_codes_unavailable`: who the code belongs to can't be told right now; try again"
      ),
      headers: z.object({
        "Cache-Control": z.string().openapi({ example: "no-store" }),
      }),
    },
  },
  summary: "Look up a Creator by code",
});

const notFound = (c: Context) => {
  c.header("Cache-Control", PUBLIC_CACHE_CONTROL);

  return c.json(
    { error: { code: "not_found", message: "No Creator has this code" } },
    404
  );
};

/**
 * `GET /v1/creators/{code}`, public (no token): asks `creatorCodes` who the
 * code, in capitals, belongs to. A failure to tell is reported and answers an
 * uncached 503; anything else thrown goes to the app's error handler.
 */
export const creatorRoutes = ({
  creatorCodes,
  reportError,
}: {
  creatorCodes: CreatorCodes;
  reportError: (error: unknown) => Promise<void>;
}) =>
  new OpenAPIHono().openapi(
    getCreator,
    async (c) => {
      const code = normalizeCreatorCode(c.req.valid("param").code);

      let creator: Awaited<ReturnType<CreatorCodes["findCreator"]>>;

      try {
        creator = await creatorCodes.findCreator(code);
      } catch (error) {
        if (!(error instanceof CreatorCodesUnavailableError)) {
          throw error;
        }

        await reportError(error);
        c.header("Cache-Control", "no-store");

        return c.json(
          {
            error: {
              code: "creator_codes_unavailable",
              message: "Creator codes are unavailable; try again",
            },
          },
          503
        );
      }

      if (!creator) {
        return notFound(c);
      }

      c.header("Cache-Control", PUBLIC_CACHE_CONTROL);

      return c.json(
        {
          data: {
            code: creator.code,
            name: creator.name,
            photo_url: creator.photoUrl,
          },
        },
        200
      );
    },
    // A code that can't be one is a Creator nobody has, not an invalid request.
    (result, c) => {
      if (!result.success) {
        return notFound(c);
      }
    }
  );
