// The built site in a real browser (FIT-1427): it opens at all. What it stores
// and sends is in the specs next to this one.
import { expect } from "playwright/test";

import { test } from "./visitor.mts";

test("a page opens and shows its content", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle(/Fitme/u);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
});
