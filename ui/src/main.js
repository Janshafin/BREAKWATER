import "@fontsource/bricolage-grotesque/600.css";
import "@fontsource/public-sans/400.css";
import "@fontsource/public-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./style.css";
import { readAll, readTxReceipts, rpcConfigured, demoTxs } from "./chain.js";
import { verifier } from "./verifier.js";
import { tests as TESTS, matrix, md } from "./repoDocs.js";
import { HOOK, TOKEN, RESOLVER, ENS_NAME, ENS_NODE, ETHERSCAN, SPEC, STATES, FIELDS, POOL_PROTECTED, POOL_HOOKLESS, HOOK_DEPLOY_TX } from "./config.js";

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const NA = (why) => `<span class="na" title="${esc(why || "not readable from the chain right now")}">unavailable</span>`;
const short = (h) => (h ? `${h.slice(0, 6)}…${h.slice(-4)}` : "");
const addrLink = (a) => `<a class="mono" href="${ETHERSCAN}/address/${a}" target="_blank" rel="noreferrer">${short(a)} ↗</a>`;
const txLink = (h) => `<a class="pill link" href="${ETHERSCAN}/tx/${h}" target="_blank" rel="noreferrer">${short(h)} ↗</a>`;
const ZERO = "0x" + "0".repeat(64);
const when = (ts) => new Date(Number(ts) * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");
const mmss = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
const EXIT_NOTE = (v) => `<span class="exit-note" title="Computed: block time ${v.now} ≥ quarantinedAt ${Number(v.st.quarantinedAt)} + Q ${SPEC.Q} s (Q from the repo spec). The stored state is still QUARANTINED.">EXIT_ONLY on the next poke</span>`;
const CAP = (t) => `<span class="cap">${t}</span>`;
// Hash: monospace, shortened, full value on hover/focus (title), copy button.
const H = (h) => (h ? `<span class="hash"><code tabindex="0" title="${esc(h)}">${esc(h.slice(0, 10))}…${esc(h.slice(-4))}</code><button type="button" class="copy" data-copy="${esc(h)}" aria-label="Copy full hash ${esc(h.slice(0, 10))}…">Copy</button></span>` : NA());
const TERM = (title, text, note) => `<div class="term"><div class="row"><strong class="grow">${title}</strong><span class="tag">Run from the terminal</span><button type="button" class="btn small" data-copy="${esc(text)}">Copy</button></div>${note ? `<p class="sub">${note}</p>` : ""}<pre class="code">${esc(text)}</pre></div>`;
const GLYPH = { ACTIVE: "●", PENDING: "◐", QUARANTINED: "■", EXIT_ONLY: "⇥" };

const NAV = [["board", "Board"], ["replays", "Replays"], ["coverage", "Coverage"], ["issuer", "Issuer"], ["docs", "Docs"]];
const route = () => { const r = (location.hash.replace(/^#\/?/, "") || "home").split("?")[0]; return NAV.some(([k]) => k === r) || r === "pool" || r === "home" ? r : "home"; };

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
  // Computed from chain values: QUARANTINED past quarantinedAt + Q means the next poke records EXIT_ONLY (stored state stays QUARANTINED).
  v.exitDeadline = st && v.state === "QUARANTINED" ? Number(st.quarantinedAt) + SPEC.Q : null;
  v.exitNext = Boolean(v.exitDeadline && v.now && v.now >= v.exitDeadline);
  v.events = d.events?.ok ? d.events.value : null;
  v.lastEvent = v.events?.length ? v.events[v.events.length - 1] : null;
  return v;
}
const stateChip = (state) => (state ? `<span class="chip s-${state}">${GLYPH[state]} ${state}</span>` : `<span class="chip plain">${NA("hook status() could not be read")}</span>`);
const fieldName = (n) => { const f = FIELDS.find(([id]) => id === `F${n}`); return f ? `F${n} ${f[1]}` : `F${n}`; };

function shell(page, inner) {
  const cur = (k) => (page === k || (page === "pool" && k === "board") ? 'aria-current="page"' : "");
  return `<a class="skip" href="#main" data-skip>Skip to content</a><header><div class="topbar"><a class="brand" href="#/">Breakwater</a>
    <nav class="nav" aria-label="Primary">${NAV.map(([k, l]) => `<a href="#/${k}" ${cur(k)}>${l}</a>`).join("")}</nav>
    </div><div class="ro">Read-only view of Sepolia. No wallet needed.</div></header>
    <main id="main" tabindex="-1">${inner}</main><footer class="footer"><span>BREAKWATER / CONTROL PLANE</span><span>UI design: Gillian Rozario (Figma)</span></footer>
    <nav class="bottomnav" aria-label="Primary (mobile)">${NAV.map(([k, l]) => `<a href="#/${k}" ${cur(k)}><i aria-hidden="true">${cur(k) ? "●" : "·"}</i>${l}</a>`).join("")}</nav>`;
}
function intro(n, label, title, text) {
  return `<div><div class="eyebrow">${n} / ${label}</div><h1>${title}</h1><p class="lede">${text}</p></div>`;
}
function rpcPanel(d) {
  if (!rpcConfigured) return `<section class="card err" role="alert"><h2>RPC not configured</h2><p>Set <span class="mono">SEPOLIA_RPC_URL</span> in <span class="mono">ui/.env</span> (see <span class="mono">.env.example</span>) and restart. Every chain value on this page reads “unavailable” until then.</p></section>`;
  if (d && !d.reachable) return `<section class="card err" role="alert"><h2>Could not reach the Sepolia RPC</h2><p>${esc((d.block?.error || "no answer").replace(/\.+$/, ""))}. Every chain value reads “unavailable” until the RPC answers. Reload to retry.</p></section>`;
  return "";
}
function snapshotLine(v) {
  if (!v.reachable) return `<p class="sub">Snapshot: ${NA()}</p>`;
  const b = v.d.block.value;
  return `<p class="sub">Read at Sepolia block <a href="${ETHERSCAN}/block/${b.number}" target="_blank" rel="noreferrer">${b.number}</a> · ${when(b.timestamp)} · hook ${addrLink(HOOK)} · <button type="button" class="btn small" data-refresh>Refresh</button></p>`;
}

// ---- Landing --------------------------------------------------------------------------------------------------------
const PROOF = [["HR-1", "Issuer announces the next manifest on ENS"], ["HR-2", "Keeper records it: hook PENDING, notice window starts"], ["HR-3", "Announced minter grant lands after the window opens; swaps keep working"], ["HR-4", "Keeper promotes the manifest: ACTIVE"],
  ["I2", "Unannounced minter grant (keeper stopped)"], ["I3b", "Protected swap reverts: ControlDrift"], ["I4", "Keeper quarantines the pool"], ["I6a", "Protected swap reverts: PoolQuarantined"],
  ["I6b", "Same trade on the hookless twin succeeds"], ["A2-3", "LP agent removes its liquidity: exit is never blocked"]];
function landing(v, tx) {
  const rows = tx ? Object.fromEntries(tx.rows.map((r) => [r.id, r])) : {};
  const strip = !v.reachable ? `<section class="strip err" role="alert"><div><span class="lab">Live status</span>${NA(v.d?.block?.error || "RPC not reachable")}</div><button class="btn small" data-refresh>Refresh</button></section>`
    : `<section class="strip" aria-label="Live status of the hook on Sepolia" aria-live="polite">
      <div><span class="lab">Hook state</span>${stateChip(v.state)}</div>
      <div><span class="lab">Active vs live manifest</span>${v.inSync === null ? NA() : v.inSync ? `<span class="ok"><strong>✓ match</strong></span>` : `<span class="bad"><strong>■ differ</strong></span> <span class="sub">live hash is not the active one</span>`}</div>
      ${v.exitNext ? `<div><span class="lab">Next</span>${EXIT_NOTE(v)}</div>` : ""}
      <div class="grow"><span class="lab">Read from Sepolia</span><span class="sub">block ${v.d.block.value.number} · ${when(v.d.block.value.timestamp)}</span></div>
      <a class="btn" href="#/pool">See why</a><button class="btn small" data-refresh>Refresh</button></section>`;
  const proofRows = PROOF.map(([id, label]) => { const r = rows[id] || demoTxs.find((t) => t.id === id); const oc = r?.onchain;
    const st = !oc ? "" : oc.ok ? (oc.status === 1 ? `<span class="ok">✓ status 1</span>` : `<span class="warn">■ reverted (status 0)</span>`) : NA(oc.error);
    return `<tr><td data-l="What">${esc(label)}</td><td data-l="Transaction">${r ? txLink(r.hash) : NA()}</td><td data-l="Receipt">${tx ? st : ""}</td></tr>`; }).join("");
  return shell("home", `<section class="hero"><div class="eyebrow">Uniswap v4 hook · live on Sepolia · read-only view</div><h1 class="display">Breakwater</h1><p class="promise">Say it before you change it.</p>
    <p class="lede">Breakwater is a Uniswap v4 hook that watches a token’s control settings (admins, minters, bridge configuration) and compares them with a manifest the issuer announced on ENS. A change that was announced and waited out is allowed; an unannounced one pauses swaps, and liquidity providers can still withdraw.</p>
    <div class="row"><a class="btn primary" href="#/board">Open the board</a><a class="btn" href="#/pool">See the pool</a><a class="btn" href="#/replays">Watch the replay</a></div></section>
    ${strip}
    <section aria-labelledby="how"><h2 id="how" style="margin-bottom:16px">How it works</h2><ol class="steps3">
      <li><h3>Publish the notice on ENS</h3><p>The issuer writes the next manifest to its ENS text record before touching the token.</p></li>
      <li><h3>Wait out the notice</h3><p>The hook sees the pending manifest and starts a notice window (T = ${SPEC.T} s in the demo, repo config).</p></li>
      <li><h3>The hook allows it or blocks swaps</h3><p>If the live change matches the announcement it becomes active. If not, swaps pause. <span class="never">Liquidity removal is never blocked.</span></p></li></ol></section>
    <section aria-labelledby="proof"><h2 id="proof" style="margin-bottom:16px">Proof</h2><div class="proofgrid">
      <div class="card"><h3>Live demo on Sepolia</h3>${CAP("Labels from docs/evidence/m7-live-demo/README.md. Status is read from Sepolia now.")}
        <div class="table dense cards"><table><thead><tr><th>What happened</th><th>Transaction</th><th>Receipt</th></tr></thead><tbody>${proofRows}</tbody></table></div>
        <div class="row"><a class="btn small" href="#/replays">All ${demoTxs.length} transactions</a></div></div>
      <div class="stack"><div class="card"><h3>Sepolia verifier</h3>${verifier ? `<div class="big-num"><span class="${verifier.failures === 0 ? "ok" : "bad"}">${verifier.checks}</span> checks, ${verifier.failures} failure${verifier.failures === 1 ? "" : "s"}</div><p class="sub">(${verifier.snapshot} snapshot + ${verifier.live} live demo)</p>` : `<div class="big-num">${NA("verify-output.txt could not be read, or its totals do not agree")}</div>`}${CAP("Read from docs/evidence/m5-verify/verify-output.txt (recorded run)")}</div>
        <div class="card"><h3>Unit tests (recorded runs)</h3><div class="table dense"><table><tbody>${TESTS.map((t) => `<tr><td class="m">${t.name}</td><td class="m">${t.ok ? `${t.passed} passed` : NA("test count not found in the evidence file")}</td></tr>`).join("")}</tbody></table></div>${CAP("Read from docs/evidence/docs-final/*-unit-tests.txt (recorded run at c0ff626). A later run is described in docs/coverage-matrix.md.")}</div></div></div></section>`);
}

// ---- Board ----------------------------------------------------------------------------------------------------------
const skeleton = (cols, rows = 3) => Array.from({ length: rows }, () => `<tr aria-hidden="true">${Array.from({ length: cols }, () => `<td><span class="sk"></span></td>`).join("")}</tr>`).join("");
function boardLoading() {
  return shell("board", `${intro("01", "MONITOR", "Pool board", "Monitor protected pools, control changes and withdrawal status.")}
    <div class="row"><h2 class="grow">Protected pools</h2><a class="btn" href="#/replays">Open replays</a></div><p class="load" role="status">Reading chain…</p>
    <div class="table"><table><thead><tr><th>Token</th><th>Mode</th><th>State</th><th>Changed field</th><th>Window</th><th>Last event</th><th>Withdrawals</th></tr></thead><tbody>${skeleton(7)}</tbody></table></div>`);
}
function board(v) {
  const s = v.state;
  let changed = NA("no Quarantined event read"), window_ = `<span class="pill">${v.reachable ? "—" : NA()}</span>`;
  const q = v.d?.quarantine;
  if (v.reachable && s === "ACTIVE") changed = "—";
  else if (v.reachable && q?.ok && q.value) changed = esc(fieldName(q.value.field));
  else if (v.reachable && q && !q.ok) changed = NA(q.error);
  if (v.pending && v.now) window_ = `<span class="pill" data-countdown="${Number(v.st.pendingFirstSeen) + SPEC.T}">${mmss(Number(v.st.pendingFirstSeen) + SPEC.T - v.now)}</span>`;
  else if (s === "QUARANTINED" && v.exitDeadline && v.now) window_ = v.exitNext ? `<span class="pill" title="Reopen window ended at ${when(v.exitDeadline)} (Q from repo spec)">window closed</span>` : `<span class="pill" data-countdown="${v.exitDeadline}">${mmss(v.exitDeadline - v.now)}</span> ${CAP("to exit-only")}`;
  const mode = v.reachable ? (v.d.mode.ok ? (Number(v.d.mode.value) === 0 ? "Managed" : "Snapshot · issuer not adopted") : NA(v.d.mode.error)) : NA();
  const last = v.lastEvent ? `<span title="Latest hook event (${esc(v.lastEvent.name)}), block ${v.lastEvent.block}. The hook does not store poke times.">${when(v.lastEvent.ts).slice(11, 19)} UTC</span>` : NA("no hook event read; the hook does not store poke times");
  const err = v.reachable ? "" : `<section class="card err" role="alert"><h2>RPC unavailable</h2><p>${esc((v.d?.block?.error || "no answer").replace(/\.+$/, ""))}. Chain values read “unavailable”. Reload to retry.</p></section>`;
  return shell("board", `${intro("01", "MONITOR", "Pool board", "Monitor protected pools, control changes and withdrawal status.")}
    <div class="row"><h2 class="grow">Protected pools</h2><a class="btn" href="#/replays">Open replays</a></div>${rpcConfigured ? err : rpcPanel(v.d)}
    <div class="table cards"><table><thead><tr><th>Token</th><th>Mode</th><th>State</th><th>Changed field</th><th>Window</th><th>Last event</th><th>Withdrawals</th></tr></thead><tbody>
      <tr><td class="tk"><a class="tok" href="#/pool" style="text-decoration:none">${ENS_NAME}</a><div class="sub">ReplayGALA ${short(TOKEN)}</div></td>
      <td data-l="Mode"><span class="chip plain">${mode}</span></td>
      <td data-l="State">${stateChip(s)}${v.exitNext ? `<div>${EXIT_NOTE(v)}</div>` : ""}</td>
      <td class="m" data-l="Changed field">${changed}</td><td data-l="Window">${window_}</td>
      <td class="m" data-l="Last event">${last}</td>
      <td data-l="Withdrawals" title="README: the hook has no remove-liquidity permission, so it never blocks removal">never blocked by the hook</td></tr></tbody></table></div>
    <p>One pool is listed: the MANAGED hook on Sepolia. <a href="#/pool">Open the pool</a> to see what a poke would do and how to send one from a terminal.</p>${snapshotLine(v)}`);
}

function compare(v) {
  const ens = v.d?.ens?.ok ? v.d.ens.value : null;
  const m = ens && /^bw1:(0x[0-9a-f]{64}):(0x[0-9a-f]{64}):(0x[0-9a-f]{64})$/i.exec(ens);
  const named = m ? m[1].toLowerCase() : null;
  const eq = (a, b) => (a && b ? (a.toLowerCase() === b.toLowerCase() ? `<span class="ok">✓ same</span>` : `<span class="bad">■ differs</span>`) : NA());
  const act = v.active, live = v.live;
  return `<section class="card"><h2>Announced vs active vs live</h2>${CAP("Swap hash named in the ENS record, stored by the hook, and recomputed from the token now")}
    <div class="table dense cards"><table><thead><tr><th>Source</th><th>Swap hash</th><th>Compared with active</th></tr></thead><tbody>
    <tr><td data-l="Source">ENS manifest (announced)</td><td data-l="Swap hash">${named ? H(named) : NA(ens ? "record is not in the bw1 format" : v.d?.ens?.error)}</td><td data-l="Compared">${eq(named, act)}</td></tr>
    <tr><td data-l="Source">Hook active (stored)</td><td data-l="Swap hash">${act ? H(act) : NA()}</td><td data-l="Compared">—</td></tr>
    <tr><td data-l="Source">Live (token now)</td><td data-l="Swap hash">${live ? H(live) : NA(v.d?.live?.error)}</td><td data-l="Compared">${eq(live, act)}</td></tr></tbody></table></div></section>`;
}
// ---- Pool detail ----------------------------------------------------------------------------------------------------
function poolMessage(v) {
  if (!v.reachable || !v.state) return "Pool state unavailable: the hook could not be read.";
  const st = v.st, q = v.d.quarantine?.ok ? v.d.quarantine.value : null;
  switch (v.state) {
    case "ACTIVE": return v.inSync === false ? "Active: live fields differ from the active manifest; the next poke decides." : v.inSync ? "Active: live fields match the active manifest." : "Active: the live fields could not be read.";
    case "PENDING": return `Pending: a change was announced; window closes in <span data-countdown="${Number(st.pendingFirstSeen) + SPEC.T}">${mmss(Number(st.pendingFirstSeen) + SPEC.T - v.now)}</span>.`;
    case "QUARANTINED": return `Quarantined: ${q ? esc(fieldName(q.field).slice(3).toLowerCase().replace(/_/g, " ")) : "a control field"} changed with no notice. Swaps paused. Withdrawals open.`;
    default: return "Exit only: swaps and adds are paused for good. Withdrawals open.";
  }
}
const evReason = (e) => {
  const a = e.args || {};
  switch (e.name) {
    case "Quarantined": return `${fieldName(Number(a.field))} drifted`;
    case "ManifestCancelled": return ["reverted to active", "expired", "replaced"][Number(a.reason)] ?? `reason ${a.reason}`;
    case "ManifestPending": return `swap hash ${short(a.swapHash)}`;
    case "ManifestActivated": return `swap hash ${short(a.swapHash)}`;
    case "Reopened": return `swap hash ${short(a.swapHash)}`;
    default: return "—";
  }
};
function agentLog(v) {
  if (!v.reachable) return `<section class="card"><h2>Agent log</h2><p>${NA()}</p></section>`;
  const ev = v.d.events;
  if (!ev?.ok) return `<section class="card"><h2>Agent log</h2><p>${NA(ev?.error)}</p></section>`;
  const rows = [...ev.value].reverse().slice(0, 12);
  return `<section class="card"><h2>Agent log</h2>${CAP("Hook events read from chain, newest first. Keeper and LP-agent decisions that emit no event are not logged on chain.")}
    ${rows.length ? `<div class="table dense cards compact" style="border:0"><table><thead><tr><th>Time · block</th><th>Event</th><th>Transaction</th></tr></thead><tbody>${rows.map((e) => `<tr><td class="m" data-l="Time · block">${when(e.ts).slice(11, 19)}<br>${e.block}</td><td data-l="Event"><strong class="m" style="font-size:12px">${esc(e.name)}</strong><br>${esc(evReason(e))}</td><td data-l="Transaction">${txLink(e.tx)}</td></tr>`).join("")}</tbody></table></div>` : `<p>No hook events yet since deploy (block ${HOOK_DEPLOY_BLOCK_TXT}).</p>`}</section>`;
}
const HOOK_DEPLOY_BLOCK_TXT = "12278181";
function timeline(v) {
  const ev = v.events;
  if (!v.reachable || !ev) return `<section class="card"><h2>Timeline</h2><p>${NA(v.d?.events?.error)}</p></section>`;
  const keep = ev.filter((e) => ["Quarantined", "Reopened", "ExitOnly", "ManifestActivated"].includes(e.name)).reverse();
  return `<section class="card"><h2>Timeline</h2>${CAP("State changes from hook events")}${keep.length ? keep.map((e) => `<div class="mono" style="font-size:12px;line-height:17px">${esc(e.name)}${e.name === "Quarantined" ? `(F${Number(e.args.field)})` : ""} · ${when(e.ts)} · ${txLink(e.tx)}</div>`).join("") : "<p>No state changes yet.</p>"}</section>`;
}
function poolLoading() {
  return shell("pool", `<div><div class="eyebrow">01 / MONITOR&nbsp;&nbsp;/&nbsp;&nbsp;POOL DETAIL</div><h1>${ENS_NAME}</h1><p class="load" role="status">Reading chain…</p></div>
    <div class="cols"><section class="card"><h2>Field comparison</h2><div class="table dense"><table><tbody>${skeleton(7, 6)}</tbody></table></div></section><section class="card"><h2>Manifest hashes</h2><span class="sk" style="width:100%"></span><span class="sk" style="width:80%"></span></section></div>`);
}
function pokeCard(v) {
  const I4 = demoTxs.find((t) => t.id === "I4"), A26 = demoTxs.find((t) => t.id === "A2-6");
  const dry = `node packages/keeper/bin/keeper.mjs --hook ${HOOK} --spec contracts/config/gala-managed-sepolia.json --rpc "$SEPOLIA_RPC_URL" --once`;
  const live = `cast send ${HOOK} "poke()" --rpc-url "$SEPOLIA_RPC_URL" --account <your-foundry-keystore-account>`;
  const next = v.exitNext ? "As read now, a poke by anyone records EXIT_ONLY (see the note above)." : v.state ? `Current stored state: ${v.state}.` : "";
  return `<section class="card"><h2>Poke and reopen</h2><p>Nobody has to be an owner: <code>poke()</code> and <code>reopen()</code> can be called by anyone, and the hook changes state only when someone calls one. This page cannot send them. ${next}</p>
    ${TERM("1. See what a poke would do (sends nothing)", dry, "Dry-run is the keeper’s default. Needs <code>npm ci</code> in the repo root. Output on 2026-12-06: <code>would send poke() … Q elapsed → EXIT_ONLY</code>.")}
    ${TERM("2. Send a real poke", live, "Sends a real Sepolia transaction from <b>your own</b> funded key, which this page never sees. On this hook it is irreversible: it records EXIT_ONLY. Only the owner of the demo should do this.")}
    <p class="sub">Real examples from the evidence: the keeper’s poke that quarantined the pool (I4) ${I4 ? txLink(I4.hash) : NA()}; the keeper’s reopen (A2-6) ${A26 ? txLink(A26.hash) : NA()}. ${v.exitNext ? "<code>reopen()</code> is no longer possible on this hook: Q has elapsed." : ""}</p></section>`;
}
function pool(v) {
  const d = v.d; const st = v.st; const mask = SPEC.fieldMask;
  const minters = d?.minters;
  const bitOn = (id) => id[0] === "F" && ((SPEC.fieldMask >> Number(id.slice(1))) & 1);
  const watched = FIELDS.filter(([id]) => bitOn(id));
  const ignored = FIELDS.filter(([id]) => !bitOn(id)).map(([id]) => id).join(", ");
  const rows = watched.map(([id, name]) => {
    let status = NA(), hl = "";
    if (v.inSync === true) status = `<span class="ok">✓ match</span>`;
    else if (v.inSync === false) { status = `<span class="bad">■ changed</span>`; hl = "hl"; }
    const live = id === "F2" ? (minters?.ok ? `${minters.value.length} minters (listed below)` : NA(minters?.error)) : NA("the hook exposes one swap hash, not per-field values");
    return `<tr class="${hl}"><td class="m" data-l="ID">${id}</td><td class="m" data-l="Field">${name}</td><td class="m" data-l="Live (chain)">${live}</td><td data-l="Status (whole-pool swap hash)">${status}</td></tr>`;
  }).join("");
  const hashRow = (k, val) => `<dt>${k}</dt><dd>${val ?? NA()}</dd>`;
  const pend = v.pending;
  const ensBad = v.reachable && d?.ens && !d.ens.ok;
  const q = d?.quarantine?.ok ? d.quarantine.value : null;
  return shell("pool", `<div><div class="eyebrow">01 / MONITOR&nbsp;&nbsp;/&nbsp;&nbsp;POOL DETAIL</div>
    <div class="row" style="margin-top:8px"><h1 class="grow" style="margin:0">${ENS_NAME}</h1>${stateChip(v.state)}<a class="btn" href="#/coverage">Open coverage</a></div>
    <p class="banner" style="margin-top:8px" aria-live="polite">${poolMessage(v)}</p>
    ${v.state === "QUARANTINED" && q ? `<div class="mono sub" style="margin-top:6px">${esc(fieldName(q.field))} · from the latest Quarantined event, block ${q.block}, quarantined ${when(st.quarantinedAt)}</div>` : ""}
    ${v.exitNext ? `<div class="card soft" style="margin-top:12px"><strong>${EXIT_NOTE(v)}</strong><span>Computed from chain values: block time ${when(v.now)} is past quarantinedAt + Q (${when(v.exitDeadline)}; Q = ${SPEC.Q} s, repo spec). The stored state is still QUARANTINED; anyone’s next poke records EXIT_ONLY.</span></div>` : ""}
    ${ensBad ? `<p class="banner bad" style="font-size:16px;line-height:22px;margin-top:8px">Manifest unavailable — promotions blocked; swaps continue only while control matches the active manifest.</p>` : ""}</div>${rpcPanel(d)}
    <div class="cols"><div class="stack">
      <section class="card" style="padding:0;gap:0"><div style="padding:12px"><h2>Monitored fields</h2>${CAP("Which fields this pool watches comes from fieldMask in the repo spec. The status compares the whole-pool swap hash, not each field.")}</div>
        <div class="table dense cards" style="border:0;border-top:1px solid var(--rule)"><table><thead><tr><th>ID</th><th>Field</th><th>Live (chain)</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="row" style="padding:12px;border-top:1px solid var(--rule)"><span class="sub grow">Not monitored by this pool (fieldMask ${SPEC.fieldMask}, repo spec): ${ignored}</span>
          <button class="btn small" data-copy="${esc(v.active || "")}" ${v.active ? "" : "disabled"}>Copy active hash</button><button class="btn small" data-copy="${esc(v.live || "")}" ${v.live ? "" : "disabled"}>Copy live hash</button></div></section>
      <section class="card"><h2>Live minter set (F2)</h2>${CAP("MINTER_ROLE members of the token, read from chain. The expected set is not exposed by the hook.")}
        ${minters?.ok ? `<div class="mono" style="font-size:12px;line-height:17px">${minters.value.map((a) => addrLink(a)).join(" · ")}</div>` : `<p>${NA(minters?.error)}</p>`}</section>
      <section class="card"><h2>Pool spec</h2>${CAP("From contracts/config/gala-managed-sepolia.json in this repo, not read from chain, except specHash.")}
        <div class="mono" style="font-size:13px;line-height:18px"><span class="nw">T ${SPEC.T} s</span> · <span class="nw">Q ${SPEC.Q} s</span> · <span class="nw">P ${SPEC.P} s</span> · <span class="nw">G ${SPEC.G} s</span><br>Velocity window: ${SPEC.velocityWindow} s · Base fee: ${(SPEC.baseFeePips / 10000).toFixed(2)}% · fieldMask ${SPEC.fieldMask} (F2 only)<br><span style="overflow-wrap:anywhere">specHash (chain): ${d?.specHash?.ok ? H(d.specHash.value) : NA()}</span></div></section>
      ${pokeCard(v)}
    </div><div class="stack">
      ${compare(v)}
      <section class="card"><h2>Manifest hashes</h2><dl class="kv">
        ${hashRow("Active", st ? H(v.active) : null)}${hashRow("Live", v.live ? H(v.live) : null)}
        ${hashRow("Match", v.inSync === null ? null : v.inSync ? `<span class="ok">✓ live = active</span>` : `<span class="bad">■ live ≠ active</span>`)}
        ${hashRow("Trip hash", st ? H(st.activeTripHash) : null)}</dl>${d?.live && !d.live.ok ? `<p class="sub">Live hash: ${esc(d.live.error)}</p>` : ""}</section>
      <section class="card"><h2>Pending manifest</h2>${!v.reachable || !st ? `<p>${NA()}</p>` : !pend ? `<p>None. The pending slot is empty.</p>` : `<dl class="kv">
        ${hashRow("Swap hash", H(pend.pendingSwapHash))}${hashRow("Trip hash", H(pend.pendingTripHash))}${hashRow("First seen", when(pend.pendingFirstSeen))}${hashRow("Last seen", when(pend.pendingLastSeen))}</dl>`}
        ${st ? `<dl class="kv">${hashRow("Quarantined at", Number(st.quarantinedAt) ? when(st.quarantinedAt) : "—")}${hashRow("Last reopened", Number(st.reopenedAt) ? when(st.reopenedAt) : "never")}</dl>` : ""}</section>
      <section class="card"><h2>ENS manifest</h2><div class="mono" style="font-size:12px">breakwater.manifest · ${ENS_NAME}</div>
        <div class="code">${d?.ens?.ok ? esc(d.ens.value) : d?.ens ? `unavailable (${esc(d.ens.error)})` : "unavailable"}</div>${d?.ens?.ok ? `<div><button type="button" class="btn small" data-copy="${esc(d.ens.value)}">Copy record</button></div>` : ""}
        <div class="sub">Resolver ${addrLink(RESOLVER)}</div><a class="btn" href="https://sepolia.app.ens.domains/${ENS_NAME}" target="_blank" rel="noreferrer">View in ENS app ↗</a></section>
      ${agentLog(v)}${timeline(v)}
    </div></div>${snapshotLine(v)}`);
}

// ---- Replays --------------------------------------------------------------------------------------------------------
function replays(v, tx) {
  const byId = Object.fromEntries(tx.rows.map((r) => [r.id, r]));
  const outcome = (r) => (!r ? NA("tx not in the evidence list") : !r.onchain.ok ? NA(r.onchain.error) : r.onchain.status === 1 ? { t: "Succeeded", c: "var(--ink)" } : { t: "Reverted", c: "var(--ink)" });
  const card = (n, title, r, errText, poolId, guarded = false) => {
    let o = outcome(r); const isObj = o && typeof o === "object";
    // A revert in the pool WITH the hook is the hook doing its job: neutral accent, a glyph and words, so colour alone never says "error" or "success".
    if (isObj && guarded && o.t === "Reverted") o = { t: "Blocked as intended", c: "var(--primary-text)", glyph: "⛨ ", note: "Transaction status 0 on Sepolia: the hook refused the swap." };
    return `<section class="card"><div class="sub">POOL ${n}</div><h2>${title}</h2>
      <p class="result" style="color:${isObj ? o.c : "inherit"}">${isObj ? (o.glyph || (o.t === "Reverted" ? "■ " : "")) + o.t : "○ Outcome " + o}</p>${isObj && o.note ? `<p class="sub">${o.note}</p>` : ""}<hr>
      <div style="font-size:12px;font-weight:600">Decoded error</div><div class="mono" style="font-size:16px;line-height:22px">${errText}</div>
      <div class="sub">pool ${short(poolId)} · ${r ? `tx ${txLink(r.hash)} · block ${r.onchain.ok ? r.onchain.block : r.block}` : NA()}</div></section>`;
  };
  const hookless = byId["I6b"], prot = byId["I6a"];
  const trs = tx.rows.map((r) => {
    const oc = r.onchain.ok ? (r.onchain.status === 1 ? `<span class="ok">✓ status 1</span>` : `<span class="warn">■ status 0 (reverted)</span>`) : NA(r.onchain.error);
    const agree = r.onchain.ok ? (r.onchain.status === r.recordedStatus ? "" : ` <span class="bad">differs from M7 evidence (${r.recordedStatus})</span>`) : "";
    return `<tr><td class="m" data-l="#">${esc(r.id)}</td><td data-l="Step">${esc(r.step)}</td><td data-l="Transaction">${txLink(r.hash)}</td><td class="m" data-l="Block">${r.onchain.ok ? r.onchain.block : r.block}</td><td data-l="Receipt">${oc}${agree}</td></tr>`;
  }).join("");
  return shell("replays", `${intro("02", "COMPARE", "Replays", "Compare the same testnet replay across a hookless pool and a Breakwater pool.")}${rpcPanel(v.d)}
    <div class="row"><h2 class="grow">Unannounced minter grant, Sepolia, 2026-12-06</h2></div>
    <p class="eyebrow">Recorded run on Sepolia. Transaction status is read from Sepolia now. The decoded error is from docs/evidence/m7-live-demo/README.md (REPO), not decoded here. Only the ReplayGALA replay was run on Sepolia.</p>
    <div class="twin">${card("01", "Hookless pool", hookless, "none: the swap succeeded", POOL_HOOKLESS)}${card("02", "Breakwater pool", prot, "PoolQuarantined()", POOL_PROTECTED, true)}</div>
    <section id="recorded" class="stack"><h2>Demo transactions (${tx.rows.length})</h2>${tx.rows.length ? "" : `<p>No demo transactions listed.</p>`}<div class="table cards"><table><thead><tr><th>#</th><th>Step</th><th>Transaction</th><th>Block</th><th>Receipt on Sepolia</th></tr></thead><tbody>${trs}</tbody></table></div></section>`);
}

// ---- Coverage: docs/coverage-matrix.md, parsed at build time ---------------------------------------------------------
function coverage() {
  const m = matrix;
  if (!m) return shell("coverage", `${intro("03", "SCOPE", "Coverage", "What Breakwater blocks or bounds in a protected pool.")}<section class="card err" role="alert"><h2>Coverage matrix unavailable</h2><p>docs/coverage-matrix.md could not be read or its tables were not found. Nothing is shown rather than a guess.</p></section>`);
  return shell("coverage", `${intro("03", "SCOPE", "Coverage", "What Breakwater blocks or bounds in a protected pool, pattern by pattern.")}
    ${CAP("Source: docs/coverage-matrix.md in this repo (REPO)" + (m.status ? ", status " + esc(m.status.replace(/\.$/, "")) : "") + ". Every claim is labelled there TESTED (LOCAL), TESTED (FORK) or DEMONSTRATED (SEPOLIA).")}
    <div class="table cards"><table><thead><tr><th>Pattern</th><th>Field</th><th>Result in a protected pool</th><th>Evidence and label</th></tr></thead><tbody>
      ${m.patterns.map(([a, b, c, d]) => `<tr><td data-l="Pattern"><span class="cell">${md(a)}</span></td><td class="m" data-l="Field"><span class="cell">${md(b)}</span></td><td data-l="Result"><span class="cell">${md(c)}</span></td><td data-l="Evidence"><span class="cell">${md(d)}</span></td></tr>`).join("")}</tbody></table></div>
    <h2>Behaviour</h2>
    <div class="table cards"><table><thead><tr><th>Behaviour</th><th>Evidence and label</th></tr></thead><tbody>
      ${m.behaviours.map(([a, b]) => `<tr><td data-l="Behaviour"><span class="cell">${md(a)}</span></td><td data-l="Evidence"><span class="cell">${md(b)}</span></td></tr>`).join("")}</tbody></table></div>
    <section class="card"><h2>Not claimed</h2>${CAP("From docs/coverage-matrix.md")}<ul class="limits">${m.notClaimed.map((l) => `<li>${md(l)}</li>`).join("")}</ul></section>`);
}

// ---- Issuer (read-only): the ENS notice, plus the real commands to publish one -------------------------------------------
const DNS_NAME = "0x0f627265616b77617465722d64656d6f0365746800"; // dnsName("breakwater-demo.eth"), docs/evidence/m7-live-demo/demo-env.zsh
const TRY_VECTOR = `node -e 'const v=require("./packages/fingerprint/vectors.json").cases.find(c=>c.name==="all-masked-accesscontrol-u0");require("fs").writeFileSync("my-token.json",JSON.stringify({spec:v.spec,raw:v.raw}))'`;
function issuer(v) {
  const d = v.d, rec = d?.ens?.ok ? d.ens.value : null;
  const m = rec && /^bw1:(0x[0-9a-f]{64}):(0x[0-9a-f]{64}):(0x[0-9a-f]{64})$/i.exec(rec);
  const same = (a, b) => (a && b ? (a.toLowerCase() === b.toLowerCase() ? `<span class="ok">✓ equals the hook’s</span>` : `<span class="bad">■ differs from the hook’s</span>`) : NA());
  const HR1 = demoTxs.find((t) => t.id === "HR-1");
  return shell("issuer", `${intro("04", "PUBLISH", "Issuer", "How an issuer announces a change. This page only reads ENS; publishing is done from a terminal.")}${rpcPanel(d)}
    <section class="card"><h2>Current notice on ENS</h2>${CAP("Read from Sepolia now through the resolver")}
      <dl class="kv"><dt>ENS name</dt><dd>${ENS_NAME}</dd><dt>Resolver</dt><dd>${addrLink(RESOLVER)}</dd><dt>Text record</dt><dd>breakwater.manifest</dd>
      <dt>Record</dt><dd>${rec ? `<span class="hash"><code title="${esc(rec)}">${esc(rec.slice(0, 16))}…</code><button type="button" class="copy" data-copy="${esc(rec)}" aria-label="Copy the full ENS record">Copy</button></span>` : NA(d?.ens?.error)}</dd>
      ${m ? `<dt>Swap hash</dt><dd>${H(m[1])} ${same(m[1], v.active)}</dd><dt>Trip hash</dt><dd>${H(m[2])} ${same(m[2], v.st?.activeTripHash)}</dd><dt>Spec hash</dt><dd>${H(m[3])} ${same(m[3], d?.specHash?.ok ? d.specHash.value : null)}</dd>` : ""}</dl>
      <p class="sub">Format bw1:swapHash:tripHash:specHash (packages/fingerprint/src/manifest.ts).</p></section>
    <section class="card"><h2>Publish a notice</h2><p>An issuer computes the fingerprint offline, checks what a publish would do, then writes the record to ENS. The first two commands send nothing and need no key. The last one is a real transaction from the ENS owner’s own key; this page never sees a key.</p>
      ${TERM("1. Make a fields file", TRY_VECTOR, "Your own token needs a file <code>{ spec, raw }</code> (shape: tools/bw-cli/README.md). This line builds one from a test vector so you can try the next two steps. Run from the repo root after <code>npm ci</code>.")}
      ${TERM("2. Compute the fingerprint (offline)", "node tools/bw-cli/bin/bw.mjs fingerprint --from-fields my-token.json", "Prints the field hashes, the swap and trip hashes and the 204-character manifest.")}
      ${TERM("3. See what a publish would do (dry run)", "node tools/bw-cli/bin/bw.mjs publish --name plain.issuer.eth --from-fields my-token.json --dry-run", "Prints the two <code>setText</code> calls and sends nothing. <code>bw</code> has no live publish yet.")}
      ${TERM("4. Publish for real: needs the ENS owner’s key", `cast send ${RESOLVER} "setText(bytes,string,string)" ${DNS_NAME} breakwater.manifest "<manifest from step 3>" --account <your-foundry-keystore-account> --rpc-url "$SEPOLIA_RPC_URL"`, `Sends a real Sepolia transaction that changes the notice. Real example from the evidence (HR-1, issuer publishes M3): ${HR1 ? txLink(HR1.hash) : NA()}`)}</section>${snapshotLine(v)}`);
}

// ---- Docs: every command here was run or checked against the repo --------------------------------------------------------
function docs() {
  const rpc = '--rpc-url "$SEPOLIA_RPC_URL"';
  const stat = `cast call ${HOOK} "status()((uint8,bytes32,bytes32,bytes32,bytes32,uint64,uint64,uint64,uint64))" ${rpc}`;
  const live = `cast call ${HOOK} "liveSwapHash()(bytes32)" ${rpc}`;
  const ens = `cast call ${RESOLVER} "resolve(bytes,bytes)(bytes)" ${DNS_NAME} $(cast calldata "text(bytes32,string)" ${ENS_NODE} breakwater.manifest) ${rpc}`;
  return shell("docs", `${intro("05", "REFERENCE", "Docs", "Commands that exist in this repo. Read-only ones first.")}<div class="docs">
    <nav class="card" aria-label="On this page"><h2>On this page</h2><a href="#/docs" data-scroll="read">Read the hook</a><a href="#/docs" data-scroll="finger">Fingerprint and publish</a><a href="#/docs" data-scroll="agents">Keeper and LP exit agent</a><a href="#/docs" data-scroll="tests">Run the tests</a><a href="#/docs" data-scroll="claim">What is not built or claimed</a></nav>
    <section class="card big"><h2 class="t">Quickstart</h2>
      <p>Needs Node 24 and the repo checked out. Install once from the repo root (no keys, no network beyond npm):</p>${TERM("Install", "npm ci", "")}
      <h2 id="read" tabindex="-1">Read the hook (read-only, needs <code>cast</code> and a Sepolia RPC URL)</h2>
      <p>These are the same reads this page makes. <code>SEPOLIA_RPC_URL</code> is your own RPC URL.</p>
      ${TERM("State, hashes, quarantine time", stat, "Order: state (0 ACTIVE, 1 PENDING, 2 QUARANTINED, 3 EXIT_ONLY), active swap hash, active trip hash, pending swap hash, pending trip hash, pendingFirstSeen, pendingLastSeen, quarantinedAt, reopenedAt.")}
      ${TERM("Live swap hash (recomputed from the token now)", live, "")}${TERM("The ENS notice", ens, "Returns the record ABI-encoded.")}
      <h2 id="finger" tabindex="-1">Fingerprint and publish</h2><p>The <code>bw</code> CLI has two commands: <code>fingerprint</code> and <code>publish --dry-run</code>. Both are offline and keyless. The steps, with a way to try them, are on the <a href="#/issuer">Issuer page</a>.</p>
      <h2 id="agents" tabindex="-1">Keeper and LP exit agent</h2><p>Both are dry-run by default: they simulate and log, and sign nothing. Sending needs a key in the environment and <code>--yes-live</code>.</p>
      ${TERM("Keeper, one dry-run block against the MANAGED hook", `node packages/keeper/bin/keeper.mjs --hook ${HOOK} --spec contracts/config/gala-managed-sepolia.json --rpc "$SEPOLIA_RPC_URL" --once`, "Reads the hook and ENS, then logs what it would send. See <code>packages/keeper/README.md</code>.")}
      ${TERM("Both agents, usage", "node packages/keeper/bin/keeper.mjs --help\nnode packages/lp-exit-agent/bin/lp-exit-agent.mjs --help", "")}
      <h2 id="tests" tabindex="-1">Run the tests</h2>
      ${TERM("TypeScript packages", "npm test", "Runs every workspace’s tests (fingerprint, mock-chain, keeper, lp-exit-agent, bw-cli).")}
      ${TERM("Contracts (Foundry)", "cd contracts && forge build && forge test", "The default profile. Other profiles: <code>FOUNDRY_PROFILE=pending|m3|integration forge test</code> (README.md).")}
      ${TERM("Re-check the Sepolia claims", "zsh docs/evidence/m5-verify/run-verify.zsh", "Read-only. Asks for an RPC URL without echoing it, then rewrites docs/evidence/m5-verify/verify-output.txt.")}
      <h2 id="claim" tabindex="-1">What is not built or claimed</h2>
      <ul class="limits"><li>An MCP server is not built (README, “Build status”), so there is no MCP configuration here.</li><li>This UI sends no transaction and holds no key.</li>${(matrix?.notClaimed || []).map((l) => `<li>${md(l)}</li>`).join("")}</ul></section></div>`);
}

// ---- render ---------------------------------------------------------------------------------------------------------
const app = document.getElementById("app");
let cache = null, txCache = null, timer = null;

function tick() {
  if (!cache?.d?.block?.ok) return;
  const base = Number(cache.d.block.value.timestamp), t0 = cache.at;
  const now = base + (Date.now() - t0) / 1000;
  document.querySelectorAll("[data-countdown]").forEach((el) => { el.textContent = mmss(Number(el.dataset.countdown) - now); });
}
let refocus = null; // a function returning the element to put keyboard focus back on after a re-render triggered from a control (Refresh, issuer step)
async function render() {
  const r = route();
  if (r === "home") {
    if (!cache) { app.innerHTML = shell("home", `<p class="load" role="status">Reading chain…</p>`); cache = { d: await readAll(), at: Date.now() }; }
    if (!txCache) txCache = await readTxReceipts();
    app.innerHTML = landing(derive(cache.d), txCache);
  } else if (r === "coverage") app.innerHTML = coverage();
  else if (r === "docs") app.innerHTML = docs();
  else {
    if (!cache) { app.innerHTML = r === "pool" ? poolLoading() : r === "board" ? boardLoading() : shell(r, `<p class="load" role="status">Reading chain…</p>`); window.__loading = true; }
    if (!cache) { const d = await readAll(); cache = { d, at: Date.now() }; }
    window.__loading = false;
    const v = derive(cache.d);
    if (r === "replays") { if (!txCache) txCache = await readTxReceipts(); app.innerHTML = replays(v, txCache); }
    else app.innerHTML = r === "pool" ? pool(v) : r === "issuer" ? issuer(v) : board(v);
  }
  document.title = `Breakwater · ${r}`;
  const keep = refocus; refocus = null;
  if (keep) keep()?.focus({ preventScroll: true }); else window.scrollTo(0, 0);
  window.__ready = true;
}
document.addEventListener("click", (e) => {
  const rf = e.target.closest("[data-refresh]"); if (rf) { const i = [...document.querySelectorAll("[data-refresh]")].indexOf(rf); refocus = () => document.querySelectorAll("[data-refresh]")[i]; cache = null; txCache = null; window.__ready = false; render(); return; }
  const sk = e.target.closest("[data-skip]"); if (sk) { e.preventDefault(); document.getElementById("main")?.focus(); return; }
  const sc = e.target.closest("[data-scroll]"); if (sc) { e.preventDefault(); const el = document.getElementById(sc.dataset.scroll); el?.scrollIntoView(); el?.focus({ preventScroll: true }); return; }
  const cp = e.target.closest("[data-copy]"); if (cp && cp.dataset.copy) { navigator.clipboard?.writeText(cp.dataset.copy).then(() => { const o = cp.textContent; cp.textContent = "Copied"; setTimeout(() => (cp.textContent = o), 1200); }).catch(() => {}); }
});
addEventListener("hashchange", () => { window.__ready = false; render(); });
clearInterval(timer); timer = setInterval(tick, 1000);
render();
