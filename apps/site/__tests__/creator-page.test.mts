// A Creator's page for their followers, `/with/<code>` (FIT-1221, ADR 0032):
// the Creator read from the Public API in any case, the plain download page
// for anything else, what a phone, a computer and Android get, and a page
// that stays out of search engines.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  deviceOf,
  findCreator,
  normalizeCreatorCode,
  pageActionsFor,
  pageUrlOf,
} from "../lib/creator-page.ts";
import type { CreatorFetch } from "../lib/creator-page.ts";

const siteDir = path.join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(siteDir, file), "utf-8");

const apiUrl = "https://api.example.test";

/** A stand-in Public API knowing one Creator, recording every request. */
const fakeApi = (
  answer: (url: string) => Promise<Response> | Response = (url) =>
    url.endsWith("/v1/creators/MIKE")
      ? Response.json({
          data: {
            code: "MIKE",
            name: "Mike",
            photo_url: "https://example.test/mike.png",
          },
        })
      : Response.json(
          { error: { code: "not_found", message: "No Creator has this code" } },
          { status: 404 }
        )
) => {
  const requests: { init: Parameters<CreatorFetch>[1]; url: string }[] = [];

  const fetch: CreatorFetch = async (url, init) => {
    requests.push({ init, url });

    return await answer(url);
  };

  return { fetch, requests };
};

const mike = {
  code: "MIKE",
  name: "Mike",
  photoUrl: "https://example.test/mike.png",
};

void test("a Creator's code shows the Creator, in any case", async () => {
  const api = fakeApi();

  const found = await Promise.all(
    ["mike", "MIKE", "Mike", "%20mike%20"].map((code) =>
      findCreator(code, { apiUrl, fetch: api.fetch })
    )
  );

  assert.deepEqual(found, [mike, mike, mike, mike]);
  // Every case asks for the same code, so they share one cached answer
  assert.deepEqual(
    [...new Set(api.requests.map(({ url }) => url))],
    [`${apiUrl}/v1/creators/MIKE`]
  );
  assert.equal(api.requests[0]?.init.next?.revalidate, 300);
});

void test("a Creator without a photo has none", async () => {
  const found = await Promise.all(
    [null, "", "http://example.test/mike.png", "data:x"].map((photo) =>
      findCreator("mike", {
        apiUrl,
        fetch: fakeApi(() =>
          Response.json({
            data: { code: "MIKE", name: "Mike", photo_url: photo },
          })
        ).fetch,
      })
    )
  );

  for (const creator of found) {
    assert.deepEqual(creator, { ...mike, photoUrl: null });
  }
});

void test("an unknown or switched-off code shows no Creator", async () => {
  const api = fakeApi();

  assert.equal(await findCreator("nobody", { apiUrl, fetch: api.fetch }), null);
  assert.equal(api.requests.length, 1);
});

void test("something that can't be a code asks no one", async () => {
  const api = fakeApi();
  const codes = ["abc", "toolongcode123", "mi ke", "mi-ke", "%E0%A4%A"];

  for (const code of codes) {
    assert.equal(normalizeCreatorCode(code), null);
  }

  const found = await Promise.all(
    codes.map((code) => findCreator(code, { apiUrl, fetch: api.fetch }))
  );

  assert.deepEqual(
    found,
    codes.map(() => null)
  );
  assert.equal(api.requests.length, 0);
});

void test("the API failing or answering something else shows no Creator", async () => {
  const answers: (() => Promise<Response> | Response)[] = [
    () =>
      Response.json(
        { error: { code: "creator_codes_unavailable", message: "Try again" } },
        { status: 503 }
      ),
    () => Promise.reject(new TypeError("fetch failed")),
    () => new Response("<html>not the API</html>", { status: 200 }),
    () => Response.json({ data: { code: "MIKE" } }),
    () => Response.json({ data: { code: "MIKE", name: " ", photo_url: null } }),
  ];

  const found = await Promise.all(
    answers.map((answer) =>
      findCreator("mike", { apiUrl, fetch: fakeApi(answer).fetch })
    )
  );

  assert.deepEqual(
    found,
    answers.map(() => null)
  );
});

void test("an API that doesn't answer in time shows no Creator", async () => {
  // Answers only by failing once the page stops waiting
  const hanging: CreatorFetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () =>
        reject(new Error("The page stopped waiting"))
      );
    });

  assert.equal(
    await findCreator("mike", { apiUrl, fetch: hanging, timeoutMs: 10 }),
    null
  );
});

