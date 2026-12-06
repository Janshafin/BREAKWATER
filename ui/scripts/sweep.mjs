// Bug sweep: loads every route (direct load = "refresh"), clicks every internal link and every button, and reports console
// errors/warnings, page errors, failed requests, horizontal overflow and dead links. Run `npm run build` first.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
const port = 4174;
const srv = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort", "--bypass-lock"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 6000));
const browser = await chromium.launch();
const routes = ["", "board", "pool", "replays", "coverage", "issuer", "docs", "nonsense"];
const problems = [];
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  for (const r of routes) {
    const page = await ctx.newPage();
    const tag = `${w}px #/${r}`;
    page.on("console", (m) => { if (["error", "warning"].includes(m.type())) problems.push(`${tag} console.${m.type()}: ${m.text().slice(0, 160)}`); });
    page.on("pageerror", (e) => problems.push(`${tag} pageerror: ${String(e).slice(0, 160)}`));
    page.on("requestfailed", (q) => { if (!/sepolia|publicnode/.test(q.url())) problems.push(`${tag} requestfailed: ${q.url().slice(0, 100)}`); });
    await page.goto(`http://localhost:${port}/#/${r}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }).catch(() => problems.push(`${tag} never became ready`));
    await page.waitForTimeout(500);
    const text = await page.evaluate(() => document.body.innerText.trim().length);
    if (text < 50) problems.push(`${tag} blank page`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) problems.push(`${tag} horizontal overflow ${over}px`);
    // every element that overflows its own box
    const wide = await page.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !e.closest(".table:not(.cards)") && !e.closest("pre")).slice(0, 3).map((e) => e.tagName + "." + e.className));
    if (wide.length) problems.push(`${tag} elements past the viewport: ${wide.join(", ")}`);
    // links
    const links = await page.$$eval("a[href]", (as) => as.map((a) => ({ href: a.getAttribute("href"), text: a.textContent.trim().slice(0, 30), vis: a.offsetParent !== null })));
    for (const l of links) {
      if (!l.href || l.href === "#" || /^javascript:/.test(l.href)) problems.push(`${tag} dead link "${l.text}" -> ${l.href}`);
      else if (l.href.startsWith("#/")) { const t = l.href.slice(2).split("?")[0]; if (!["", "board", "pool", "replays", "coverage", "issuer", "docs"].includes(t)) problems.push(`${tag} link to unknown route ${l.href}`); }
      else if (l.href.startsWith("#") && l.href !== "#main") problems.push(`${tag} bare hash link ${l.href} (breaks the hash router)`);
      else if (/^https?:/.test(l.href) && !/^https:\/\/(sepolia\.etherscan\.io|sepolia\.app\.ens\.domains)\//.test(l.href)) problems.push(`${tag} unexpected external link ${l.href}`);
    }
    // click every internal visible link and come back; click every enabled button
    const n = await page.$$eval("a[href^='#/'], button:not([disabled]), a[data-scroll]", (e) => e.length);
    for (let i = 0; i < n; i++) {
      await page.goto(`http://localhost:${port}/#/${r}`); await page.waitForTimeout(300); await page.waitForFunction(() => window.__ready === true).catch(() => {});
      const els = await page.$$("a[href^='#/'], button:not([disabled]), a[data-scroll]");
      const el = els[i]; if (!el || !(await el.isVisible())) continue;
      const label = ((await el.textContent()) || "").trim().slice(0, 24);
      await el.click({ timeout: 3000 }).catch((e) => problems.push(`${tag} click "${label}" failed: ${String(e).slice(0, 80)}`));
      await page.waitForTimeout(150);
      const blank = await page.evaluate(() => document.body.innerText.trim().length < 50);
      if (blank) problems.push(`${tag} blank after clicking "${label}"`);
    }
    await page.close();
  }
  await ctx.close();
}
await browser.close(); srv.kill();
console.log(problems.length ? problems.join("\n") : "sweep: no problems found");
console.log(`sweep done: ${problems.length} problem(s)`);
