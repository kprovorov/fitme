import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";

import { bearerSecurity, requires } from "../auth.js";
import type { ApiEnv } from "../auth.js";
import { CreatorCodeStoreUnavailableError } from "../creator-code-store.js";
import type {
  CreatorCodeStore,
  StoredCreatorCode,
} from "../creator-code-store.js";
import {
  CREATOR_CODE_PATTERN,
  CreatorCodesUnavailableError,
  normalizeCreatorCode,
} from "../creator-codes.js";
import type { CreatorCodes } from "../creator-codes.js";
import {
  errorResponse,
  invalidRequest,
  rateLimitedResponse,
  unauthorizedResponse,
} from "../schemas.js";

const CreatorCode = z
  .object({
    data: z.object({
      code: z.string().openapi({
        description: "The User's Creator code, always in capitals",
        example: "TESTMIKE",
      }),
      creator_name: z.string().openapi({
        description: "The name of the Creator the code belongs to",
        example: "Mike",
      }),
    }),
  })
  .openapi("CreatorCode");

const setCreatorCode = createRoute({
  description:
    "Links the User to the Creator whose code this is, once and for good: the first Creator code a User enters is final and is never replaced. The code is taken in any case. Sending the User's own code again answers the same thing; any other code answers 409 `creator_code_already_set`, naming the code they have. The code and the Creator's name are kept on the User, where the app reads them.",
  method: "put",
  middleware: [requires("write")] as const,
  path: "/",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.strictObject({
            code: z.string().openapi({
              description: "The Creator code, in any case",
              example: "TESTMIKE",
            }),
          }),
        },
      },
      required: true,
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: CreatorCode } },
      description: "The User's Creator code and its Creator",
    },
    400: errorResponse(
      "`invalid_request`: the input fails its schema. Nothing was claimed"
    ),
    401: unauthorizedResponse,
    404: errorResponse(
      "`unknown_creator_code`: no active Creator has this code, or it can't be a code (4 to 12 letters and digits). Nothing was claimed"
    ),
    409: errorResponse(
      "`creator_code_already_set`: the User already has another Creator code, which the message names; it can't be changed"
    ),
    415: errorResponse("The body isn't `application/json`"),
    429: rateLimitedResponse,
    503: errorResponse(
      "`creator_codes_unavailable`: the code couldn't be checked or kept right now; try again, the same code is safe to send again"
    ),
  },
  security: bearerSecurity,
  summary: "Enter a Creator code",
});

const answer = (c: Context, { code, name }: StoredCreatorCode) =>
  c.json({ data: { code, creator_name: name } }, 200);

const alreadySet = (c: Context, code: string | null) =>
  c.json(
    {
      error: {
        code: "creator_code_already_set",
        message:
          code === null
            ? "The User already has a Creator code"
            : `The User already has the Creator code ${code}`,
      },
    },
    409
  );

const unknownCode = (c: Context) =>
  c.json(
    {
      error: {
        code: "unknown_creator_code",
        message: "No Creator has this code",
      },
    },
    404
  );

/**
 * `PUT /v1/creator-code` (ADR 0032), over the instance's Creator codes
 * (WinWinKit) and where each User's is kept (Clerk). In order: the code the
 * User already has answers again or refuses; the code is looked up (one that
 * isn't an active Creator's is refused, unless WinWinKit already holds a code
 * for the User, which is kept and answered by as below); it's
 * claimed at WinWinKit, which allows one claim per User and so decides which
 * came first; then it's kept on the User. When WinWinKit holds another code
 * for the User, that one is kept instead and the answer refuses, so a try
 * whose answer was lost repairs itself on the next. A failure to ask either
 * is reported and answers 503.
 */
export const creatorCodeRoutes = ({
  creatorCodeStore,
  creatorCodes,
}: {
  creatorCodeStore: CreatorCodeStore;
  creatorCodes: CreatorCodes;
}) =>
  new OpenAPIHono<ApiEnv>({ defaultHook: invalidRequest }).openapi(
    setCreatorCode,
    async (c) => {
      const { userId } = c.var.caller;
      const code = normalizeCreatorCode(c.req.valid("json").code.trim());

      try {
        const stored = await creatorCodeStore.read(userId);

        if (stored) {
          return normalizeCreatorCode(stored.code) === code
            ? answer(c, stored)
            : alreadySet(c, stored.code);
        }

        /**
         * Keeps the code WinWinKit holds for the User (`null`: it no longer
         * says which), even a switched-off one, which still names its
         * Creator, and answers by it: the code sent again, or another one.
         */
        const keepHeld = async (held: string | null) => {
          const holder =
            held === null
              ? null
              : await creatorCodes.findCreator(held, {
                  includeSwitchedOff: true,
                });

          if (!holder) {
            return held === code ? unknownCode(c) : alreadySet(c, held);
          }

          const kept = { code: holder.code, name: holder.name };

          await creatorCodeStore.write(userId, kept);

          return holder.code === code ? answer(c, kept) : alreadySet(c, held);
        };

        const creator = CREATOR_CODE_PATTERN.test(code)
          ? await creatorCodes.findCreator(code)
          : null;

        if (!creator) {
          // A claim whose answer was lost may hold a code since switched off.
          const claimed = await creatorCodes.findClaimedCode(userId);

          return claimed ? await keepHeld(claimed.code) : unknownCode(c);
        }

        const claim = await creatorCodes.claimCode(userId, code);

        if (claim.status === "unknown_code") {
          return unknownCode(c);
        }

        if (claim.status === "held") {
          return await keepHeld(claim.code);
        }

        const kept = { code: creator.code, name: creator.name };

        await creatorCodeStore.write(userId, kept);

        return answer(c, kept);
      } catch (error) {
        if (
          !(
            error instanceof CreatorCodesUnavailableError ||
            error instanceof CreatorCodeStoreUnavailableError
          )
        ) {
          throw error;
        }

        await c.var.reportError(error);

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
    }
  );
