// The privacy policy names every tool fitmeproject.com loads (FIT-1064): a
// tool added to the site's layout, its GTM loader, its browser instrumentation
// or what starts PostHog fails this until the policy describes it. The policy
// also says what each Cookie choice does (ADR 0037) and offers the way to
// change it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const siteDir = path.join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(siteDir, file), "utf-8");

const page = read(path.join("app", "privacy", "page.mdx"));

const prose = (text: string) => text.replaceAll(/\s+/gu, " ");

/** The policy's text from one of its headings up to a later one. */
const between = (heading: string, nextHeading: string) => {
  const start = page.indexOf(`\n${heading}\n`);
  const end = page.indexOf(`\n${nextHeading}\n`);

  assert.ok(start !== -1, `the policy has no "${heading}"`);
  assert.ok(end > start, `the policy has no "${nextHeading}" after it`);

  return page.slice(start, end);
};

// The website's own section: the app's sections name PostHog and Sentry too
const policy = between(
  "#### The Fitme website",
  "### Use of Your Personal Data"
);

const loaded = [
  path.join("app", "layout.tsx"),
  path.join("components", "tag-manager.tsx"),
  "instrumentation-client.ts",
  path.join("lib", "posthog-cookie-choice.ts"),
]
  .map(read)
  .join("\n");

/** Each tool the site can load, by the import that loads it, and its name. */
const TOOLS = [
  { importedFrom: "posthog-js", name: "PostHog" },
  { importedFrom: "@sentry/nextjs", name: "Sentry" },
  { importedFrom: "@vercel/speed-insights", name: "Vercel Speed Insights" },
  { importedFrom: "@next/third-parties/google", name: "Google Tag Manager" },
];

void test("the policy names every tool the site loads", () => {
  for (const { importedFrom, name } of TOOLS) {
    // A tool that's gone, or loaded from another file, needs a change here too
    assert.ok(
      loaded.includes(`from "${importedFrom}`),
      `${name} isn't loaded where this test looks`
    );
    assert.ok(policy.includes(name), `the policy doesn't name ${name}`);
  }
});

void test("nothing in the policy names the consent service the site left", () => {
  assert.doesNotMatch(page, /Cookiebot|Usercentrics/iu);
});

const website = prose(policy);

void test("the policy says Google Tag Manager loads only after Accept", () => {
  assert.match(
    website,
    /loads Google Tag Manager, from Google, only after You accept/u
  );
});

void test("the policy says what a rejection stores and what's still counted", () => {
  assert.match(website, /stores Your refusal and its time/u);
  assert.match(
    website,
    /still counts page views, clicks and how fast pages load, without cookies/u
  );
  assert.match(website, /no recording and no heatmaps/u);
});

