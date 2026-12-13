/**
 * `posthog-react-native` in the capture build (`metro/capture.mjs`): the
 * capture build is made with no analytics key, so `~/lib/analytics` never
 * builds a client; one that does fails, rather than sending a capture's taps
 * to PostHog.
 */
// A function expression, not an arrow: `new PostHog(…)` must reach the throw.
export const PostHog = function PostHog(): never {
  throw new Error("Analytics isn't available in the capture build");
};
