import { expect, test, type Browser, type Page } from "@playwright/test";

async function user(browser: Browser, who: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto("/#/signin");
  await page.getByLabel("Email").fill(`${who}@techomato.com`);
  await page.getByLabel("Password").fill("right-pass");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: /general/ }).click();
  return { context, page };
}
const log = (p: Page) => p.getByRole("log", { name: "Messages in #general" });

test("thread reply, reaction and mention arrive live; search finds the reply", async ({ browser }) => {
  const ana = await user(browser, "ana");
  const ben = await user(browser, "ben");
  const stamp = Date.now().toString(36);

  await ana.page.getByLabel("Message #general").fill(`plan ${stamp}?`);
  await ana.page.keyboard.press("Enter");
  const benMsg = log(ben.page).locator(".message", { hasText: `plan ${stamp}?` });
  await expect(benMsg).toBeVisible();

  // ben reacts; ana sees the chip
  await benMsg.hover();
  await benMsg.getByRole("button", { name: /^More actions/ }).click();
  await ben.page.getByRole("menuitem", { name: /^React to/ }).click();
  await ben.page.getByRole("button", { name: "React with 🎉" }).first().click();
  await expect(log(ana.page).getByRole("button", { name: /🎉 1/ })).toBeVisible();

  // ben replies in the thread, mentioning ana (the ⋯ button shows on hover and opens the actions)
  await benMsg.hover();
  await benMsg.getByRole("button", { name: /^More actions/ }).click();
  await ben.page.getByRole("menuitem", { name: /^Reply in thread/ }).click();
  const thread = ben.page.getByRole("complementary", { name: "Thread" });
  const replyBox = thread.getByRole("textbox", { name: "Message reply" });
  await replyBox.fill(`sure @an`);
  await ben.page.getByRole("option", { name: /@ana/i }).first().click();
  await replyBox.pressSequentially(`yes ${stamp}`);
  await replyBox.press("Enter");
  await expect(thread.getByText(`yes ${stamp}`)).toBeVisible();

  // ana: reply count appears, the reply is not in the channel, the thread opens with it
  const summary = log(ana.page).getByRole("button", { name: /1 reply/ });
  await expect(summary).toBeVisible();
  await expect(log(ana.page).getByText(`yes ${stamp}`)).toHaveCount(0);
  await summary.click();
  await expect(ana.page.getByRole("complementary", { name: "Thread" }).getByText(`yes ${stamp}`)).toBeVisible();

  // search finds the reply
  await ana.page.getByRole("button", { name: "Search Techomato" }).click();
  await ana.page.getByLabel("Search messages").fill(stamp);
  await ana.page.getByLabel("Search messages").press("Enter");
  await expect(ana.page.getByRole("region", { name: "Search" }).getByText(`yes ${stamp}`)).toBeVisible();
  await ana.context.close();
  await ben.context.close();
});
