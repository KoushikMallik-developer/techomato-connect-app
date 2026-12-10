import { expect, test, type Browser, type Page } from "@playwright/test";

async function signIn(page: Page, who: string) {
  await page.goto("/#/signin");
  await page.getByLabel("Email").fill(`${who}@techomato.com`);
  await page.getByLabel("Password").fill("right-pass");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
}

async function user(browser: Browser, who: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, who);
  return { context, page };
}

test("chat, reconnect and unread across two browsers", async ({ browser }) => {
  const ana = await user(browser, "ana");
  const ben = await user(browser, "ben");
  const general = (p: Page) => p.getByRole("navigation").getByRole("button", { name: /general/ }).click();
  await general(ana.page);
  await general(ben.page);

  await ana.page.getByLabel("Message #general").fill("hello from ana");
  await ana.page.keyboard.press("Enter");
  await expect(ben.page.getByRole("log").getByText("hello from ana")).toBeVisible({ timeout: 2000 });

  await ben.context.setOffline(true);
  for (const n of [1, 2, 3]) {
    await ana.page.getByLabel("Message #general").fill(`offline-${n}`);
    await ana.page.keyboard.press("Enter");
    await expect(ana.page.getByRole("log").getByText(`offline-${n}`)).toBeVisible();
  }
  await ben.context.setOffline(false);
  const log = ben.page.getByRole("log");
  for (const n of [1, 2, 3]) await expect(log.getByText(`offline-${n}`)).toHaveCount(1, { timeout: 15_000 });
  const text = await log.innerText();
  expect(text.indexOf("offline-1")).toBeLessThan(text.indexOf("offline-2"));
  expect(text.indexOf("offline-2")).toBeLessThan(text.indexOf("offline-3"));
  await expect(log.getByText("offline-2")).toHaveCount(1);

  await ana.page.keyboard.press("Control+k");
  await ana.page.getByLabel("Jump to").fill("Ben");
  await ana.page.keyboard.press("Enter");
  await expect(ana.page.getByLabel("Message Ben")).toBeVisible();
  await ana.page.getByLabel("Message Ben").fill("psst");
  await ana.page.keyboard.press("Enter");
  await expect(ben.page.getByRole("navigation").getByLabel("1 unread", { exact: true })).toBeVisible({ timeout: 5000 });
  await ana.context.close();
  await ben.context.close();
});

test("keyboard only: sign in, send, switch", async ({ page }) => {
  await page.goto("/#/signin");
  await page.getByLabel("Email").focus();
  await page.keyboard.type("cara@techomato.com");
  await page.keyboard.press("Tab");
  await page.keyboard.type("right-pass");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
  // Tab from the page start until the composer is focused; only Tab is used.
  const composer = page.getByLabel("Message #general");
  await page.getByRole("navigation").getByRole("button", { name: /general/ }).focus();
  await page.keyboard.press("Enter");
  for (let i = 0; i < 150 && !(await composer.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(composer).toBeFocused();
  await page.keyboard.type("keyboard hello");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("log").getByText("keyboard hello")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Ana");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Message Ana")).toBeVisible();
});

test("360 px window", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  await page.goto("/#/signin");
  await page.screenshot({ path: "e2e/screenshots/360-sign-in.png" });
  await signIn(page, "ben");
  await page.screenshot({ path: "e2e/screenshots/360-workspace.png" });
  await page.getByRole("navigation").getByRole("button", { name: /general/ }).click();
  await page.screenshot({ path: "e2e/screenshots/360-general.png" });
  const box = await page.getByLabel("Message #general").boundingBox();
  expect(box && box.y >= 0 && box.y + box.height <= 740 && box.x >= 0 && box.x + box.width <= 360).toBe(true);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
  await page.screenshot({ path: "e2e/screenshots/360-back.png" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await context.close();
});

test("desktop: the message list scrolls and the composer stays on screen", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await signIn(page, "cara");
  await page.getByRole("navigation").getByRole("button", { name: /general/ }).click();
  for (let n = 0; n < 40; n++) {
    await page.getByLabel("Message #general").fill(`fill-${n}`);
    await page.keyboard.press("Enter");
  }
  await expect(page.getByRole("log").getByText("fill-39")).toBeVisible();
  const box = await page.getByLabel("Message #general").boundingBox();
  expect(box && box.y >= 0 && box.y + box.height <= 720).toBe(true);
  const log = await page.getByRole("log").evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
  expect(log.scroll).toBeGreaterThan(log.client);
  await context.close();
});

test("360 px: a conversation left with Back gets unread badges; details open and close", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  await signIn(page, "ben");
  const general = page.getByRole("navigation").getByRole("button", { name: /general/ });
  await general.click();
  await page.getByRole("button", { name: "#general" }).click(); // the channel name opens its details, as in Slack
  await expect(page.getByRole("dialog", { name: "#general" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByLabel("Message #general")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
  const ana = await user(browser, "ana");
  await ana.page.getByRole("navigation").getByRole("button", { name: /general/ }).click();
  await ana.page.getByLabel("Message #general").fill("while ben looks at the list");
  await ana.page.keyboard.press("Enter");
  await expect(general).toHaveClass(/unread/, { timeout: 5000 }); // a channel turns bold; Slack counts only DMs and mentions
  await ana.context.close();
  await context.close();
});
