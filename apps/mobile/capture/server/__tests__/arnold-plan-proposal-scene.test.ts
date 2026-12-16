/**
 * The Arnold Plan Proposal Scene on the fixture server, over HTTP as the
 * capture app reaches it, with the real Scene content
 * (`scripts/marketing-content.mjs`) in every App language: what it expects on
 * screen (the request, Arnold's introduction, the Plan's name, every
 * Routine's head folded and both answers of a proposal still waiting), the
 * shared Plan as the proposal's input, the Conversation replayed on eve's
 * routes with its `propose_plan` call held for approval and never answered,
 * the same lines on every pick, and nothing of the warmup Conversation
 * picked before it reaching it. The Library snapshot is made up: the
 * repository is public.
 */
import { once } from "node:events";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { appLanguages } from "@fitme/core";
import { createI18n } from "@fitme/i18n";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "@jest/globals";
import { z } from "zod";

import { startFixtureServer } from "~/capture/server/fixture-server";
import type {
  FixtureServer,
  ServeMedia,
} from "~/capture/server/fixture-server";
import type { LibrarySnapshot, SnapshotMedia } from "~/capture/server/scene";
import { captureScenes } from "~/capture/server/scenes";
import type { ArnoldPlanProposalContent } from "~/capture/server/scenes/arnold-plan-proposal";
import {
  PLAN_PROPOSAL_ACCEPT,
  PLAN_PROPOSAL_DECLINE,
  PLAN_PROPOSAL_ROUTINE_FOLDED,
  PLAN_PROPOSAL_ROUTINE_OPEN,
} from "~/components/chat/cards/plan-proposal-ids";
import { parseNewPlanProposal } from "~/lib/plan-proposal";
import { fakeExercise } from "~/test-utils/fake-exercises";
import { backend } from "~/test-utils/fake-public-api";
import { loadMarketingContent } from "~/test-utils/marketing-content";

const SCENE = "arnold-plan-proposal";
const WARMUP = "arnold-warmup";
const THUMBNAIL = "/storage/v1/render/image/public/library";

const FLOW = path.resolve(
  // oxlint-disable-next-line unicorn/prefer-module -- Jest runs this file as CommonJS
  __dirname,
  "../../flows/scenes/arnold-plan-proposal.yaml"
);

const FLOW_ID = /\bid: "([^"]+)"/gu;

/** What the tests read of a proposal Scene's content. */
const proposalContentSchema = z.object({
  conversation: z.object({
    reply: z.string(),
    toolCalls: z.array(z.object({ input: z.unknown() })),
    userMessage: z.string(),
  }),
  plan: z.object({
    name: z.string(),
    routines: z.array(
      z.object({
        exercises: z.array(z.object({ exercise_slug: z.string() })),
        name: z.string(),
      })
    ),
    weight_unit: z.string(),
  }),
});

let marketing: ReturnType<typeof loadMarketingContent>;

const contentOf = (scene: string, appLanguage: string) =>
  marketing.of(scene, appLanguage);

const proposalIn = (appLanguage: string) =>
  proposalContentSchema.parse(contentOf(SCENE, appLanguage).content);

/** The warmup's Exercises, which its Scene needs in the snapshot too. */
const warmupSlugs = () =>
  z
    .object({
      conversation: z.object({
        toolCalls: z.array(
          z.object({ input: z.object({ exercise_slugs: z.array(z.string()) }) })
        ),
      }),
    })
    .parse(contentOf(WARMUP, "en").content)
    .conversation.toolCalls.flatMap(({ input }) => input.exercise_slugs);

let dir: string;
let server: FixtureServer;
let content: unknown;

/**
 * A made-up Library holding the first Routine's Exercises and the warmup's,
 * under their real slugs, with a made-up name in every App language.
 */
