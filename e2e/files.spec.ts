import { expect, test, type Browser } from "@playwright/test";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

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

test("an uploaded image shows for the other person, and a document downloads", async ({ browser }) => {
  const ana = await user(browser, "ana");
  const ben = await user(browser, "ben");
  const name = `dot-${Date.now()}.png`;
  await ana.page.getByLabel("Choose files to attach").setInputFiles([
    { name, mimeType: "image/png", buffer: PNG },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello file") },
  ]);
  await expect(ana.page.getByRole("list", { name: "Attachments" }).getByText("ready")).toHaveCount(2);
  await ana.page.getByLabel("Message #general").fill("two files");
  await ana.page.keyboard.press("Enter");

  const img = ben.page.getByRole("log").getByRole("img", { name });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1); // loaded with ben's cookie
  const download = ben.page.waitForEvent("download");
  await ben.page.getByRole("log").getByRole("link", { name: "Download" }).last().click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("notes.txt");
  await ana.context.close();
  await ben.context.close();
});
