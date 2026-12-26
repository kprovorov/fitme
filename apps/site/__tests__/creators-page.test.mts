// The creators page (FIT-1219, ADR 0032): what the program is and an Apply
// button to WinWinKit's hosted form. It says what the rules say and nothing
// more, every Apply link sends `Creator Apply Clicked`, and anyone can find it
// (FIT-1226): it's in the footer, the sitemap and llms.txt, while the pages
// for a Creator's followers stay out of all three.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const siteDir = path.join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(siteDir, file), "utf-8");

const flatten = (text: string) =>
  text.replaceAll(/\s+/gu, " ").replaceAll("’", "'");

const pagePath = path.join("app", "creators", "page.tsx");
const applyPath = path.join("components", "creators", "apply-link.tsx");
const termsPath = path.join("app", "creators", "terms", "page.mdx");

const page = read(pagePath);
const prose = flatten(page);
const terms = flatten(read(termsPath));

const sourceFiles = (dir: string): string[] =>
  readdirSync(path.join(siteDir, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const file = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        return sourceFiles(file);
      }

      return /\.(?:tsx?|mdx?)$/u.test(entry.name) ? [file] : [];
    }
  );

const siteFiles = ["app", "components", "lib", "blog"].flatMap(sourceFiles);

void test("the page says what the program is", () => {
  for (const claim of [
    /earn 20% of every payment/iu,
    /for as long as the customer keeps paying/u,
    /\$99\.99 annual subscription/u,
    /earns you\b[^.]*\$20/u,
    /every year it renews/u,
    /first month of Fitme Pro free on the annual plan/u,
    // Apple gives an introductory offer once (ADR 0032)
    /haven't had a free trial of it before/u,
    /Apply/u,
    /your code and your page/u,
    /every month once your balance reaches \$20/u,
    /Stripe, Wise or PayPal/u,
    /real public profile/iu,
    /fitness or health content/iu,
    /no minimum audience/iu,
    /Applying means you accept/u,
  ]) {
    assert.match(prose, claim);
  }
});

void test("its numbers are the rules page's", () => {
  for (const shared of [
    /20%/u,
    /\$20\b/u,
    /Stripe, Wise or PayPal/u,
    /never paid for Fitme Pro/u,
  ]) {
    assert.match(prose, shared);
    assert.match(terms, shared);
  }
});

void test("it promises no free Fitme Pro and no earnings", () => {
  assert.doesNotMatch(prose, /free (?:Fitme )?Pro/iu);
  assert.doesNotMatch(prose, /guarantee/iu);
  assert.doesNotMatch(prose, /(?:per|a) month on average|passive income/iu);
});

void test("Apply sits beside the rules", () => {
  const applies = [...page.matchAll(/<CreatorApplyLink\b[^>]*>/gu)];

  assert.ok(applies.length > 0, "the page has no Apply button");
  assert.match(page, /href="\/creators\/terms"/u);
});

void test("only CreatorApplyLink links to the form, and sends the event", () => {
  // Any link to WinWinKit's hosted pages, the form's host included
  assert.deepEqual(
    siteFiles.filter((file) => /\bwwk\.link\b/u.test(read(file))),
    [path.join("lib", "creators.ts")]
  );
  assert.match(
    read(path.join("lib", "creators.ts")),
    /creatorApplyUrl = "https:\/\/fitme\.wwk\.link\/affiliate-form";/u
  );
  assert.deepEqual(
    siteFiles.filter((file) => /\bcreatorApplyUrl\b/u.test(read(file))),
    [applyPath, path.join("lib", "creators.ts")].toSorted()
  );
  assert.match(read(applyPath), /sendSiteEvent\("Creator Apply Clicked"/u);
});

void test("the event names where Apply sits and nothing about the visitor", () => {
  const plan = read(path.join("lib", "analytics.ts"));

  assert.match(
    plan,
    /"Creator Apply Clicked": \{ location: CreatorApplyLocation \}/u
  );

  const union = /type CreatorApplyLocation =([^;]+);/u.exec(plan)?.[1] ?? "";

  const locations = [...union.matchAll(/"([a-z_]+)"/gu)]
    .map(([, location]) => location)
    .toSorted();

  const used = [
    ...page.matchAll(/<CreatorApplyLink\b[^>]*\blocation="([a-z_]+)"/gu),
  ]
    .map(([, location]) => location)
    .toSorted();

  assert.deepEqual(locations, [...new Set(used)].toSorted());
});

void test("the footer links to it on every page", () => {
  const footerLinks =
    /export const footerLinks = \[([\s\S]*?)\];/u.exec(
      read(path.join("lib", "site.ts"))
    )?.[1] ?? "";

  assert.match(footerLinks, /href: "\/creators"/u);
  assert.match(
    read(path.join("components", "footer.tsx")),
    /footerLinks\.map\(/u
  );
  assert.match(read(path.join("app", "layout.tsx")), /<Footer \/>/u);
});

void test("the sitemap has it and the rules, not the followers' pages", () => {
  const sitemap = read(path.join("app", "sitemap.ts"));

  assert.match(sitemap, /path: "\/creators"/u);
  assert.match(sitemap, /path: "\/creators\/terms"/u);
  assert.doesNotMatch(sitemap, /\/with\b/u);
});

void test("llms.txt has it and the rules, not the followers' pages", () => {
  const llms = read(path.join("public", "llms.txt"));

  assert.match(llms, /\]\(\/creators\):/u);
  assert.match(llms, /\]\(\/creators\/terms\):/u);
  assert.doesNotMatch(llms, /\/with\b/u);
});
