// Screenshots of every screen against `vite preview` (run `npm run build` first).
import { chromium } from "playwright";
import { spawn } from "node:child_process";
const port = 4173;
const srv = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
const shots = [["board", 1440, 900], ["pool", 1440, 900], ["replays", 1440, 900], ["coverage", 1440, 900], ["issuer", 1440, 900], ["docs", 1440, 900], ["board", 390, 844, "-mobile"], ["pool", 390, 844, "-mobile"], ["pool", 1440, 900, "-dark", "?theme=dark"]];
for (const [name, w, h, suffix = "", q = ""] of shots) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(`http://localhost:${port}/${q}#/${name}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `screenshots/${name}${suffix}.png`, fullPage: true });
  await page.close();
}
await browser.close(); srv.kill();
