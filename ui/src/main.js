import "@fontsource/instrument-sans/400.css";
import "@fontsource/instrument-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "./style.css";
import { readAll, readTxReceipts, rpcConfigured } from "./chain.js";
import { HOOK, TOKEN, RESOLVER, ENS_NAME, ETHERSCAN, SPEC, STATES, FIELDS, POOL_PROTECTED, POOL_HOOKLESS } from "./config.js";

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const NA = (why) => `<span class="na" title="${esc(why || "not readable from the chain right now")}">unavailable</span>`;
const short = (h) => (h ? `${h.slice(0, 6)}…${h.slice(-4)}` : "");
const addrLink = (a) => `<a class="mono" href="${ETHERSCAN}/address/${a}" target="_blank" rel="noreferrer">${short(a)} ↗</a>`;
const txLink = (h) => `<a class="pill link" href="${ETHERSCAN}/tx/${h}" target="_blank" rel="noreferrer">${short(h)} ↗</a>`;
const ZERO = "0x" + "0".repeat(64);
const when = (ts) => new Date(Number(ts) * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");
const mmss = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
const GLYPH = { ACTIVE: "●", PENDING: "◐", QUARANTINED: "■", EXIT_ONLY: "⇥" };

const NAV = [["board", "Board"], ["replays", "Replays"], ["coverage", "Coverage"], ["issuer", "Issuer"], ["docs", "Docs"]];
const route = () => { const r = (location.hash.replace(/^#\/?/, "") || "board").split("?")[0]; return NAV.some(([k]) => k === r) || r === "pool" ? r : "board"; };

// ---- derived view of the chain read ------------------------------------------------------------------------------
function derive(d) {
  const v = { reachable: Boolean(d?.reachable), d };
  if (!v.reachable) return v;
  const st = d.status.ok ? d.status.value : null;
  v.st = st;
  v.state = st ? STATES[Number(st.state)] : null;
  v.active = st?.activeSwapHash;
  v.live = d.live.ok ? d.live.value : null;
  v.inSync = v.live && v.active ? v.live.toLowerCase() === v.active.toLowerCase() : null;
  v.pending = st && st.pendingSwapHash !== ZERO ? st : null;
  v.now = d.block.ok ? Number(d.block.value.timestamp) : null;
  return v;
}
const stateChip = (state) => (state ? `<span class="chip s-${state}">${GLYPH[state]} ${state}</span>` : `<span class="chip plain">${NA("hook status() could not be read")}</span>`);
const fieldName = (n) => { const f = FIELDS.find(([id]) => id === `F${n}`); return f ? `F${n} ${f[1]}` : `F${n}`; };

function shell(page, inner) {
  return `<header class="topbar"><a class="brand" href="#/board">Breakwater</a>
    <nav class="nav" aria-label="Primary">${NAV.map(([k, l]) => `<a href="#/${k}" ${page === k || (page === "pool" && k === "board") ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>
    <span class="net-tag" title="No wallet, no transactions: this build only reads Sepolia">Sepolia · read-only</span></header>
    <main id="main">${inner}</main><footer class="footer">BREAKWATER&nbsp;&nbsp;/&nbsp;&nbsp;CONTROL PLANE</footer>`;
}
function intro(n, label, title, text) {
  return `<div><div class="eyebrow">${n} / ${label}</div><h1>${title}</h1><p class="lede">${text}</p></div>`;
}
function rpcPanel(d) {
  if (!rpcConfigured) return `<section class="card err" role="alert"><h2>RPC not configured</h2><p>Set <span class="mono">SEPOLIA_RPC_URL</span> in <span class="mono">ui/.env</span> (see <span class="mono">.env.example</span>) and restart. Every chain value on this page reads “unavailable” until then.</p></section>`;
  if (d && !d.reachable) return `<section class="card err" role="alert"><h2>Could not reach the Sepolia RPC</h2><p>${esc(d.block?.error || "no answer")}. Every chain value reads “unavailable” until the RPC answers. Reload to retry.</p></section>`;
  return "";
}
function snapshotLine(v) {
  if (!v.reachable) return `<p class="sub">Snapshot: ${NA()}</p>`;
  const b = v.d.block.value;
  return `<p class="sub">Read at Sepolia block <a href="${ETHERSCAN}/block/${b.number}" target="_blank" rel="noreferrer">${b.number}</a> · ${when(b.timestamp)} · hook ${addrLink(HOOK)}</p>`;
}

// ---- Board ----------------------------------------------------------------------------------------------------------
function board(v) {
  const s = v.state;
  let changed = NA("no Quarantined event read"), window_ = `<span class="pill">—</span>`;
  const q = v.d?.quarantine;
  if (v.reachable && s === "ACTIVE") changed = "—";
  else if (v.reachable && q?.ok && q.value) changed = esc(fieldName(q.value.field));
  else if (v.reachable && q && !q.ok) changed = NA(q.error);
  if (v.pending && v.now) window_ = `<span class="pill" data-countdown="${Number(v.st.pendingFirstSeen) + SPEC.T}">${mmss(Number(v.st.pendingFirstSeen) + SPEC.T - v.now)}</span>`;
  else if (s === "QUARANTINED" && v.now) window_ = `<span class="pill">closed</span>`;
  const mode = v.reachable ? (v.d.mode.ok ? (Number(v.d.mode.value) === 0 ? "Managed" : "Snapshot · issuer not adopted") : NA(v.d.mode.error)) : NA();
  return shell("board", `${intro("01", "MONITOR", "Pool board", "Monitor protected pools, control changes and withdrawal status.")}${rpcPanel(v.d)}
    <div class="row"><h2 class="grow">Protected pools</h2><a class="btn" href="#/replays">Open replays</a></div>
    <div class="table"><table><thead><tr><th>Token</th><th>Mode</th><th>State</th><th>Changed field</th><th>Window</th><th>Last poke</th><th>Band headroom</th><th>Withdraw</th><th>Details</th></tr></thead><tbody>
      <tr><td><div class="tok">${ENS_NAME}</div><div class="sub">ReplayGALA ${short(TOKEN)}</div></td>
      <td><span class="chip plain">${mode}</span></td><td>${stateChip(s)}</td><td class="m">${changed}</td><td>${window_}</td>
      <td class="m">${NA("the hook does not store the time of the last poke")}</td><td>${NA("not exposed by the hook")}</td>
      <td class="ok" style="font-weight:600;font-size:14px" title="The hook never gates liquidity removal">open</td>
      <td><a class="btn" href="#/pool">Open pool</a></td></tr></tbody></table></div>
    <p>This build reads one pool: the MANAGED hook on Sepolia. Poke is a write transaction, so it is not offered here. There is no wallet connection.</p>${snapshotLine(v)}`);
}

// ---- Pool detail ----------------------------------------------------------------------------------------------------
function poolMessage(v) {
  if (!v.reachable || !v.state) return "Pool state unavailable: the hook could not be read.";
  const st = v.st;
  switch (v.state) {
    case "ACTIVE": return v.inSync === false ? "Active: live fields differ from the active manifest; the next poke decides." : v.inSync ? "Active: live fields match the active manifest." : "Active: the live fields could not be read.";
    case "PENDING": return `Pending: a change was announced; window closes in <span data-countdown="${Number(st.pendingFirstSeen) + SPEC.T}">${mmss(Number(st.pendingFirstSeen) + SPEC.T - v.now)}</span>.`;
    case "QUARANTINED": return `Quarantined since ${when(st.quarantinedAt)}: swaps are paused. Liquidity providers can still withdraw.`;
    default: return "Exit only: swaps and adds are paused for good. Liquidity providers can still withdraw.";
  }
}
function pool(v) {
  const d = v.d; const st = v.st; const mask = SPEC.fieldMask;
  const rows = FIELDS.map(([id, name, label, tier], i) => {
    const bit = id[0] === "F" ? Number(id.slice(1)) : 10 + Number(id.slice(1)) - 1;
    const monitored = id[0] === "F" && (mask >> bit) & 1;
    let status = `<span class="na">— not in this pool’s field mask</span>`, hl = "";
    if (monitored) {
      if (v.inSync === true) status = `<span class="ok">✓ match</span>`;
      else if (v.inSync === false) { status = `<span class="bad">■ changed</span>`; hl = "hl"; }
      else status = NA();
    }
    return `<tr class="${hl}"><td class="m">${id}</td><td class="m">${name}</td><td>${label}</td><td>${tier}</td><td class="m">${NA("the hook exposes one swap hash, not per-field values")}</td><td class="m">${NA("the hook exposes one swap hash, not per-field values")}</td><td>${status}</td></tr>`;
  }).join("");
  const hashRow = (k, val, extra = "") => `<dt>${k}</dt><dd>${val ?? NA()}${extra}</dd>`;
  const pend = v.pending;
  return shell("pool", `<div><div class="eyebrow">01 / MONITOR&nbsp;&nbsp;/&nbsp;&nbsp;POOL DETAIL</div>
    <div class="row" style="margin-top:8px"><h1 class="grow" style="margin:0">${ENS_NAME}</h1>${stateChip(v.state)}<a class="btn" href="#/coverage">Open coverage</a></div>
    <p class="banner" style="margin-top:8px" aria-live="polite">${poolMessage(v)}</p></div>${rpcPanel(d)}
    <div class="cols"><div class="stack">
      <section class="card" style="padding:0;gap:0"><div style="padding:12px"><h2>Field comparison</h2></div>
        <div class="table dense" style="border:0;border-top:1px solid var(--rule)"><table><thead><tr><th>ID</th><th>Field</th><th>Label</th><th>Tier</th><th>Expected (manifest)</th><th>Live</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div></section>
      <section class="card"><h2>Pool spec</h2><p class="sub">From <span class="mono">contracts/config/gala-managed-sepolia.json</span> in this repo, not read from chain.</p>
        <div class="mono" style="font-size:13px;line-height:18px">T ${SPEC.T} s &nbsp;·&nbsp; Q ${SPEC.Q} s &nbsp;·&nbsp; P ${SPEC.P} s &nbsp;·&nbsp; G ${SPEC.G} s<br>Velocity window: ${SPEC.velocityWindow} s · Base fee: ${(SPEC.baseFeePips / 10000).toFixed(2)}%<br>specHash (chain): ${d?.specHash?.ok ? esc(d.specHash.value) : NA()}</div></section>
    </div><div class="stack">
      <section class="card"><h2>Manifest hashes</h2><dl class="kv">
        ${hashRow("Active", st ? esc(v.active) : null)}
        ${hashRow("Live", v.live ? esc(v.live) : null, d?.live?.ok ? "" : "")}
        ${hashRow("Match", v.inSync === null ? null : v.inSync ? `<span class="ok">✓ live = active</span>` : `<span class="bad">■ live ≠ active</span>`)}
        ${hashRow("Trip hash", st ? esc(st.activeTripHash) : null)}</dl>
        ${d?.live && !d.live.ok ? `<p class="sub">Live hash: ${esc(d.live.error)}</p>` : ""}</section>
      <section class="card"><h2>Pending manifest</h2>${!v.reachable || !st ? `<p>${NA()}</p>` : !pend ? `<p>None. The pending slot is empty.</p>` : `<dl class="kv">
        ${hashRow("Swap hash", esc(pend.pendingSwapHash))}${hashRow("Trip hash", esc(pend.pendingTripHash))}
        ${hashRow("First seen", when(pend.pendingFirstSeen))}${hashRow("Last seen", when(pend.pendingLastSeen))}</dl>`}
        ${st ? `<dl class="kv">${hashRow("Quarantined at", Number(st.quarantinedAt) ? when(st.quarantinedAt) : "—")}${hashRow("Last reopened", Number(st.reopenedAt) ? when(st.reopenedAt) : "never")}</dl>` : ""}</section>
      <section class="card"><h2>ENS manifest</h2><div class="mono" style="font-size:12px">breakwater.manifest · ${ENS_NAME}</div>
        <div class="code">${d?.ens?.ok ? esc(d.ens.value) : d?.ens ? `unavailable (${esc(d.ens.error)})` : "unavailable"}</div>
        <div class="sub">Resolver ${addrLink(RESOLVER)}</div>
        <a class="btn" href="https://sepolia.app.ens.domains/${ENS_NAME}" target="_blank" rel="noreferrer">View in ENS app ↗</a></section>
      <section class="card"><h2>Evidence</h2><p>The live demo transactions (announced change, unannounced change, quarantine, hookless twin) are listed with Etherscan links under Replays.</p><a class="btn" href="#/replays">Open demo transactions</a></section>
    </div></div>${snapshotLine(v)}`);
}

// ---- Replays --------------------------------------------------------------------------------------------------------
function replays(v, tx) {
  const byId = Object.fromEntries(tx.rows.map((r) => [r.id, r]));
  const outcome = (r) => (!r ? NA("tx not in the evidence list") : !r.onchain.ok ? NA(r.onchain.error) : r.onchain.status === 1 ? { t: "Succeeded", c: "var(--ink)" } : { t: "Reverted", c: "var(--active)" });
  const card = (n, title, r, errText, poolId) => {
    const o = outcome(r); const isObj = o && typeof o === "object";
    return `<section class="card"><div class="sub">POOL ${n}</div><h2>${title}</h2>
      <p class="result" style="color:${isObj ? o.c : "inherit"}">${isObj ? (o.t === "Reverted" ? "■ " : "") + o.t : o}</p><hr>
      <h3>Reserves</h3><div class="mono" style="font-size:13px">MockUSD&nbsp;&nbsp;${NA("pool reserves are not read by this build")}<br>Token&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;${NA("pool reserves are not read by this build")}</div>
      <div style="font-size:12px;font-weight:600">Decoded error</div><div class="mono" style="font-size:16px;line-height:22px">${errText}</div>
      <div class="sub">pool ${short(poolId)} · ${r ? `tx ${txLink(r.hash)} · block ${r.onchain.ok ? r.onchain.block : r.block}` : NA()}</div></section>`;
  };
  const hookless = byId["I6b"], prot = byId["I6a"];
  const trs = tx.rows.map((r) => {
    const oc = r.onchain.ok ? (r.onchain.status === 1 ? `<span class="ok">✓ status 1</span>` : `<span class="warn">■ status 0 (reverted)</span>`) : NA(r.onchain.error);
    const agree = r.onchain.ok ? (r.onchain.status === r.recordedStatus ? "" : ` <span class="bad">differs from M7 evidence (${r.recordedStatus})</span>`) : "";
    return `<tr><td class="m">${esc(r.id)}</td><td>${esc(r.step)}</td><td>${txLink(r.hash)}</td><td class="m">${r.onchain.ok ? r.onchain.block : r.block}</td><td>${oc}${agree}</td></tr>`;
  }).join("");
  return shell("replays", `${intro("02", "COMPARE", "Replays", "Compare the same testnet trade across a hookless pool and a Breakwater pool.")}${rpcPanel(v.d)}
    <div class="row"><span class="btn primary" aria-current="true">ReplayGALA</span><span class="sub">The only replay run on Sepolia so far.</span></div>
    <div class="row"><h3 class="grow">Unannounced minter grant, Sepolia, 2026-12-06</h3><a class="btn" aria-disabled="true" title="Replays are write transactions: not available in a read-only build">Run replay</a><a class="btn" href="#recorded">Show recorded run</a></div>
    <p class="eyebrow">● Recorded run · transaction status below is read from Sepolia now; the decoded error is from docs/evidence/m7-live-demo (commit 8d5bf97), not decoded here.</p>
    <div class="twin">${card("01", "Hookless pool", hookless, "—", POOL_HOOKLESS)}${card("02", "Breakwater pool", prot, "PoolQuarantined()", POOL_PROTECTED)}</div>
    <section id="recorded" class="stack"><h2>Demo transactions (24)</h2><div class="table"><table><thead><tr><th>#</th><th>Step</th><th>Transaction</th><th>Block</th><th>Receipt on Sepolia</th></tr></thead><tbody>${trs}</tbody></table></div></section>`);
}

// ---- Coverage -------------------------------------------------------------------------------------------------------
const LIMITS = ["Leakage up to the band per window, for causes Nets A and B cannot see.", "Restore tricks on tokens without F0 or U3, limited by Nets B and C.", "Other venues are protected only if they read the signal.", "UUPS and OZ 5 tokens are refused unless they use U4.", "In a real crash the pool follows with a lag, so honest sellers wait or route elsewhere. LPs are not harmed.", "T1–T3 are caught from the next block, and their same-transaction effects are limited by F7, F8 and F9."];
const COVERAGE = [["Hyperbridge", "A: F1 (F0 if restored)", "● Blocked, same transaction"], ["SAND, Base", "A: F5; B: F7", "● Blocked, same transaction"], ["SAND, Ethereum vault", "B: F9 (lockbox listed)", "▲ Blocked once outflow passes the cap"], ["StablR, UXLINK", "A: F3", "— Blocked"], ["PlayDapp", "A: F2", "— Blocked"], ["Ankr", "A: F4 live", "● Blocked, same transaction"], ["pGALA, Seedify", "A: F1/F5; B: F7", "— Blocked"], ["Gala, Resolv", "B: F7; C: F8", "▲ Blocked above the cap, bounded below it"], ["DGLD (logic bug)", "C: F8", "■ Bounded"], ["B² (staking contract)", "B: F9 if the vault is listed, else C", "— Blocked or bounded"]];
function coverage() {
  return shell("coverage", `${intro("03", "SCOPE", "Coverage", "What Breakwater blocks or bounds in a protected pool.")}
    <div class="results"><span>● Same transaction</span><span>◐ Next block</span><span>▲ Above a cap</span><span>■ Price band</span></div>
    <div class="card soft"><strong>Price band bound</strong><span>At a 20% band, at most about 10.6% of a full-range pool’s paired asset per window.</span></div>
    <div class="table"><table><thead><tr><th>Incident</th><th>Net and field</th><th>Result in the protected pool</th><th>Reason and source</th></tr></thead><tbody>
      ${COVERAGE.map(([a, b, c]) => `<tr><td style="font-size:14px">${esc(a)}</td><td class="m">${esc(b)}</td><td style="font-size:14px">${esc(c)}</td><td>${NA("reason and source were not provided in the design file")}</td></tr>`).join("")}</tbody></table></div>
    <section class="card" style="padding:12px"><h2>Limits</h2><ol class="limits" style="padding-left:0;list-style:none">${LIMITS.map((l, i) => `<li>${i + 1}. ${esc(l)}</li>`).join("")}</ol><div><a class="btn" href="#/board">Back to board</a></div></section>`);
}

// ---- Issuer (read-only) ---------------------------------------------------------------------------------------------
function issuer(v) {
  const d = v.d;
  return shell("issuer", `${intro("04", "ISSUER", "Issuer", "Manifest and hook facts for the demo issuer. Publishing, deploying and announcing changes need a wallet and are not part of this build.")}${rpcPanel(d)}
    <section class="card"><h2>Connect wallet</h2><p>Not available. This build never connects a wallet, holds a key or sends a transaction.</p><div><a class="btn primary" aria-disabled="true">Connect wallet</a></div></section>
    <section class="card"><h2>Issuer on Sepolia</h2><dl class="kv"><dt>ENS name</dt><dd>${ENS_NAME}</dd><dt>Resolver</dt><dd>${addrLink(RESOLVER)}</dd><dt>Token</dt><dd>${addrLink(TOKEN)}</dd><dt>Hook</dt><dd>${addrLink(HOOK)}</dd>
      <dt>Mode</dt><dd>${v.reachable ? (d.mode.ok ? (Number(d.mode.value) === 0 ? "MANAGED" : "SNAPSHOT") : NA(d.mode.error)) : NA()}</dd>
      <dt>breakwater.manifest</dt><dd>${d?.ens?.ok ? esc(d.ens.value) : NA(d?.ens?.error)}</dd></dl></section>
    <section class="card"><h2>Issuer steps</h2><ol style="margin:0;padding-left:20px"><li>Fingerprint preview</li><li>Publish to ENS</li><li>Deploy hook</li><li>Create pool</li><li>Announce a change</li></ol><p class="sub">All five are write flows. They are done with the <span class="mono">bw</span> CLI, see Docs.</p></section>${snapshotLine(v)}`);
}

// ---- Docs -----------------------------------------------------------------------------------------------------------
const cmd = (t) => `<div class="code"><div class="sub" style="margin-bottom:8px">COMMAND</div>${esc(t)}</div>`;
function docs() {
  return shell("docs", `${intro("05", "REFERENCE", "Docs", "Quickstart, MCP, and the Breakwater CLI.")}<div class="docs">
    <nav class="card" aria-label="On this page"><h2>On this page</h2><a href="#quick">Quickstart</a><a href="#mcp">MCP configuration</a><a href="#ccp">check_control_plane</a><a href="#cli">CLI commands</a><a href="#claim">What we do not claim</a></nav>
    <section class="card big" id="quick"><h2 class="t">Quickstart</h2><h2 id="mcp">MCP configuration</h2>
      <p>Add the Breakwater server to your MCP client’s configuration. This JSON is a template: the server command, arguments, and configuration values are TBD (not provided in the design file).</p>
      ${cmd('{\n  "mcpServers": {\n    "breakwater": {\n      "command": "TBD",\n      "args": []\n    }\n  }\n}')}
      <h2 id="ccp">check_control_plane</h2><p>Run check_control_plane once the server is configured. Request inputs: TBD. The example below shows the proposed response shape, not a live result.</p>
      ${cmd('{\n  "state": "",\n  "pending": {},\n  "timeLeftSecs": 0,\n  "fieldsDiff": [],\n  "coverage": []\n}')}
      <h2 id="cli">CLI commands</h2>${cmd("bw fingerprint\nbw publish\nbw grant-role\nbw mine-hook\nbw deploy-hook")}
      <h2 id="claim">What we do not claim</h2><ol class="limits" style="padding-left:0;list-style:none">${LIMITS.map((l, i) => `<li>${i + 1}. ${esc(l)}</li>`).join("")}</ol></section></div>`);
}

// ---- render ---------------------------------------------------------------------------------------------------------
const app = document.getElementById("app");
let cache = null, txCache = null, timer = null;
const theme = new URLSearchParams(location.search).get("theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
document.documentElement.dataset.theme = theme;

function tick() {
  if (!cache?.d?.block?.ok) return;
  const base = Number(cache.d.block.value.timestamp), t0 = cache.at;
  const now = base + (Date.now() - t0) / 1000;
  document.querySelectorAll("[data-countdown]").forEach((el) => { el.textContent = mmss(Number(el.dataset.countdown) - now); });
}
async function render() {
  const r = route();
  if (r === "coverage") app.innerHTML = coverage();
  else if (r === "docs") app.innerHTML = docs();
  else {
    app.innerHTML = shell(r, `<p class="sub" role="status">Reading Sepolia…</p>`);
    if (!cache) { const d = await readAll(); cache = { d, at: Date.now() }; }
    const v = derive(cache.d);
    if (r === "replays") { if (!txCache) txCache = await readTxReceipts(); app.innerHTML = replays(v, txCache); }
    else app.innerHTML = r === "pool" ? pool(v) : r === "issuer" ? issuer(v) : board(v);
  }
  document.title = `Breakwater · ${r}`;
  window.scrollTo(0, 0);
  window.__ready = true;
}
addEventListener("hashchange", () => { window.__ready = false; render(); });
clearInterval(timer); timer = setInterval(tick, 1000);
render();
