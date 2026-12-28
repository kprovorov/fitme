import { test as base } from "playwright/test";
import type { Page } from "playwright/test";
import { z } from "zod";

import { POSTHOG_PATH, startFront } from "./front.mts";
import type { CaughtRequest } from "./front.mts";

const EventSchema = z.object({
  event: z.string(),
  properties: z.record(z.string(), z.unknown()).default({}),
});

/** What PostHog posts: a batch, a list, or one event or recording. */
const BodySchema = z.union([
  z.object({ batch: z.array(EventSchema) }).transform(({ batch }) => batch),
  z.array(EventSchema),
  EventSchema.transform((event) => [event]),
]);

type PostHogEvent = z.infer<typeof EventSchema>;

const isPostHogs = ({ url }: CaughtRequest) =>
  url.pathname.startsWith(POSTHOG_PATH);

/** PostHog fetching its own config and scripts, which tells it nothing. */
const isPostHogSetup = ({ method, url }: CaughtRequest) =>
  method === "GET" &&
  (url.pathname.startsWith(`${POSTHOG_PATH}array/`) ||
    url.pathname.startsWith(`${POSTHOG_PATH}static/`));

/** A request that can't be read still counts, under its method and path. */
const eventsIn = ({ body, method, url }: CaughtRequest): PostHogEvent[] => {
  const unreadable = [
    { event: `${method} ${url.pathname}`, properties: { body } },
  ];

  try {
    return BodySchema.safeParse(JSON.parse(body)).data ?? unreadable;
  } catch {
    return unreadable;
  }
};

/** What a browser already holds when a Visitor arrives. */
interface Stored {
  cookies?: Record<string, string>;
  localStorage?: Record<string, string>;
}

/**
 * A Visitor whose browser holds nothing yet. Each test gets a new one, on an
 * origin of its own; `page` is their first tab.
 */
interface Visitor {
  /**
   * Opens a page in this tab and waits until PostHog has started there and
   * the page asks for nothing more.
   */
  open: (page: Page, address: string) => Promise<void>;
  /** The same in another tab of the same browser. */
  openTab: (address: string) => Promise<Page>;
  /** The events and recordings (`$snapshot`) sent to PostHog so far. */
  postHogEvents: () => PostHogEvent[];
  /**
   * Every request caught so far on its way to an outside service, PostHog's
   * config and scripts included. None of them got there. One thing is stopped
   * but not listed: a beacon to a host other than PostHog's, sent as a page is
   * left.
   */
  requests: readonly CaughtRequest[];
  /**
   * Replaces what the browser holds. Before the first page opens: it's written
   * once, so the site can change or delete it afterwards.
   */
  store: (stored: Stored) => Promise<void>;
}

interface Fixtures {
  /**
   * Whether our own cookie banner is on, as it isn't on the live site yet
   * (`lib/cookie-banner-flag.ts`): `test.use({ cookieBanner: true })`.
   */
  cookieBanner: boolean;
  /** The site's address for this test, and what was caught there. */
  front: { caught: CaughtRequest[]; origin: string };
  visitor: Visitor;
}

const open = async (page: Page, address: string) => {
  // The quiet network is the point here: PostHog's config, and any script
  // it starts from it (the recorder too), have landed
  await Promise.all([
    page.waitForResponse((response) =>
      new URL(response.url()).pathname.startsWith(`${POSTHOG_PATH}array/`)
    ),
    page.goto(address, { waitUntil: "networkidle" }),
  ]);
};

const test = base.extend<Fixtures>({
  baseURL: async ({ front }, provide) => {
    await provide(front.origin);
  },
  context: async ({ context, cookieBanner, front }, provide) => {
    if (cookieBanner) {
      await context.addInitScript(() => {
        window.fitmeCookieBanner = true;
      });
    }

    // PostHog drops every event from a browser that looks automated, so
    // "nothing was sent" would hold whatever the site does. The device's user
    // agent (playwright.config.ts) hides the rest.
    await context.addInitScript(() => {
      Object.defineProperties(Navigator.prototype, {
        userAgentData: { get: () => undefined },
        webdriver: { get: () => false },
      });
    });
    await context.route(
      (url) => url.origin !== front.origin,
      async (route) => {
        const request = route.request();
        front.caught.push({
          body: request.postData() ?? "",
          method: request.method(),
          url: new URL(request.url()),
        });
        await route.fulfill({ body: "", contentType: "text/javascript" });
      }
    );
    await provide(context);
  },
  cookieBanner: [false, { option: true }],
  // oxlint-disable-next-line eslint/no-empty-pattern -- Playwright reads a fixture's dependencies from this pattern.
  front: async ({}, provide) => {
    const caught: CaughtRequest[] = [];

    const { close, origin } = await startFront((request) =>
      caught.push(request)
    );

    await provide({ caught, origin });
    close();
  },
  visitor: async ({ context, front: { caught, origin } }, provide) => {
    await provide({
      open,
      openTab: async (address) => {
        const page = await context.newPage();
        await open(page, address);

        return page;
      },
      postHogEvents: () =>
        caught.flatMap((request) =>
          isPostHogs(request) && !isPostHogSetup(request)
            ? eventsIn(request)
            : []
        ),
      requests: caught,
      store: async ({ cookies = {}, localStorage = {} }) => {
        await context.setStorageState({
          cookies: [],
          origins: [
            {
              localStorage: Object.entries(localStorage).map(
                ([name, value]) => ({ name, value })
              ),
              origin,
            },
          ],
        });
        await context.addCookies(
          Object.entries(cookies).map(([name, value]) => ({
            name,
            url: origin,
            value,
          }))
        );
      },
    });
  },
});

export type { Visitor };

export { test };