void test("the policy says how long a Cookie choice and PostHog's cookie last", () => {
  assert.match(website, /Your answer lasts 12 months/u);
  assert.match(website, /PostHog's cookie lasts 365 days/u);
});

void test("the policy says how consent is recorded", () => {
  assert.match(
    website,
    /When You accept, PostHog records it, with the date and the version of the banner/u
  );
});

void test("the policy says a rejection is enough to withdraw", () => {
  assert.match(website, /deletes PostHog's cookie and identifier/u);
  assert.doesNotMatch(website, /clear (?:this|the) site's cookies/iu);
});

void test("the policy offers the way to change the Cookie choice", () => {
  assert.match(policy, /<CookieSettingsButton\b/u);
});

// Withdrawing has to be as easy as accepting, so it's within reach on every page
void test("every page's footer offers the way to change the Cookie choice", () => {
  assert.match(
    read(path.join("components", "footer.tsx")),
    /<CookieSettingsLink\b/u
  );
  assert.match(read(path.join("app", "layout.tsx")), /<Footer\b/u);
});

// The mobile app sends RevenueCat the User's account identifier, email and
// name (`components/auth-sync.tsx`), and account deletion deletes that
// customer (`apps/webhooks/src/revenuecat.ts`, FIT-1208): the policy says so
// wherever it names RevenueCat (FIT-1209).
const subscriptions = between(
  "#### Subscriptions",
  "#### Promo codes and Creators"
);

void test("the policy says what RevenueCat gets and why", () => {
  const text = prose(subscriptions);
  assert.match(text, /RevenueCat/u);
  assert.match(text, /account identifier, email address and name/u);
  assert.match(text, /recognise You/u);
});

void test("the policy says account deletion deletes the RevenueCat customer", () => {
  assert.match(
    prose(subscriptions),
    /When You delete Your Account, RevenueCat deletes/u
  );
});

void test("no sentence says RevenueCat gets the account identifier alone", () => {
  assert.ok(
    !prose(page).includes(
      "processes Your account identifier to check Your subscription"
    ),
    "the transfer section says RevenueCat gets the account identifier alone"
  );
});

// RevenueCat is connected to WinWinKit directly and can't filter by customer,
// so WinWinKit gets every customer's purchases, email and name; the Public API
// claims a promo code there under the User id (`apps/api/src/creator-codes.ts`),
// the code and the Creator's name go to the User's Clerk metadata, and account
// deletion deletes the User there (`apps/webhooks/src/winwinkit.ts`). The
// policy says all of it (FIT-1223).
const creatorCodes = between(
  "#### Promo codes and Creators",
  "#### Analytics and connection logs"
);

void test("the policy says what WinWinKit gets, why, and from whom", () => {
  const text = prose(creatorCodes);
  assert.match(text, /WinWinKit/u);
  assert.match(text, /pay the Creator/u);
  assert.match(
    text,
    /RevenueCat sends WinWinKit the purchases of everyone who buys or tries Fitme Pro, with their account identifier, email address and name, whether or not they used a promo code/u
  );
  assert.match(
    text,
    /When You enter a promo code, We send WinWinKit Your account identifier and the code/u
  );
  assert.match(text, /never who those people are/u);
  assert.match(text, /Creator's name are kept with Your account at Clerk/u);
});

void test("the policy says account deletion deletes the User at WinWinKit", () => {
  assert.match(
    prose(creatorCodes),
    /When You delete Your Account, We delete You at WinWinKit too/u
  );
});

void test("the policy says where WinWinKit is based and stores data", () => {
  const text = prose(creatorCodes);
  assert.match(text, /Denmark/u);
  assert.match(text, /stores this data in Ireland/u);

  const transfer = prose(
    between(
      "### Transfer of Your Personal Data",
      "### Delete Your Personal Data"
    )
  );

  assert.match(transfer, /WinWinKit, based in Denmark/u);
});

// The Profile holds the User's Training preferences beside the four answers
// about them, and any of those answers can be left out (ADR 0034, ADR 0035).
// Arnold builds Plans from them, Third-party apps read them with the Profile,
// and account deletion deletes them (FIT-1305).
const personalData = prose(
  between("#### Personal Data", "#### Connecting Fitme to ChatGPT")
);

const TRAINING_PREFERENCES = [
  "training goal",
  "experience level",
  "training days a week",
  "workout length",
  "where You train (at a gym or at home)",
];

void test("the policy lists the Training preferences with the profile", () => {
  for (const answer of TRAINING_PREFERENCES) {
    assert.ok(
      personalData.includes(answer),
      `the policy doesn't list ${answer}`
    );
  }
});

void test("the policy says every profile answer can be left out", () => {
  assert.match(
    personalData,
    /You can leave out any of these answers; only the measurement system is always set/u
  );
});

void test("nothing says the four answers about the User must be given", () => {
  assert.doesNotMatch(
    prose(page),
    /(must|required to) (give|provide|enter)[^.]*(age|gender|height|weight)/iu
  );
});

void test("the policy says Arnold builds plans from the profile", () => {
  const arnold = prose(
    between("#### Arnold, Fitme's AI", "**How Your photos are handled**")
  );

  assert.match(arnold, /training preferences/u);
  assert.match(arnold, /to build training plans for You/u);
});

void test("the policy says a connected service can read the profile with its training preferences", () => {
  assert.match(
    prose(
      between("#### Connecting Fitme to ChatGPT", "#### Arnold, Fitme's AI")
    ),
    /Your profile, including Your training preferences/u
  );
});

void test("the policy says account deletion deletes the profile", () => {
  assert.match(
    prose(
      between(
        "### Delete Your Personal Data",
        "### Disclosure of Your Personal Data"
      )
    ),
    /When You delete Your Account, Your profile, with every answer in it, including Your training preferences, is deleted/u
  );
});
