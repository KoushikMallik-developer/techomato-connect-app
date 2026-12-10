import { expect, test, type Browser } from "@playwright/test";

async function user(browser: Browser, who: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto("/#/signin");
  await page.getByLabel("Email").fill(`${who}@techomato.com`);
  await page.getByLabel("Password").fill("right-pass");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
  return { context, page };
}

test("a DM video call rings, both people see each other, and a shared screen shows up", async ({ browser }) => {
  const ana = await user(browser, "ana");
  const ben = await user(browser, "ben");
  await ana.page.keyboard.press("Control+k");
  await ana.page.keyboard.type("Ben");
  await ana.page.keyboard.press("Enter");
  await expect(ana.page.getByLabel("Message Ben")).toBeVisible();

  await ana.page.getByRole("button", { name: "Video call" }).click();
  const anaHuddle = ana.page.getByRole("complementary", { name: "Huddle" });
  await expect(anaHuddle).toBeVisible();

  const ring = ben.page.getByRole("dialog", { name: "Ana is calling" });
  await expect(ring).toBeVisible({ timeout: 10_000 });
  await ring.getByRole("button", { name: "Join" }).click();
  const benHuddle = ben.page.getByRole("complementary", { name: "Huddle" });
  await expect(benHuddle.locator("figure.tile")).toHaveCount(2, { timeout: 20_000 });
  await expect(anaHuddle.locator("figure.tile")).toHaveCount(2, { timeout: 20_000 });
  // ana's fake camera is on: ben sees her video
  await expect(benHuddle.getByRole("figure", { name: "Ana" }).locator("video")).toBeVisible({ timeout: 20_000 });

  await anaHuddle.getByRole("button", { name: "Share screen" }).click();
  await expect(benHuddle.getByRole("figure", { name: "Ana's screen" })).toBeVisible({ timeout: 20_000 });

  // the sidebar shows the huddle; leaving empties it
  await expect(ben.page.getByRole("img", { name: /huddle with 2/ })).toBeVisible();
  await anaHuddle.getByRole("button", { name: "Leave" }).click();
  await benHuddle.getByRole("button", { name: "Leave" }).click();
  await expect(ben.page.getByRole("img", { name: /huddle with/ })).toHaveCount(0, { timeout: 10_000 });
  await ana.context.close();
  await ben.context.close();
});
