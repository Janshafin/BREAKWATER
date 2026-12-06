// Screenshots of every screen against `vite preview` (run `npm run build` first).
import { chromium } from "playwright";
import { spawn } from "node:child_process";
const port = 4173;
const srv = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort", "--bypass-lock"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
const url = (name, q = "") => `http://localhost:${port}/${q}#/${name === "home" ? "" : name}`;
const ready = (page) => page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
const shots = [["home", 1440, 900], ["board", 1440, 900], ["pool", 1440, 900], ["replays", 1440, 900], ["coverage", 1440, 900], ["issuer", 1440, 900], ["docs", 1440, 900],
  ["home", 390, 844, "-mobile"], ["board", 390, 844, "-mobile"], ["pool", 390, 844, "-mobile"], ["replays", 390, 844, "-mobile"], ["coverage", 390, 844, "-mobile"], ["issuer", 390, 844, "-mobile"], ["docs", 390, 844, "-mobile"]];
for (const [name, w, h, suffix = "", q = ""] of shots) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(url(name, q)); await ready(page); await page.waitForTimeout(400);
  await page.screenshot({ path: `screenshots/${name}${suffix}.png`, fullPage: true }); await page.close();
}
{ // Loading state: hold every RPC request for 4 s
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/*sepolia*/**", async (r) => { await new Promise((x) => setTimeout(x, 4000)); r.continue(); });
  await page.route(/publicnode/, async (r) => { await new Promise((x) => setTimeout(x, 4000)); r.continue(); });
  await page.goto(url("board")); await page.waitForTimeout(1200);
  await page.screenshot({ path: "screenshots/board-loading.png", fullPage: true }); await page.close();
}
{ // RPC error state: abort every RPC request
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route(/publicnode/, (r) => r.abort());
  await page.goto(url("board")); await ready(page); await page.waitForTimeout(400);
  await page.screenshot({ path: "screenshots/board-error.png", fullPage: true }); await page.close();
}
{ // Keyboard tab order on the landing page, Board, Pool detail and Replays (until focus leaves the page), plus focus after Refresh
  const desc = () => { const e = document.activeElement; if (!e || e === document.body) return "<body>"; return (e.tagName + " " + (e.getAttribute("aria-label") || e.textContent || e.getAttribute("href") || "")).replace(/\s+/g, " ").slice(0, 40); };
  for (const name of ["home", "board", "pool", "replays"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(url(name)); await ready(page);
    const order = [];
    for (let i = 0; i < 80; i++) { await page.keyboard.press("Tab"); const d = await page.evaluate(desc); order.push(d); if (d === "<body>") break; }
    console.log(name, `tab order (${order.length - 1} stops):\n  ` + order.map((o, i) => `${i + 1}. ${o}`).join("\n  "));
    if (await page.evaluate(() => !!document.querySelector("[data-refresh]"))) {
      await page.focus("[data-refresh]"); await page.keyboard.press("Enter"); await ready(page); await page.waitForTimeout(300);
      console.log(`  after Refresh: focus stays on "${await page.evaluate(desc)}"`);
    }
    await page.close();
  }
}
await browser.close(); srv.kill();
