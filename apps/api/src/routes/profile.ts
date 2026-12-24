import {
  MAX_AGE,
  MAX_BODY_DECIMALS,
  MAX_BODY_HEIGHT,
  MAX_BODY_WEIGHT,
  MAX_FREQUENCY,
  MAX_WORKOUT_DURATION_MINUTES,
  MIN_AGE,
  MIN_FREQUENCY,
} from "@fitme/core/limits";
import {
  experienceLevels,
  genders,
  goals,
  measurementSystems,
  places,
} from "@fitme/core/models";
import type { ProfileWithUnits } from "@fitme/services/profile";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";

import { bearerSecurity, requires } from "../auth.js";
import type { ApiEnv } from "../auth.js";
import {
  ErrorResponse,
  errorResponse,
  invalidRequest,
  rateLimitedResponse,
  unauthorizedResponse,
} from "../schemas.js";

const TRAINING_PREFERENCE_DESCRIPTION =
  "One of the User's Training preferences: how they want to train, with the values a Plan's detail of the same name takes. `null` until they say. A Plan keeps its own copy: it never changes with the Profile";

// Inline rather than a named component: OpenAPI 3.0 can only mark an inline
// schema nullable (a nullable $ref would make every use of it nullable).
const Profile = z.object({
  age: z.number().openapi({ example: 30 }),
  experience_level: z
    .string()
    .nullable()
    .openapi({
      description: `\`beginner\`, \`intermediate\` or \`advanced\`. ${TRAINING_PREFERENCE_DESCRIPTION}`,
      example: "intermediate",
    }),
  frequency: z
    .number()
    .int()
    .nullable()
    .openapi({
      description: `Workouts a week. ${TRAINING_PREFERENCE_DESCRIPTION}`,
      example: 3,
    }),
  gender: z.string().openapi({ example: "female" }),
  goal: z
    .string()
    .nullable()
    .openapi({
      description: TRAINING_PREFERENCE_DESCRIPTION,
      example: "muscle-gain",
    }),
  height: z.number().openapi({
    description: "In `units.height`",
    example: 170.5,
  }),
  measurement_system: z.string().openapi({
    description: "`metric`, `us` or `uk`",
    example: "metric",
  }),
  place: z
    .string()
    .nullable()
    .openapi({
      description: `\`gym\` or \`home\`. ${TRAINING_PREFERENCE_DESCRIPTION}`,
      example: "gym",
    }),
  units: z
    .object({
      height: z.string().openapi({
        description: "`cm` (metric) or `in` (us, uk)",
        example: "cm",
      }),
      weight: z.string().openapi({
        description: "`kg` (metric) or `lbs` (us, uk)",
        example: "kg",
      }),
    })
    .openapi({
      description:
        "The units every height and weight of the User is stored and shown in",
    }),
  weight: z.number().openapi({
    description: "In `units.weight`",
    example: 60.25,
  }),
  workout_duration: z
    .number()
    .int()
    .nullable()
    .openapi({
      description: `Minutes. ${TRAINING_PREFERENCE_DESCRIPTION}`,
      example: 60,
    }),
});

/**
 * A Profile as the contract answers it: a Training preference the services
 * didn't carry (a Profile built without them) is `null`, the User not having
 * given it, rather than a field missing from the answer.
 */
const shownProfile = (profile: ProfileWithUnits) => ({
  ...profile,
  experience_level: profile.experience_level ?? null,
  frequency: profile.frequency ?? null,
  goal: profile.goal ?? null,
  place: profile.place ?? null,
  workout_duration: profile.workout_duration ?? null,
});

const ProfileResponse = z.object({
  data: Profile.nullable().openapi({
    description: "The User's Profile, `null` until they finish onboarding",
  }),
});

