// README screenshots: the home screen, a game in progress, and a capture mid-explosion
// (desktop), plus a phone-width game. Random moves that prefer captures, against the Medium bot.
//   node scripts/screenshots.mjs <url> <outDir>
import { chromium } from "playwright";

const [url = "http://127.0.0.1:4173/", out = "docs/screenshots"] = process.argv.slice(2);
const browser = await chromium.launch();
const errors = [];

async function session(viewport, prefix, shots) {
  const page = await browser.newPage({ viewport, hasTouch: viewport.width < 600 });
// Skip the rules that open on a first visit.
await page.addInitScript(() => localStorage.setItem("fog-of-war-chess:rules-seen", "1"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url);
  await page.evaluate(() => localStorage.clear());
  await page.goto(url);
  await page.waitForTimeout(800);
  if (shots.includes("home")) await page.screenshot({ path: `${out}/${prefix}home.png` });
  await page.getByRole("button", { name: /Play a Bot/ }).click();
  await page.getByRole("radio", { name: /Medium/ }).click();
  await page.getByRole("radio", { name: "White" }).click();
  await page.getByRole("button", { name: "Start game" }).click();
  let blasted = false;
  let gameShot = false;
  for (let turn = 0; turn < 120; turn += 1) {
    await page.waitForFunction(() => document.querySelector(".movable-square") || document.querySelector(".modal-dialog"), null, { timeout: 20000 });
    if (await page.locator(".modal-dialog").count()) {
      // The game ended before every shot was taken: start another.
      await page.getByRole("button", { name: "Play again" }).click();
      continue;
    }
    // Find a capture if there is one: try each movable piece.
    const movable = page.locator(".movable-square");
    const n = await movable.count();
    let played = false;
    for (let i = 0; i < n && !played && turn > 5; i += 1) {
      await movable.nth(i).click();
      const captureTarget = page.locator(".legal-square.capture-target, .legal-square:has(.piece)");
      if (await captureTarget.count()) {
        await captureTarget.first().click();
        played = true;
        if (!blasted && shots.includes("blast")) {
          await page.waitForTimeout(170);
          await page.screenshot({ path: `${out}/${prefix}blast.png` });
          blasted = true;
        }
      }
    }
    if (!played) {
      // Clear any selection, then pick pieces until one has somewhere to go.
      await page.keyboard.press("Escape");
      let moved = false;
      for (let attempt = 0; attempt < 6 && !moved; attempt += 1) {
        const pick = movable.nth(Math.floor(Math.random() * n));
        if (!(await pick.evaluate((el) => el.classList.contains("selected-square")))) await pick.click();
        const targets = page.locator(".legal-square");
        const t = await targets.count();
        if (t) {
          await targets.nth(Math.floor(Math.random() * t)).click();
          moved = true;
        }
      }
      if (!moved) continue;
    }
    const promotion = page.locator("[data-promotion=queen]");
    if (await promotion.count()) await promotion.click();
    if (!gameShot && turn >= 5 && shots.includes("game")) {
      gameShot = true;
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/${prefix}game.png` });
    }
    if (blasted && (gameShot || !shots.includes("game"))) break;
  }
  await page.close();
}

await session({ width: 1280, height: 820 }, "", ["home", "game", "blast"]);
await session({ width: 375, height: 812 }, "phone-", ["game", "blast"]);
console.log(JSON.stringify({ errors }));
await browser.close();
