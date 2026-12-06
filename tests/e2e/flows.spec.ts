import fs from "node:fs";
import { expect, test } from "@playwright/test";
import { statePath } from "./state-path";

type BrowserState = {
  email: string;
  password: string;
  tag: string;
  jobTitle: string;
  decoyTitle: string;
};

function readState(): BrowserState {
  return JSON.parse(fs.readFileSync(statePath, "utf8")) as BrowserState;
}

test("site search shows the matching job and hides the decoy", async ({ page }) => {
  const state = readState();
  await page.goto(`/en/search?q=${encodeURIComponent(state.tag)}`);
  await expect(page.getByRole("link", { name: state.jobTitle })).toBeVisible();
  await expect(page.getByText(state.decoyTitle)).toHaveCount(0);
});

test("signed-in job search filters by the role keyword", async ({ page }) => {
  test.setTimeout(120_000);
  const state = readState();
  await page.goto("/en/sign-in");
  await page.getByLabel("Email").fill(state.email);
  await page.getByLabel("Password").fill(state.password);
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.includes("sign-in"));

  await page.goto("/en/jobs", { waitUntil: "domcontentloaded" });
  const results = page.locator("aside").last();
  await expect(results.getByRole("button", { name: state.jobTitle })).toBeVisible();
  const field = page
    .locator("aside:visible")
    .getByPlaceholder("e.g. accountant, dishwasher");
  const filtered = page.waitForResponse(
    (response) =>
      response.url().includes("/api/jobs") &&
      response.url().includes(`field=${state.tag}`)
  );
  await field.click();
  await field.pressSequentially(state.tag, { delay: 20 });
  await filtered;
  await expect(results.getByRole("button", { name: state.jobTitle })).toBeVisible();
  await expect(results.getByText(state.decoyTitle)).toHaveCount(0);
});

test("sign-in rejects a wrong password", async ({ page }) => {
  const state = readState();
  await page.goto("/en/sign-in");
  await page.getByLabel("Email").fill(state.email);
  await page.getByLabel("Password").fill("wrong-password");
  await page.locator("form").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid email or password")).toBeVisible();
});
