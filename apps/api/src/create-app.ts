import {
  identifyUser,
  observeHono,
  reportError,
} from "@fitme/observability/node";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { ErrorHandler } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";

import { BEARER_AUTH, requireCaller } from "./auth.js";
import type { ApiEnv } from "./auth.js";
import { creatorCodeStoreFromEnv } from "./creator-code-store.js";
import type { CreatorCodeStore } from "./creator-code-store.js";
import { creatorCodesFromEnv } from "./creator-codes.js";
import type { CreatorCodes } from "./creator-codes.js";
import { exerciseLibraryFromEnv } from "./exercise-library.js";
import type { Library } from "./exercise-library.js";
import { rateLimitCallers, rateLimiterFromEnv } from "./rate-limit.js";
import type { RateLimiter } from "./rate-limit.js";
import { creatorCodeRoutes } from "./routes/creator-code.js";
import { creatorRoutes } from "./routes/creators.js";
import { publicV1, userV1 } from "./routes/v1.js";
import { invalidRequest } from "./schemas.js";
import { createServicesFromEnv } from "./services.js";
import type { ServicesFactory } from "./services.js";

export interface AppDeps {
  /** The Clerk instance's PEM public key session tokens are verified against. */
  clerkJwtKey: string | undefined;
  /**
   * Where each User's Creator code is kept: their Clerk User's public
   * metadata (ADR 0032; `creatorCodeStoreFromEnv` over CLERK_SECRET_KEY
   * unless given).
   */
  creatorCodeStore: CreatorCodeStore;
  /**
   * Who Creator codes belong to (WinWinKit, ADR 0032; `creatorCodesFromEnv`
   * over WINWINKIT_API_KEY unless given).
   */
  creatorCodes: CreatorCodes;
  /**
   * The new Library the Exercise routes read and every write checks its
   * Exercise slugs against (ADR 0022; `exerciseLibraryFromEnv` over
   * `reportError` unless given).
   */
  exerciseLibrary: Library;
  /** Builds a verified User's services; `null` when the database isn't configured. */
  createServices: ServicesFactory;
  /** Sets the request's User (their Clerk id only) on what error reporting sends. */
  identifyUser: (userId: string) => void;
  /** Counts each caller's requests (`rateLimiterFromEnv` unless given). */
  rateLimiter: RateLimiter;
  /** Reports an unhandled error before the 500 goes out. */
  reportError: typeof reportError;
}

/**
 * The real dependencies: the environment and @fitme/observability. The rate
 * limiter is built only when none is given (it throws in production without
 * Upstash), and the new Library over the reporter in use.
 */
const defaultDeps = (): Omit<AppDeps, "exerciseLibrary" | "rateLimiter"> => ({
  clerkJwtKey: process.env.CLERK_JWT_KEY,
  creatorCodeStore: creatorCodeStoreFromEnv(process.env),
  creatorCodes: creatorCodesFromEnv(process.env),
  createServices: createServicesFromEnv,
  identifyUser,
  reportError,
});

const health = createRoute({
  method: "get",
  path: "/health",
  responses: {
    200: {
      content: {
        "application/json": { schema: z.object({ ok: z.boolean() }) },
      },
      description: "The API is up",
    },
  },
  summary: "Liveness",
});

export const createApp = (deps: Partial<AppDeps> = {}) => {
  const {
    clerkJwtKey,
    creatorCodeStore,
    creatorCodes,
    createServices,
    identifyUser: identify,
    reportError: report,
  } = { ...defaultDeps(), ...deps };

  const rateLimiter = deps.rateLimiter ?? rateLimiterFromEnv(process.env);

  // One per instance, loaded on the first Exercise read and kept (ADR 0022).
  const exerciseLibrary =
    deps.exerciseLibrary ?? exerciseLibraryFromEnv(report);

  // Invalid input on any route answers 400 invalid_request unless the route
  // says otherwise.
  const app = new OpenAPIHono<ApiEnv>({ defaultHook: invalidRequest });

  // First, so the request span covers every other middleware
  app.use(observeHono(app));
  app.use(logger());
  // Before auth: a browser's preflight carries no token, so it's answered
  // here, and every response, a 401 included, is readable cross-origin.
  // Callers authenticate with a bearer token, never cookies, so any origin is
  // fine.
  app.use(cors({ origin: "*" }));

  // Registered before auth, so they answer without a token.
  app.openapi(health, (c) => c.json({ ok: true }, 200));
  app.route("/v1", publicV1);
  // Not in publicV1: it's built over this app's own Creator codes and reporter.
  app.route(
    "/v1/creators",
    creatorRoutes({ creatorCodes, reportError: report })
  );

  // Every route from here on (unknown ones too) needs a verified caller.
  app.use(requireCaller({ clerkJwtKey, createServices }));
  // Error reporting knows the User by their Clerk id only. Routes get the
  // new Library and the reporter for the answers they give themselves.
  app.use(async (c, next) => {
    identify(c.var.caller.userId);
    c.set("exerciseLibrary", exerciseLibrary);
    c.set("reportError", report);

    await next();
  });
  // Before anything is served, unknown routes included.
  app.use(rateLimitCallers({ limiter: rateLimiter, reportError: report }));
  app.openAPIRegistry.registerComponent("securitySchemes", BEARER_AUTH, {
    description: "The User's Clerk session token",
    scheme: "bearer",
    type: "http",
  });
  app.route("/v1", userV1);
  // Not in userV1: it's built over this app's own Creator codes and store.
  app.route(
    "/v1/creator-code",
    creatorCodeRoutes({ creatorCodeStore, creatorCodes })
  );

  app.notFound((c) =>
    c.json({ error: { code: "not_found", message: "Route not found" } }, 404)
  );

  const handleError: ErrorHandler<ApiEnv> = async (error, c) => {
    if (error instanceof HTTPException) {
      return c.json(
        { error: { code: "http_error", message: error.message } },
        error.status
      );
    }

    await report(error);

    return c.json(
      { error: { code: "internal_error", message: "Internal server error" } },
      500
    );
  };

  app.onError(handleError);

  return app;
};
