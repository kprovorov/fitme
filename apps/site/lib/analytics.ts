import { posthog } from "posthog-js";

/** Where on the site an App Store link sits, sent as `location`. */
export type AppStoreLinkLocation =
  | "creator_page"
  | "download_cta"
  | "footer"
  | "header"
  | "home_hero"
  | "mobile_menu"
  | "page_hero";

/** Where on the creators page an Apply button sits, sent as `location`. */
export type CreatorApplyLocation = "closing_cta" | "page_hero";

/** An MCP page setup tab, by its id, sent as `client`. */
export type McpSetupClient =
  | "chatgpt"
  | "claude"
  | "claude-code"
  | "codex"
  | "cursor"
  | "other";

/**
 * Which snippet an MCP page copy button copied, sent as `block`: a fixed id,
 * never the copied text.
 */
export type McpCodeBlock =
  | "cli_command"
  | "config_json"
  | "server_url"
  | "tool_flow";

/**
 * The site's tracking plan: every event it sends, with exactly its
 * properties. Never a personal detail: PostHog adds the page itself
 * (`$pathname`) to every event.
 */
interface SiteEvents {
  "App Store Clicked": { location: AppStoreLinkLocation };
  "Creator Apply Clicked": { location: CreatorApplyLocation };
  /**
   * The Creator code a follower copied on a Creator's page, in capitals: a
   * Creator's public code, never anything about the visitor.
   */
  "Creator Code Copied": { code: string };
  /** `client` is the setup tab the snippet sits under, left out for none. */
  "MCP Setup Code Copied": { block: McpCodeBlock; client?: McpSetupClient };
  "MCP Setup Client Selected": { client: McpSetupClient };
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
