import { expect, test, type Browser, type Page } from "@playwright/test";
import { deflateSync } from "node:zlib";

async function user(browser: Browser, who: string) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto("/#/signin");
  await page.getByLabel("Email").fill(`${who}@techomato.com`);
  await page.getByLabel("Password").fill("right-pass");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("navigation", { name: "Conversations" })).toBeVisible();
  await page.getByRole("navigation", { name: "Conversations" }).getByRole("button", { name: /^general/ }).click();
  return { context, page };
}
const log = (p: Page) => p.getByRole("log", { name: "Messages in #general" });

/** A real 64×48 PNG (solid tomato red), so the browser can decode and crop it. */
function png(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const [w, h] = [64, 48];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [200, 69, 45]).flat())])));
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

test("status, photo and profile card reach others live; star, drafts and scheduled send work", async ({ browser }) => {
  const ana = await user(browser, "ana");
  const ben = await user(browser, "ben");
  const stamp = Date.now().toString(36);

  // ana sets a status and a photo
  await ana.page.getByRole("button", { name: "You" }).click();
  await ana.page.getByRole("menuitem", { name: /Update your status/ }).click();
  const edit = ana.page.getByRole("dialog", { name: "Edit your profile" });
  await edit.getByLabel("Status text").fill(`Focusing ${stamp}`);
  await edit.getByRole("button", { name: "Choose a status emoji" }).click();
  await edit.getByLabel("Search emoji").fill("headphone");
  await edit.getByRole("button", { name: "Use 🎧" }).click();
  await edit.getByLabel("Choose a profile photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png() });
  await expect(edit.locator("img.avatar.photo")).toBeVisible();
  await ana.page.screenshot({ path: "e2e/screenshots/parity-profile-edit.png" });
  await edit.getByRole("button", { name: "Save changes" }).click();

  await ana.page.getByLabel("Message #general").fill(`hello ${stamp} https://example.com/x`);
  await ana.page.keyboard.press("Enter");
  const msg = log(ben.page).locator(".message", { hasText: `hello ${stamp}` });
  await expect(msg).toBeVisible();
  // a grouped message has no name line (as in Slack): the status and photo show on ana's last name line
  await expect(log(ben.page).getByLabel(new RegExp(`status: 🎧 Focusing ${stamp}`)).last()).toBeVisible();
  await expect(log(ben.page).locator("img.avatar.photo").last()).toBeVisible();
  await expect(msg.getByRole("link", { name: "https://example.com/x" })).toBeVisible();

  // ben opens ana's profile card from her name
  await log(ben.page).getByRole("button", { name: "Ana", exact: true }).last().click();
  const card = ben.page.getByRole("dialog", { name: "Profile" });
  await expect(card.getByText(`Focusing ${stamp}`)).toBeVisible();
  await ben.page.screenshot({ path: "e2e/screenshots/parity-profile-card.png" });
  await card.getByRole("button", { name: "Close" }).click();

  // ben stars #general; it moves into Starred
  await ben.page.getByRole("button", { name: "Star", exact: true }).click();
  await expect(ben.page.getByRole("button", { name: "Starred" })).toBeVisible();

  // a draft survives switching away and a reload
  await ben.page.getByLabel("Message #general").fill(`draft ${stamp}`);
  await ben.page.reload();
  await expect(ben.page.getByLabel("Message #general")).toHaveValue(`draft ${stamp}`);

  // ben schedules it for tomorrow, then sends it now from Drafts & sent; ana gets it
  await ben.page.getByRole("button", { name: "Schedule for later" }).click();
  await ben.page.getByRole("menuitem", { name: "Tomorrow at 9:00 AM" }).click();
  await expect(ben.page.getByText(/^Scheduled for/)).toBeVisible();
  await expect(ben.page.getByLabel("Message #general")).toHaveValue("");
  await ben.page.getByRole("button", { name: /^Drafts & sent/ }).click();
  await ben.page.getByRole("tab", { name: /Scheduled/ }).click();
  await expect(ben.page.getByText(`draft ${stamp}`)).toBeVisible();
  await ben.page.screenshot({ path: "e2e/screenshots/parity-drafts.png" });
  await ben.page.getByRole("button", { name: "Send now" }).click();
  await expect(log(ana.page).getByText(`draft ${stamp}`)).toBeVisible();

  // the People page and the full emoji picker
  await ben.page.getByRole("button", { name: "More", exact: true }).click(); // People sits in the rail's More menu
  await ben.page.getByRole("menuitem", { name: "People" }).click();
  await expect(ben.page.locator(".people-grid").getByRole("button", { name: /^Ana/ })).toBeVisible();
  await ben.page.screenshot({ path: "e2e/screenshots/parity-people.png" });
  await ana.page.getByRole("button", { name: "Emoji" }).click();
  await ana.page.getByRole("tab", { name: "Food & drink" }).click();
  await expect(ana.page.getByRole("button", { name: "Insert 🍕" })).toBeVisible();
  await ana.page.screenshot({ path: "e2e/screenshots/parity-emoji.png" });
  await ana.page.keyboard.press("Escape");

  await ana.context.close();
  await ben.context.close();
});
