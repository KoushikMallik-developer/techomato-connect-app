import { deflateSync, crc32 } from "node:zlib";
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

/** A solid-colour PNG of the given size, made here so the test needs no image file. */
function png(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const rows = Buffer.alloc((width * 3 + 1) * height, 0x55);
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0; // filter byte: none
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

test("a wide picture sits at the left edge of the message, and the chat stays scrolled to it", async ({ browser }) => {
  const ana = await user(browser, "ana");
  const name = `wide-${Date.now()}.png`;
  // Enough text that the list overflows and scrolls; otherwise nothing could end out of view.
  for (let i = 0; i < 14; i++) {
    await ana.page.getByLabel("Message #general").fill(`filler ${i}`);
    await ana.page.keyboard.press("Enter");
  }
  await ana.page.getByLabel("Choose files to attach").setInputFiles({ name, mimeType: "image/png", buffer: png(1600, 900) });
  await expect(ana.page.getByRole("list", { name: "Attachments" }).getByText("ready")).toHaveCount(1);
  await ana.page.getByLabel("Message #general").fill("look at this");
  await ana.page.keyboard.press("Enter");

  const log = ana.page.getByRole("log");
  const img = log.getByRole("img", { name });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600);
  const left = async (loc: typeof img) => Math.round((await loc.boundingBox())!.x);
  expect(await left(img)).toBe(await left(log.getByText("look at this").last())); // not centred inside a wider button
  // The picture grew after the list scrolled: it must still end in view.
  await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(80);
  await ana.context.close();
});
