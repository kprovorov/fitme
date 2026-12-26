// The rules for Creators (FIT-1214, ADR 0032): the page says what the program
// decided. creators-page.test.mts holds where it can be found.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const siteDir = path.join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(siteDir, file), "utf-8");

const pagePath = path.join("app", "creators", "terms", "page.mdx");
const page = read(pagePath);
const prose = page.replaceAll(/\s+/gu, " ").replaceAll("’", "'");

void test("the page states the program's terms", () => {
  for (const term of [
    /20% of the full price/u,
    /keeps paying on the same Fitme account/u,
    /free trial earns nothing until/u,
    /never paid for Fitme Pro/u,
    /first one they enter is final/u,
    /refunded, your share of it is taken back/u,
    /deletes their Fitme account/u,
    /WinWinKit/u,
    /\$20/u,
    /14 days/u,
    /Stripe, Wise or PayPal/u,
    /Fitme confirms each payout/u,
    /Taxes on your earnings are yours/u,
    /applies only to customers who enter your code after the change/u,
    /close the program, you keep earning/u,
    /Using your own code/u,
    /coupon or deal sites/u,
    /ads on the name Fitme/u,
    /Fake reviews/u,
    /Spam/u,
    /health or weight-loss/u,
    /earn money when people use it/u,
    /Fitme approves each Creator/u,
    /code then stops working and your earnings stop/u,
    /supportEmail/u,
  ]) {
    assert.match(prose, term);
  }
});

void test("the page promises no free Fitme Pro and no minimum earnings", () => {
  assert.doesNotMatch(prose, /free (?:Fitme )?Pro/iu);
  assert.doesNotMatch(prose, /guarantee/iu);
});

void test("the page says when it was last changed", () => {
  assert.match(page, /updated="Last updated: \d{1,2} \w+ \d{4}"/u);
});
