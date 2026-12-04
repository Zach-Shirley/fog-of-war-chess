// Plays one full game in a real browser through the UI: a random human against the hard bot,
// clicking pieces and highlighted squares like a person would, until the game-over dialog.
//   node scripts/e2e-bot-game.mjs [url]          default http://127.0.0.1:4173/
// Needs a Playwright Chromium (npx playwright install chromium).
import { chromium } from "playwright";

const url = process.argv[2] ?? "http://127.0.0.1:4173/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
// Skip the rules that open on a first visit.
await page.addInitScript(() => localStorage.setItem("fog-of-war-chess:rules-seen", "1"));
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => message.type() === "error" && errors.push(message.text()));

await page.goto(url);
await page.getByRole("button", { name: /Play a Bot/ }).click();
await page.getByRole("radio", { name: /Hard/ }).click();
await page.getByRole("button", { name: "Start game" }).click();

let humanMoves = 0;
for (let turn = 0; turn < 400; turn += 1) {
  if (await page.locator(".modal-dialog").filter({ hasText: /win|lose|Draw|Stalemate|repetition/i }).count()) break;
  const movable = page.locator(".movable-square");
  if ((await movable.count()) === 0) {
    await page.waitForTimeout(150);
    continue;
  }
  const pieces = await movable.count();
  await movable.nth(Math.floor(Math.random() * pieces)).click();
  const targets = page.locator(".legal-square");
  const count = await targets.count();
  if (count === 0) continue;
  await targets.nth(Math.floor(Math.random() * count)).click();
  const promotion = page.locator("[data-promotion=queen]");
  if (await promotion.count()) await promotion.click();
  humanMoves += 1;
  // Wait for the bot's reply (or the end of the game).
  await page.waitForFunction(() => document.querySelector(".movable-square") || document.querySelector(".modal-dialog"), null, { timeout: 15000 });
}

const title = await page.locator(".modal-dialog h2").first().textContent().catch(() => null);
const moves = await page.locator(".move-part").count();
console.log(JSON.stringify({ url, humanMoves, plies: moves, result: title, errors }, null, 2));
await browser.close();
if (!title || errors.length) process.exit(1);