const madeUpSnapshot = (): LibrarySnapshot => {
  const slugs = [
    ...new Set([
      ...(proposalIn("en").plan.routines[0]?.exercises.map(
        ({ exercise_slug }) => exercise_slug
      ) ?? []),
      ...warmupSlugs(),
    ]),
  ];

  const exercises = slugs.map((slug, index) =>
    fakeExercise(slug, {
      name: `Example ${index + 1}`,
      thumbnail: { extension: "jpg", oid: String(index + 1).repeat(64) },
      translations: Object.fromEntries(
        appLanguages
          .filter((language) => language !== "en")
          .map((language) => [
            language,
            { name: `Example ${index + 1} (${language})` },
          ])
      ),
    })
  );

  const media = new Map<string, SnapshotMedia>();

  for (const { slug, thumbnail } of exercises) {
    const file = path.join(dir, `${slug}.jpg`);
    writeFileSync(file, `jpeg of ${slug}`);
    media.set(`${slug}/${thumbnail.oid}.${thumbnail.extension}`, {
      contentType: "image/jpeg",
      file,
      size: statSync(file).size,
    });
  }

  return {
    bundle: { exercises, version: 2 },
    lookup: (pathname) =>
      media.get(pathname.replace(`${THUMBNAIL}/`, "")) ?? null,
    manifest: { firstPages: {} },
  };
};

const serveMedia: ServeMedia = (_request, response, media) => {
  response.writeHead(200, { "Content-Type": media.contentType });
  response.end(`served ${path.basename(media.file)}`);
};

const request = async (
  pathname: string,
  init: { body?: string; method?: string } = {}
) => {
  const sent = http.request(`${server.origin}${pathname}`, init);
  sent.end(init.body);
  const [response] = await once(sent, "response");
  // SAFETY: `once` answers the event's arguments; "response" has one.
  const incoming = response as http.IncomingMessage;
  const chunks: Buffer[] = [];

  for await (const chunk of incoming) {
    chunks.push(Buffer.from(chunk));
  }

  return {
    body: Buffer.concat(chunks).toString("utf-8"),
    headers: incoming.headers,
    status: incoming.statusCode,
  };
};

/** The cards every supported build announces. */
const CARDS = ["exercises", "plan_proposal"];

/** Sends the app's message, as eve's client does, opening a session. */
const sendMessage = async (message: string, language: string) =>
  await request("/arnold/eve/v1/session", {
    body: JSON.stringify({
      clientContext: { cards: CARDS, language },
      message,
    }),
    method: "POST",
  });

/** A session's stream, read to its tail. */
const streamOf = async (sessionId: string) =>
  await request(`/arnold/eve/v1/session/${sessionId}/stream?follow=false`);

const factSchema = z.object({
  facts: z.array(z.object({ data: z.unknown(), type: z.string() })).optional(),
});

/** The stream's facts, in order. */
const factsOf = (ndjson: string) =>
  ndjson
    .split("\n")
    .filter((line) => line !== "")
    .flatMap((line) => factSchema.parse(JSON.parse(line)).facts ?? []);

const unexpected = () =>
  server
    .ledger()
    .requests.filter(({ expected }) => !expected)
    .map(({ method, path: at, status }) => `${method} ${at} ${status}`);

/** Picks the proposal Scene in `appLanguage` over its real content. */
const pick = (appLanguage: string) => {
  const { content: loadedContent, folder } = contentOf(SCENE, appLanguage);
  content = loadedContent;

  return server.pickScene(SCENE, { appLanguage, folder });
};

/** Picks the Scene, sends its request and reads the replayed stream back. */
const replayed = async (appLanguage: string) => {
  pick(appLanguage);

  const created = await sendMessage(
    proposalIn(appLanguage).conversation.userMessage,
    appLanguage
  );

  expect(created.status).toBe(202);

  const stream = await streamOf(String(created.headers["x-eve-session-id"]));

  return { sessionId: String(created.headers["x-eve-session-id"]), stream };
};

beforeAll(() => {
  marketing = loadMarketingContent([SCENE, WARMUP]);
});

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "arnold-plan-proposal-"));
  server = await startFixtureServer({
    inputs: { content: () => content, library: madeUpSnapshot() },
    port: 0,
    scenes: captureScenes,
    serveMedia,
  });
});

afterEach(async () => {
  await server.close();
  rmSync(dir, { force: true, recursive: true });
});