void test("without the API's address no one is asked", async () => {
  const api = fakeApi();

  const found = await Promise.all(
    [undefined, "", "  "].map((url) =>
      findCreator("mike", { apiUrl: url, fetch: api.fetch })
    )
  );

  assert.deepEqual(found, [null, null, null]);
  assert.equal(api.requests.length, 0);
});

void test("a trailing slash on the API's address is dropped", async () => {
  const api = fakeApi();

  await findCreator("mike", { apiUrl: `${apiUrl}/`, fetch: api.fetch });

  assert.equal(api.requests[0]?.url, `${apiUrl}/v1/creators/MIKE`);
});

const agents = {
  androidChrome:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidInstagram:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 360.0.0.30.109 Android",
  ipad: "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.30.109 (iPhone16,2; iOS 18_2; en_US)",
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  iphoneTikTok:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.5.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
  windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

void test("an iPhone, inside Instagram and TikTok too, gets the App Store", () => {
  for (const agent of [
    agents.iphoneSafari,
    agents.iphoneInstagram,
    agents.iphoneTikTok,
    agents.ipad,
  ]) {
    assert.equal(deviceOf(agent), "iphone");
    assert.deepEqual(pageActionsFor(deviceOf(agent)), {
      appStore: true,
      iphoneOnly: false,
      qrCode: false,
    });
  }
});

void test("a computer gets the App Store and a QR code to its phone", () => {
  for (const agent of [agents.mac, agents.windows, "", undefined]) {
    assert.equal(deviceOf(agent), "computer");
    assert.deepEqual(pageActionsFor(deviceOf(agent)), {
      appStore: true,
      iphoneOnly: false,
      qrCode: true,
    });
  }
});

void test("Android is told Fitme is only on iPhone, in place of the App Store", () => {
  for (const agent of [agents.androidChrome, agents.androidInstagram]) {
    assert.equal(deviceOf(agent), "android");
    assert.deepEqual(pageActionsFor(deviceOf(agent)), {
      appStore: false,
      iphoneOnly: true,
      qrCode: false,
    });
  }
});

void test("the QR code opens the same page on the host it was asked on", () => {
  const fallback = "https://fitmeproject.com";

  assert.equal(
    pageUrlOf("/with/MIKE", {
      fallback,
      host: "fitme-site.vercel.app",
      proto: "https",
    }),
    "https://fitme-site.vercel.app/with/MIKE"
  );
  assert.equal(
    pageUrlOf("/with/MIKE", {
      fallback,
      host: "localhost:3001",
      proto: "http",
    }),
    "http://localhost:3001/with/MIKE"
  );

  for (const host of [null, "fitmeproject.com, edge.internal", "a b:99999"]) {
    assert.equal(
      pageUrlOf("/with/MIKE", { fallback, host, proto: "https" }),
      "https://fitmeproject.com/with/MIKE"
    );
  }
});

const pagePath = path.join("app", "with", "[code]", "page.tsx");

void test("the page's App Store button is the site's one App Store link", () => {
  const page = read(pagePath);

  assert.match(page, /<AppStoreBadge\b[^>]*\blocation="creator_page"/u);
  assert.doesNotMatch(page, /apps\.apple\.com|appStore(?:Link)?Url/u);
});

void test("copying the code sends an event with the code", () => {
  const plan = read(path.join("lib", "analytics.ts"));

  assert.match(plan, /"Creator Code Copied": \{ code: string \}/u);
  assert.match(
    read(path.join("components", "creators", "code-copy.tsx")),
    /sendSiteEvent\("Creator Code Copied", \{ code \}\)/u
  );
});

void test("the page isn't indexed and isn't in the sitemap", () => {
  const page = read(pagePath);

  assert.match(page, /robots: \{ follow: false, index: false \}/u);
  assert.match(
    read("next.config.ts"),
    /key: "X-Robots-Tag", value: "noindex, nofollow"[^}]*\}\],\s*source: "\/with\/:path\*"/u
  );
  assert.doesNotMatch(read(path.join("app", "sitemap.ts")), /\/with\b/u);
});

void test("shared in a chat, its preview names the Creator", () => {
  const page = read(pagePath);

  assert.match(page, /openGraph: \{[^}]*title: shareTitle/u);
  assert.match(page, /twitter: \{[^}]*title: shareTitle/u);
  // With the site's image, which overriding the root layout's would drop
  assert.match(page, /images: "\/opengraph-image\.png"/u);
  assert.match(page, /images: "\/twitter-image\.png"/u);
  assert.match(page, /`\$\{creator\.name\} sent you to Fitme`/u);
});
