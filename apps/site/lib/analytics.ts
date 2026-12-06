import { posthog } from "posthog-js";

/** Where on the site an App Store link sits, sent as `location`. */
export type AppStoreLinkLocation =
  | "download_cta"
  | "footer"
  | "header"
  | "home_hero"
  | "mobile_menu"
  | "page_hero";

/**
 * The site's tracking plan: every event it sends, with exactly its
 * properties. Never a personal detail: PostHog adds the page itself
 * (`$pathname`) to every event.
 */
interface SiteEvents {
  "App Store Clicked": { location: AppStoreLinkLocation };
}

type SiteEventName = keyof SiteEvents;

/**
 * The one way the site sends a product analytics event. It does nothing
 * until `instrumentation-client.ts` has started PostHog, which only a
 * production deployment with a key does. Sent at once rather than batched,
 * so an event fired as the visitor leaves the page isn't lost; it never waits
 * for the answer, so a link it fires from navigates straight away.
 */
const sendSiteEvent = <Name extends SiteEventName>(
  name: Name,
  properties: SiteEvents[Name]
) => {
  posthog.capture(name, properties, { send_instantly: true });
};

export { sendSiteEvent };