describe("the Arnold Plan Proposal Scene", () => {
  it("drives the card through the ids it renders", () => {
    const ids = [...readFileSync(FLOW, "utf-8").matchAll(FLOW_ID)].map(
      ([, id]) => id
    );

    // At launch either end of the card can be outside the viewport.
    // Only require Save Plan by itself after the open Routine is folded.
    expect(ids).toEqual([
      `${PLAN_PROPOSAL_ROUTINE_OPEN}|${PLAN_PROPOSAL_ACCEPT}`,
      PLAN_PROPOSAL_ROUTINE_OPEN,
      PLAN_PROPOSAL_ROUTINE_OPEN,
      PLAN_PROPOSAL_ACCEPT,
    ]);
  });

  it("covers every App language", () => {
    expect(
      marketing.all
        .filter(({ scene }) => scene === SCENE)
        .map(({ appLanguage }) => appLanguage)
    ).toEqual(expect.arrayContaining([...appLanguages]));
  });

  it.each([...appLanguages])(
    "expects the request, the introduction and the waiting proposal with every Routine folded in %s",
    async (appLanguage) => {
      const { conversation, plan } = proposalIn(appLanguage);
      const i18n = createI18n(appLanguage);
      const { expect: expectation, startup } = pick(appLanguage);

      expect(expectation).toEqual({
        list: null,
        video: null,
        visible: [
          { id: "request", label: conversation.userMessage, media: [] },
          { id: "introduction", label: conversation.reply, media: [] },
          { id: "plan", label: plan.name, media: [] },
          ...plan.routines.map(({ name }, index) => ({
            id: `routine-${index + 1}`,
            label: name,
            media: [],
            testId: PLAN_PROPOSAL_ROUTINE_FOLDED,
          })),
          {
            id: "decline",
            label: i18n.t("arnold.proposal.decline"),
            media: [],
            testId: PLAN_PROPOSAL_DECLINE,
          },
          {
            id: "save-plan",
            label: i18n.t("arnold.proposal.saveNewPlan"),
            media: [],
            testId: PLAN_PROPOSAL_ACCEPT,
          },
        ],
      });
      expect(plan.routines).toHaveLength(4);
      // The regions' units: pounds in the US, kilograms everywhere else.
      expect(plan.weight_unit).toBe(appLanguage === "en" ? "lbs" : "kg");

      // The proposal is the shared Plan, read as the card reads it.
      const proposal = parseNewPlanProposal(conversation.toolCalls[0]?.input);

      expect(proposal?.details.name).toBe(plan.name);
      expect(proposal?.routines.map(({ name }) => name)).toEqual(
        plan.routines.map(({ name }) => name)
      );

      // The Arnold screen sends it itself, as the User's message.
      const route = new URL(startup.route, "fitme://app");

      expect(route.pathname).toBe("/arnold");
      expect(route.searchParams.get("initialMessage")).toBe(
        conversation.userMessage
      );

      const { stream } = await replayed(appLanguage);
      const facts = factsOf(stream.body);
      const types = facts.map(({ type }) => type);

      // His introduction, then the call held for the User's answer: it
      // never starts, so nothing is saved.
      expect(facts).toContainEqual(
        expect.objectContaining({
          data: expect.objectContaining({
            phase: "narration",
            value: conversation.reply,
          }),
          type: "content.completed",
        })
      );
      expect(types).toContain("interaction.opened");
      expect(types).not.toContain("call.started");
      expect(types).not.toContain("call.settled");
      expect(unexpected()).toEqual([]);
    }
  );

  it("streams the same lines on every pick", async () => {
    const first = await replayed("en");
    const second = await replayed("en");

    expect(second.stream.body).toBe(first.stream.body);
  });

  it("keeps the proposal waiting: an answer is refused and nothing is saved", async () => {
    const { sessionId, stream } = await replayed("de");

    const interaction = factsOf(stream.body).find(
      ({ type }) => type === "interaction.opened"
    );

    const { interactionId } = z
      .object({ interactionId: z.string() })
      .parse(interaction?.data);

    const accepted = await request(`/arnold/eve/v1/session/${sessionId}`, {
      body: JSON.stringify({
        answers: [{ interactionId, optionId: "approve" }],
        clientContext: { cards: CARDS, language: "de" },
      }),
      method: "POST",
    });

    expect(accepted.status).toBe(409);
    expect(unexpected()).toEqual([
      `POST /arnold/eve/v1/session/${sessionId} 409`,
    ]);
    expect(backend.plans).toEqual([]);

    const read = await streamOf(sessionId);
    const after = factsOf(read.body).map(({ type }) => type);

    expect(after).not.toContain("call.started");
    expect(after.at(-1)).toBe("delivery.settled");
  });

  it("answers nothing of the warmup Conversation picked before it", async () => {
    const warmup = contentOf(WARMUP, "en");
    ({ content } = warmup);
    server.pickScene(WARMUP, { appLanguage: "en", folder: warmup.folder });

    const { userMessage: warmupMessage } = z
      .object({ conversation: z.object({ userMessage: z.string() }) })
      .parse(warmup.content).conversation;

    const warmed = await sendMessage(warmupMessage, "en");
    const warmupSession = String(warmed.headers["x-eve-session-id"]);

    expect(warmed.status).toBe(202);

    // The proposal's launch: the warmup's session ended with its Scene, and
    // its request isn't this Conversation's.
    pick("en");

    const stale = await streamOf(warmupSession);
    const again = await sendMessage(warmupMessage, "en");

    expect([stale.status, again.status]).toEqual([409, 409]);
    expect(unexpected()).toEqual([
      `GET /arnold/eve/v1/session/${warmupSession}/stream 409`,
      "POST /arnold/eve/v1/session 409",
    ]);

    const { stream } = await replayed("en");

    expect(stream.body).not.toContain(warmupMessage);
    expect(
      factsOf(stream.body).filter(({ type }) => type === "call.requested")
    ).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({
          capability: { kind: "tool", name: "propose_plan" },
        }),
      }),
    ]);
  });

  describe("refuses to start", () => {
    /**
     * The English content with `change` made to a copy of it: a Plan the
     * proposal no longer matches, or a proposal no longer waiting.
     */
    const changed = (
      change: (copy: ArnoldPlanProposalContent) => void
    ): ArnoldPlanProposalContent => {
      // SAFETY: a deep copy of the content the Scene reads, to be broken.
      const copy = structuredClone(
        contentOf(SCENE, "en").content
      ) as ArnoldPlanProposalContent;

      change(copy);

      return copy;
    };

    it.each([
      {
        case: "a set target other than the Plan's",
        change: (copy: ArnoldPlanProposalContent) => {
          const set = copy.plan.routines[1]?.exercises[0]?.sets[0];

          if (set) {
            set.weight_recommended = 1;
          }
        },
        message: "isn't the shared Plan in en: Routine 2",
      },
      {
        case: "another schedule",
        change: (copy: ArnoldPlanProposalContent) => {
          copy.plan.frequency = 3;
        },
        message: "isn't the shared Plan in en: its frequency",
      },
      {
        case: "the Routines in another order",
        change: (copy: ArnoldPlanProposalContent) => {
          copy.plan.routines.reverse();
        },
        message:
          "isn't the shared Plan in en: Routine 1, Routine 2, Routine 3, Routine 4",
      },
      {
        case: "a Plan in another unit than the region's",
        change: (copy: ArnoldPlanProposalContent) => {
          copy.units.weight = "kg";
        },
        message: "isn't the shared Plan in en: its unit",
      },
      {
        case: "a proposal already answered (a saved Plan)",
        change: (copy: ArnoldPlanProposalContent) => {
          const [call] = copy.conversation.toolCalls;

          if (call) {
            call.output = { changes: {}, plan_id: "saved" };
          }
        },
        message: "needs one Plan Proposal waiting for an answer",
      },
    ])("on $case", ({ change, message }) => {
      content = changed(change);

      expect(() =>
        server.pickScene(SCENE, { appLanguage: "en", folder: "en-US" })
      ).toThrow(message);
    });

    it("without the first Routine's Exercises in the Library snapshot", async () => {
      await server.close();
      server = await startFixtureServer({
        inputs: {
          content: () => content,
          library: {
            bundle: { exercises: [], version: 2 },
            lookup: () => null,
            manifest: { firstPages: {} },
          },
        },
        port: 0,
        scenes: captureScenes,
        serveMedia,
      });

      expect(() => pick("en")).toThrow("the Library snapshot has no en name");
    });
  });
});