const getProfile = createRoute({
  method: "get",
  middleware: [requires("read")] as const,
  path: "/",
  responses: {
    200: {
      content: { "application/json": { schema: ProfileResponse } },
      description: "The User's Profile, or `null` without one",
    },
    401: unauthorizedResponse,
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Get the User's Profile",
});

/** The smallest height or weight step an edit accepts: at most `MAX_BODY_DECIMALS` decimals. */
const BODY_STEP = 10 ** -MAX_BODY_DECIMALS;

/** Every field of a Profile a client writes, each with its bounds. */
const profileFields = {
  age: z.number().int().min(MIN_AGE).max(MAX_AGE).openapi({ example: 31 }),
  gender: z.enum(genders),
  height: z
    .number()
    .positive()
    .max(MAX_BODY_HEIGHT)
    .multipleOf(BODY_STEP)
    .openapi({
      description:
        "In the height unit of the resulting measurement system: `cm` (metric) or `in` (us, uk); at most 2 decimals",
      example: 171,
    }),
  measurement_system: z.enum(measurementSystems).openapi({
    description:
      "A system other than the stored one converts every stored height and weight of the User (the Profile's, every Plan's set targets and every Workout Session's weights) to the new system's units, rounded to 2 decimals. Between `us` and `uk`, which share units, nothing is converted.",
  }),
  weight: z
    .number()
    .positive()
    .max(MAX_BODY_WEIGHT)
    .multipleOf(BODY_STEP)
    .openapi({
      description:
        "In the weight unit of the resulting measurement system: `kg` (metric) or `lbs` (us, uk); at most 2 decimals",
      example: 61.5,
    }),
};

const TRAINING_PREFERENCE_WRITE_DESCRIPTION =
  "One of the User's Training preferences, with the values and bounds a Plan's detail of the same name takes; `null` leaves it empty. Never changes a Plan or the Weekly goal";

/**
 * The User's Training preferences as a write takes them, each nullable: `null`
 * empties it. Apart from `profileFields`, whose fields are never `null`.
 */
const trainingPreferenceFields = {
  experience_level: z
    .enum(experienceLevels)
    .nullable()
    .openapi({ description: TRAINING_PREFERENCE_WRITE_DESCRIPTION }),
  frequency: z
    .number()
    .int()
    .min(MIN_FREQUENCY)
    .max(MAX_FREQUENCY)
    .nullable()
    .openapi({
      description: `Workouts a week. ${TRAINING_PREFERENCE_WRITE_DESCRIPTION}`,
      example: 4,
    }),
  goal: z
    .enum(goals)
    .nullable()
    .openapi({ description: TRAINING_PREFERENCE_WRITE_DESCRIPTION }),
  place: z
    .enum(places)
    .nullable()
    .openapi({ description: TRAINING_PREFERENCE_WRITE_DESCRIPTION }),
  workout_duration: z
    .number()
    .int()
    .min(1)
    .max(MAX_WORKOUT_DURATION_MINUTES)
    .nullable()
    .openapi({
      description: `Minutes. ${TRAINING_PREFERENCE_WRITE_DESCRIPTION}`,
      example: 60,
    }),
};

const ProfileChangesBody = z
  .strictObject({ ...profileFields, ...trainingPreferenceFields })
  .partial()
  // The refine answers the 400; minProperties says the same in the OpenAPI
  // document, which can't see a refine.
  .refine((changes) => Object.keys(changes).length > 0, {
    error: "Give at least one field to change",
  })
  .openapi("ProfileChanges", { minProperties: 1 });

const UpdatedProfileResponse = z.object({ data: Profile });

const updateProfile = createRoute({
  description:
    "Changes only the given fields. A Training preference (`goal`, `place`, `experience_level`, `frequency`, `workout_duration`) sent as `null` is cleared; `age`, `gender`, `height`, `weight` and `measurement_system` can be changed but never cleared. Changing a Training preference never changes a Plan or the Weekly goal. A new `measurement_system` first converts every stored height and weight of the User (the Profile's, every Plan's set targets and every Workout Session's weights) to the new system's units, then writes the given `height` and `weight` as they are, in the new system's units. Repeating the same request changes nothing more.",
  method: "patch",
  middleware: [requires("write")] as const,
  path: "/",
  request: {
    body: {
      content: { "application/json": { schema: ProfileChangesBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: UpdatedProfileResponse } },
      description: "The updated Profile",
    },
    400: {
      content: { "application/json": { schema: ErrorResponse } },
      description: "`invalid_request`: the changes aren't valid",
    },
    401: unauthorizedResponse,
    404: {
      content: { "application/json": { schema: ErrorResponse } },
      description:
        "`profile_not_found`: the User has no Profile yet; nothing was changed",
    },
    415: {
      content: { "application/json": { schema: ErrorResponse } },
      description: "The body isn't `application/json`",
    },
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Update the User's Profile",
});

// The Training preferences optional, so an older build's whole Profile, which
// has none, still is one.
const WholeProfileBody = z
  .strictObject({ ...profileFields, ...trainingPreferenceFields })
  .partial({
    experience_level: true,
    frequency: true,
    goal: true,
    place: true,
    workout_duration: true,
  })
  .openapi("WholeProfile");

const replaceProfile = createRoute({
  description:
    "`age`, `gender`, `height`, `weight` and `measurement_system` are required. The Training preferences (`goal`, `place`, `experience_level`, `frequency`, `workout_duration`) are optional: one left out is empty on a new Profile and stays as it is on an existing one, so a client that doesn't know them never clears one, while `null` leaves it empty. Creates the User's Profile (201): every weight stored without a Profile is in kg, so a first Profile in `us` or `uk` converts the User's stored weights (every Plan's set targets and every Workout Session's weights) to pounds, while the given `height` and `weight` are written as they are. Or replaces the one they have (200) exactly as `PATCH /v1/profile` with the fields it sends would: a different `measurement_system` first converts every stored height and weight of the User (the Profile's, every Plan's set targets and every Workout Session's weights) to the new system's units, then writes the given `height` and `weight` as they are, in the new system's units. Repeating the same request changes nothing more.",
  method: "put",
  middleware: [requires("write")] as const,
  path: "/",
  request: {
    body: {
      content: { "application/json": { schema: WholeProfileBody } },
      required: true,
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: UpdatedProfileResponse } },
      description: "The replaced Profile",
    },
    201: {
      content: { "application/json": { schema: UpdatedProfileResponse } },
      description: "The created Profile",
    },
    400: errorResponse(
      "`invalid_request`: a field is missing, unknown or out of bounds; nothing was written"
    ),
    401: unauthorizedResponse,
    415: errorResponse("The body isn't `application/json`"),
    429: rateLimitedResponse,
  },
  security: bearerSecurity,
  summary: "Create or replace the User's Profile",
});

export const profile = new OpenAPIHono<ApiEnv>({
  defaultHook: invalidRequest,
})
  .openapi(getProfile, async (c) => {
    const found = await c.var.getServices().getProfile();

    // Parsed through the contract, so fields beyond it never go out.
    return c.json(
      ProfileResponse.parse({ data: found && shownProfile(found) }),
      200
    );
  })
  .openapi(updateProfile, async (c) => {
    const updated = await c.var
      .getServices()
      .updateProfile(c.req.valid("json"));

    if (!updated) {
      return c.json(
        {
          error: {
            code: "profile_not_found",
            message: "The User has no Profile yet",
          },
        },
        404
      );
    }

    return c.json(
      UpdatedProfileResponse.parse({ data: shownProfile(updated) }),
      200
    );
  })
  .openapi(replaceProfile, async (c) => {
    const { created, profile: written } = await c.var
      .getServices()
      .replaceProfile(c.req.valid("json"));

    const body = UpdatedProfileResponse.parse({ data: shownProfile(written) });

    if (created) {
      return c.json(body, 201);
    }

    return c.json(body, 200);
  });
