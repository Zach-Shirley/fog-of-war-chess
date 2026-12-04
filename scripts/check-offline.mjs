// Loads the app, waits for the service worker, goes offline and checks the app still loads and
// a bot game still starts and replies. Usage: node scripts/check-offline.mjs <url>
import { chromium } from "playwright";
const url = process.argv[2];
const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
// Skip the rules that open on a first visit.
await page.addInitScript(() => localStorage.setItem("fog-of-war-chess:rules-seen", "1"));
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url);
await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 });
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload();
await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15000 });
const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.scope);
const manifest = await page.evaluate(() => document.querySelector("link[rel=manifest]")?.href);
await context.setOffline(true);
await page.reload();
const title = await page.locator("h1").textContent();
await page.getByRole("button", { name: /Play a Bot/ }).click();
await page.getByRole("button", { name: "Start game" }).click();
await page.click("[data-square=e2]");
await page.click("[data-square=e4]");
await page.waitForFunction(() => document.querySelectorAll(".move-part").length >= 2, null, { timeout: 15000 });
const moves = await page.locator(".move-part").allTextContents();
const path = new URL(page.url()).pathname;
console.log(JSON.stringify({ url, scope, manifest, offlineTitle: title, offlineMoves: moves, pathAfterStart: path, errors }));
await browser.close();
