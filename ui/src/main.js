import "@fontsource/bricolage-grotesque/600.css";
import "@fontsource/public-sans/400.css";
import "@fontsource/public-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./style.css";
import { readAll, readTxReceipts, rpcConfigured, demoTxs } from "./chain.js";
import { HOOK, TOKEN, ENS_NAME, ETHERSCAN, SPEC, STATES, FIELDS, POOL_PROTECTED, POOL_HOOKLESS, HOOK_DEPLOY_TX } from "./config.js";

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
  return `<a class="skip" href="#main" data-skip>Skip to content</a><header class="topbar"><a class="brand" href="#/">Breakwater</a>
    <nav class="nav" aria-label="Primary">${NAV.map(([k, l]) => `<a href="#/${k}" ${cur(k)}>${l}</a>`).join("")}</nav>
    <span class="net-tag" title="No wallet, no transactions: this build only reads Sepolia">Sepolia · read-only</span></header>
    <main id="main" tabindex="-1">${inner}</main><footer class="footer"><span>BREAKWATER / CONTROL PLANE</span><span>UI design: Figma file by TBD (designer name to be added)</span></footer>
    <nav class="bottomnav" aria-label="Primary (mobile)">${NAV.map(([k, l]) => `<a href="#/${k}" ${cur(k)}><i>${cur(k) ? "●" : "·"}</i>${l}</a>`).join("")}</nav>`;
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
  return `<p class="sub">Read at Sepolia block <a href="${ETHERSCAN}/block/${b.number}" target="_blank" rel="noreferrer">${b.number}</a> · ${when(b.timestamp)} · hook ${addrLink(v.d.hook?.address || HOOK)} ${v.d.hook?.source === "ens" ? CAP("from ENS record breakwater.hook") : CAP("configured fallback: ENS record breakwater.hook not set")} · <button type="button" class="btn small" data-refresh>Refresh</button></p>`;
}

// ---- Landing --------------------------------------------------------------------------------------------------------
const PROOF = [["HR-1", "Issuer announces the next manifest on ENS"], ["HR-2", "Keeper records it: hook PENDING, notice window starts"], ["HR-3", "Announced minter grant lands after the window opens; swaps keep working"], ["HR-4", "Keeper promotes the manifest: ACTIVE"],
  ["I2", "Unannounced minter grant (keeper stopped)"], ["I3b", "Protected swap reverts: ControlDrift"], ["I4", "Keeper quarantines the pool"], ["I6a", "Protected swap reverts: PoolQuarantined"],
  ["I6b", "Same trade on the hookless twin succeeds"], ["A2-3", "LP agent removes its liquidity: exit is never blocked"]];
const TESTS = [["fingerprint", 463], ["mock-chain", 381], ["bw-cli", 203], ["keeper", 270], ["lp-exit-agent", 53]];
// Agents block: the keeper and the LP exit agent, discovered from the issuer's own ENS name. Every value is resolved live.
function agentsBlock(v) {
  const intro = `<p>Anyone can discover and verify the agents’ addresses from the issuer’s own name: <span class="mono">${esc(ENS_NAME)}</span> names them as subnames, so you do not have to trust an address pasted in a README.</p>`;
  if (!v.reachable) return `<section class="card" aria-labelledby="agents"><h2 id="agents">Agents</h2>${intro}<p>${NA(v.d?.block?.error)}</p></section>`;
  const rows = (v.d.agents || []).map((a) => {
    const t = (k) => { const r = a.text?.[k]; return r?.ok && r.value ? esc(r.value) : `<span class="sub">not set</span>`; };
    const addr = !a.resolver?.ok ? NA(a.resolver?.error) : a.addr?.ok ? (a.addr.value ? addrLink(a.addr.value) : `<span class="sub">not set</span>`) : NA(a.addr?.error);
    const hk = a.text?.["breakwater.hook"];
    const serves = hk?.ok && hk.value ? (hk.value.toLowerCase() === (v.d.hook?.address || HOOK).toLowerCase() ? `${t("breakwater.hook")} <span class="ok">✓ this hook</span>` : `${t("breakwater.hook")} <span class="warn">other hook</span>`) : t("breakwater.hook");
    const url = a.text?.url?.ok && /^https:\/\//.test(a.text.url.value) ? `<a href="${esc(a.text.url.value)}" target="_blank" rel="noreferrer">${esc(a.text.url.value)}</a>` : t("url");
    return `<tr><td class="m" data-l="ENS name"><a href="https://sepolia.app.ens.domains/${esc(a.name)}" target="_blank" rel="noreferrer">${esc(a.name)}</a></td><td data-l="Address">${addr}</td><td data-l="Role">${t("breakwater.role")}</td><td data-l="Hook served">${serves}</td><td data-l="Repo">${url}</td></tr>`;
  }).join("");
  return `<section class="card" aria-labelledby="agents"><h2 id="agents">Agents</h2>${intro}${CAP("addr and text records (breakwater.role, breakwater.hook, url) resolved from Sepolia ENS at the block above; “not set” means the record does not exist on chain yet")}
    <div class="table dense cards"><table><thead><tr><th>ENS name</th><th>Address</th><th>Role</th><th>Hook served</th><th>Repo</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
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
    ${agentsBlock(v)}
    <section aria-labelledby="how"><h2 id="how" style="margin-bottom:16px">How it works</h2><ol class="steps3">
      <li><h3>Publish the notice on ENS</h3><p>The issuer writes the next manifest to its ENS text record before touching the token.</p></li>
      <li><h3>Wait out the notice</h3><p>The hook sees the pending manifest and starts a notice window (T = ${SPEC.T} s in the demo, repo config).</p></li>
      <li><h3>The hook allows it or blocks swaps</h3><p>If the live change matches the announcement it becomes active. If not, swaps pause. <span class="never">Liquidity removal is never blocked.</span></p></li></ol></section>
    <section aria-labelledby="proof"><h2 id="proof" style="margin-bottom:16px">Proof</h2><div class="proofgrid">
      <div class="card"><h3>Live demo on Sepolia</h3>${CAP("Labels from docs/evidence/m7-live-demo/README.md. Status is read from Sepolia now.")}
        <div class="table dense cards"><table><thead><tr><th>What happened</th><th>Transaction</th><th>Receipt</th></tr></thead><tbody>${proofRows}</tbody></table></div>
        <div class="row"><a class="btn small" href="#/replays">All ${demoTxs.length} transactions</a></div></div>
      <div class="stack"><div class="card"><h3>Sepolia verifier</h3><div class="big-num"><span class="ok">200</span> PASS · 0 FAIL</div>${CAP("docs/evidence/m5-verify/verify-output.txt")}</div>
        <div class="card"><h3>Unit tests (local runs)</h3><div class="table dense"><table><tbody>${TESTS.map(([n, c]) => `<tr><td class="m">${n}</td><td class="m">${c} passed</td></tr>`).join("")}</tbody></table></div>${CAP("docs/evidence/docs-final/*-unit-tests.txt")}</div></div></div></section>`);
}

// ---- Board ----------------------------------------------------------------------------------------------------------
const skeleton = (cols, rows = 3) => Array.from({ length: rows }, () => `<tr aria-hidden="true">${Array.from({ length: cols }, () => `<td><span class="sk"></span></td>`).join("")}</tr>`).join("");
function boardLoading() {
  return shell("board", `${intro("01", "MONITOR", "Pool board", "Monitor protected pools, control changes and withdrawal status.")}
    <div class="row"><h2 class="grow">Protected pools</h2><a class="btn" href="#/replays">Open replays</a></div><p class="load" role="status">Reading chain…</p>
    <div class="table"><table><thead><tr><th>Token</th><th>Mode</th><th>State</th><th>Changed field</th><th>Window</th><th>Last event</th><th>Band headroom</th><th>Withdraw</th><th></th></tr></thead><tbody>${skeleton(9)}</tbody></table></div>`);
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
    <div class="table cards"><table><thead><tr><th>Token</th><th>Mode</th><th>State</th><th>Changed field</th><th>Window</th><th>Last event</th><th>Band headroom</th><th>Withdraw</th><th></th></tr></thead><tbody>
      <tr><td class="tk"><a class="tok" href="#/pool" style="text-decoration:none">${ENS_NAME}</a><div class="sub">ReplayGALA ${short(TOKEN)}</div></td>
      <td data-l="Mode"><span class="chip plain">${mode}</span></td>
      <td data-l="State">${stateChip(s)}${v.exitNext ? `<div>${EXIT_NOTE(v)}</div>` : ""}</td>
      <td class="m" data-l="Changed field">${changed}</td><td data-l="Window">${window_}</td>
      <td class="m" data-l="Last event">${last}</td>
      <td data-l="Band headroom">${NA("Price band (F8) is not enabled for this pool: fieldMask 4 in the repo spec, so there is no headroom to compute")}</td>
      <td data-l="Withdraw" class="ok" style="font-weight:600;font-size:14px" title="The hook never gates liquidity removal">open</td>
      <td><button class="btn" disabled title="Poke is a write transaction: disabled in this read-only build">Poke</button></td></tr></tbody></table></div>
    <p>One pool is configured: the MANAGED hook on Sepolia. Poke is a write transaction and stays disabled; there is no wallet connection.</p>${snapshotLine(v)}`);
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
function pool(v) {
  const d = v.d; const st = v.st; const mask = SPEC.fieldMask;
  const minters = d?.minters;
  const rows = FIELDS.map(([id, name, label, tier]) => {
    const bit = id[0] === "F" ? Number(id.slice(1)) : -1;
    const monitored = bit >= 0 && (mask >> bit) & 1;
    let status = `<span class="na">— not in this pool’s field mask</span>`, hl = "", live = NA("the hook exposes one swap hash, not per-field values"), exp = NA("the hook exposes one swap hash, not per-field values");
    if (monitored) {
      if (v.inSync === true) status = `<span class="ok">✓ match</span>`;
      else if (v.inSync === false) { status = `<span class="bad">■ changed</span>`; hl = "hl"; }
      else status = NA();
      if (id === "F2") live = minters?.ok ? `${minters.value.length} minters (below)` : NA(minters?.error);
    }
    return `<tr class="${hl} ${monitored ? "" : "off"}"><td class="m" data-l="ID">${id}</td><td class="m" data-l="Field">${name}</td><td data-l="Label">${label}</td><td data-l="Tier">${tier}</td><td class="m" data-l="Expected (manifest)">${exp}</td><td class="m" data-l="Live">${live}</td><td data-l="Status">${status}</td></tr>`;
  }).join("");
  const hashRow = (k, val) => `<dt>${k}</dt><dd>${val ?? NA()}</dd>`;
  const pend = v.pending;
  const ensBad = v.reachable && d?.ens && !d.ens.ok;
  const q = d?.quarantine?.ok ? d.quarantine.value : null;
  return shell("pool", `<div><div class="eyebrow">01 / MONITOR&nbsp;&nbsp;/&nbsp;&nbsp;POOL DETAIL</div>
    <div class="row" style="margin-top:8px"><h1 class="grow" style="margin:0">${ENS_NAME}</h1>${stateChip(v.state)}<button class="btn" disabled title="Poke is a write transaction: disabled in this read-only build">Poke pool</button><a class="btn" href="#/coverage">Open coverage</a></div>
    <p class="banner" style="margin-top:8px" aria-live="polite">${poolMessage(v)}</p>
    ${v.state === "QUARANTINED" && q ? `<div class="mono sub" style="margin-top:6px">${esc(fieldName(q.field))} · from the latest Quarantined event, block ${q.block}, quarantined ${when(st.quarantinedAt)}</div>` : ""}
    ${v.exitNext ? `<div class="card soft" style="margin-top:12px"><strong>${EXIT_NOTE(v)}</strong><span>Computed from chain values: block time ${when(v.now)} is past quarantinedAt + Q (${when(v.exitDeadline)}; Q = ${SPEC.Q} s, repo spec). The stored state is still QUARANTINED; anyone’s next poke records EXIT_ONLY.</span></div>` : ""}
    ${ensBad ? `<p class="banner bad" style="font-size:16px;line-height:22px;margin-top:8px">Manifest unavailable — promotions blocked; swaps continue only while control matches the active manifest.</p>` : ""}</div>${rpcPanel(d)}
    <div class="cols"><div class="stack">
      <section class="card" style="padding:0;gap:0"><div style="padding:12px"><h2>Field comparison</h2></div>
        <div class="table dense cards" style="border:0;border-top:1px solid var(--rule)"><table><thead><tr><th>ID</th><th>Field</th><th>Label</th><th>Tier</th><th>Expected (manifest)</th><th>Live</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="row" style="padding:12px;border-top:1px solid var(--rule)"><span class="sub grow">Whole-pool swap hash, not per field</span>
          <button class="btn small" data-copy="${esc(v.active || "")}" ${v.active ? "" : "disabled"}>Copy active hash</button><button class="btn small" data-copy="${esc(v.live || "")}" ${v.live ? "" : "disabled"}>Copy live hash</button></div></section>
      <section class="card"><h2>Live minter set (F2)</h2>${CAP("MINTER_ROLE members of the token, read from chain. The expected set is not exposed by the hook.")}
        ${minters?.ok ? `<div class="mono" style="font-size:12px;line-height:17px">${minters.value.map((a) => addrLink(a)).join(" · ")}</div>` : `<p>${NA(minters?.error)}</p>`}</section>
      <section class="card"><h2>Pool spec</h2>${CAP("From contracts/config/gala-managed-sepolia.json in this repo, not read from chain, except specHash.")}
        <div class="mono" style="font-size:13px;line-height:18px">T ${SPEC.T} s &nbsp;·&nbsp; Q ${SPEC.Q} s &nbsp;·&nbsp; P ${SPEC.P} s &nbsp;·&nbsp; G ${SPEC.G} s<br>Velocity window: ${SPEC.velocityWindow} s · Base fee: ${(SPEC.baseFeePips / 10000).toFixed(2)}% · fieldMask ${SPEC.fieldMask} (F2 only)<br><span style="overflow-wrap:anywhere">specHash (chain): ${d?.specHash?.ok ? H(d.specHash.value) : NA()}</span></div></section>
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
        <div class="sub">Resolver (found live via the ENS Universal Resolver) ${d?.resolver?.ok ? addrLink(d.resolver.value) : NA(d?.resolver?.error)}</div><a class="btn" href="https://sepolia.app.ens.domains/${ENS_NAME}" target="_blank" rel="noreferrer">View in ENS app ↗</a></section>
      ${agentLog(v)}${timeline(v)}
    </div></div>${snapshotLine(v)}`);
}

// ---- Replays --------------------------------------------------------------------------------------------------------
function replays(v, tx) {
  const byId = Object.fromEntries(tx.rows.map((r) => [r.id, r]));
  const outcome = (r) => (!r ? NA("tx not in the evidence list") : !r.onchain.ok ? NA(r.onchain.error) : r.onchain.status === 1 ? { t: "Succeeded", c: "var(--ink)" } : { t: "Reverted", c: "var(--active)" });
  const card = (n, title, r, errText, poolId) => {
    const o = outcome(r); const isObj = o && typeof o === "object";
    return `<section class="card"><div class="sub">POOL ${n}</div><h2>${title}</h2>
      <p class="result" style="color:${isObj ? o.c : "inherit"}">${isObj ? (o.t === "Reverted" ? "■ " : "") + o.t : "○ Outcome " + o}</p><hr>
      <h3>Reserves</h3><div class="mono" style="font-size:13px">MockUSD&nbsp;&nbsp;${NA("pool reserves are not read by this build")}<br>Token&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;${NA("pool reserves are not read by this build")}</div>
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
    <div class="row"><span class="btn" aria-disabled="true" title="Not run on Sepolia">ReplayDOT</span><span class="btn" aria-disabled="true" title="Not run on Sepolia">ReplayDOT 1b</span><span class="btn" aria-disabled="true" title="Not run on Sepolia">ReplayANKR</span><span class="btn" aria-disabled="true" title="Not run on Sepolia">ReplaySAND</span><span class="btn primary" aria-current="true">ReplayGALA</span><span class="sub">Only ReplayGALA was run on Sepolia; the others are not available.</span></div>
    <div class="row"><h3 class="grow">Unannounced minter grant, Sepolia, 2026-12-06</h3><button class="btn primary" disabled title="Replays send transactions: disabled in this read-only build">Run replay</button><a class="btn" href="#recorded">Show recorded run</a></div>
    <p class="eyebrow">● Recorded run · transaction status below is read from Sepolia now; the decoded error is from docs/evidence/m7-live-demo (commit 8d5bf97), not decoded here.</p>
    <div class="twin">${card("01", "Hookless pool", hookless, "—", POOL_HOOKLESS)}${card("02", "Breakwater pool", prot, "PoolQuarantined()", POOL_PROTECTED)}</div>
    <section id="recorded" class="stack"><h2>Demo transactions (${tx.rows.length})</h2>${tx.rows.length ? "" : `<p>No demo transactions listed.</p>`}<div class="table cards"><table><thead><tr><th>#</th><th>Step</th><th>Transaction</th><th>Block</th><th>Receipt on Sepolia</th></tr></thead><tbody>${trs}</tbody></table></div></section>`);
}

// ---- Coverage -------------------------------------------------------------------------------------------------------
const LIMITS = ["Leakage up to the band per window, for causes Nets A and B cannot see.", "Restore tricks on tokens without F0 or U3, limited by Nets B and C.", "Other venues are protected only if they read the signal.", "UUPS and OZ 5 tokens are refused unless they use U4.", "In a real crash the pool follows with a lag, so honest sellers wait or route elsewhere. LPs are not harmed.", "T1–T3 are caught from the next block, and their same-transaction effects are limited by F7, F8 and F9."];
const COVERAGE = [["Hyperbridge", "A: F1 (F0 if restored)", "● Blocked, same transaction"], ["SAND, Base", "A: F5; B: F7", "● Blocked, same transaction"], ["SAND, Ethereum vault", "B: F9 (lockbox listed)", "▲ Blocked once outflow passes the cap"], ["StablR, UXLINK", "A: F3", "— Blocked"], ["PlayDapp", "A: F2", "— Blocked"], ["Ankr", "A: F4 live", "● Blocked, same transaction"], ["pGALA, Seedify", "A: F1/F5; B: F7", "— Blocked"], ["Gala, Resolv", "B: F7; C: F8", "▲ Blocked above the cap, bounded below it"], ["DGLD (logic bug)", "C: F8", "■ Bounded"], ["B² (staking contract)", "B: F9 if the vault is listed, else C", "— Blocked or bounded"]];
function coverage() {
  return shell("coverage", `${intro("03", "SCOPE", "Coverage", "What Breakwater blocks or bounds in a protected pool.")}
    <div class="results"><span>● Same transaction</span><span>◐ Next block</span><span>▲ Above a cap</span><span>■ Price band</span></div>
    <div class="card soft"><strong>Price band bound</strong><span>At a 20% band, at most about 10.6% of a full-range pool’s paired asset per window.</span></div>
    <div class="table cards"><table><thead><tr><th>Incident</th><th>Net and field</th><th>Result in the protected pool</th><th>Reason and source</th></tr></thead><tbody>
      ${COVERAGE.map(([a, b, c]) => `<tr><td style="font-size:14px">${esc(a)}</td><td class="m" data-l="Net and field">${esc(b)}</td><td style="font-size:14px" data-l="Result">${esc(c)}</td><td data-l="Reason and source">${NA("reason and source were not provided in the design file")}</td></tr>`).join("")}</tbody></table></div>
    <section class="card" style="padding:12px"><h2>Limits</h2><ol class="limits" style="padding-left:0;list-style:none">${LIMITS.map((l, i) => `<li>${i + 1}. ${esc(l)}</li>`).join("")}</ol><div><a class="btn" href="#/board">Back to board</a></div></section>`);
}

// ---- Issuer (read-only) ---------------------------------------------------------------------------------------------
let issuerStep = 1;
const STEPS = ["Connect wallet", "Fingerprint preview", "Publish to ENS", "Deploy hook", "Create pool", "Announce a change"];
function issuer(v) {
  const d = v.d, n = issuerStep, off = (t) => `<button class="btn primary" disabled title="Needs a wallet and a transaction: disabled in this read-only build">${t}</button>`;
  const field = (l, val) => `<label class="fld"><span>${l}</span><div class="inp mono">${val}</div></label>`;
  let body = "";
  if (n === 1) body = `<p>Connect your wallet, then enter the token and OApp addresses.</p><div class="card soft err"><strong class="bad">! Wallet not connected. Wallet connection is disabled in this read-only build.</strong></div>${off("Connect wallet")}
    ${field("Token address", `${esc(TOKEN)} ${CAP("repo deployments file")}`)}${field("OApp address", `none ${CAP("zero address in the repo spec")}`)}<div><button class="btn" data-step="2">Preview fingerprint</button></div>`;
  if (n === 2) body = `<p>Review the control-plane fields before publishing.</p><div class="table dense"><table><thead><tr><th>ID</th><th>Field</th><th>Label</th><th>Value</th></tr></thead><tbody>${FIELDS.map(([id, nm, l]) => `<tr><td class="m">${id}</td><td class="m">${nm}</td><td>${esc(l)}</td><td class="m">${id === "F2" ? (d?.minters?.ok ? `${d.minters.value.length} live minters` : NA(d?.minters?.error)) : NA("the hook exposes one swap hash, not per-field values")}</td></tr>`).join("")}</tbody></table></div>
    <dl class="kv"><dt>Active swap hash</dt><dd>${H(v.active)}</dd><dt>Live swap hash</dt><dd>${H(v.live)}</dd></dl>${off("Review ENS publication")}`;
  if (n === 3) body = `<p>The issuer publishes the manifest as an ENS text record.</p><dl class="kv"><dt>ENS name</dt><dd>${ENS_NAME}</dd><dt>Resolver</dt><dd>${(() => { const d2 = v.d; return d2?.resolver?.ok ? addrLink(d2.resolver.value) : NA(d2?.resolver?.error); })()}</dd><dt>breakwater.manifest</dt><dd>${d?.ens?.ok ? esc(d.ens.value) : NA(d?.ens?.error)}</dd></dl>${off("Publish to ENS")}`;
  if (n === 4) body = `<p>The hook that guards the pool.</p><dl class="kv"><dt>Hook</dt><dd>${addrLink(v.d?.hook?.address || HOOK)} ${v.d?.hook?.source === "ens" ? CAP("from ENS record breakwater.hook") : CAP("configured fallback")}</dd><dt>Mode</dt><dd>${v.reachable && d.mode.ok ? (Number(d.mode.value) === 0 ? "MANAGED" : "SNAPSHOT") : NA(d?.mode?.error)}</dd><dt>Deploy transaction</dt><dd>${txLink(HOOK_DEPLOY_TX)} ${CAP("repo deployments file")}</dd></dl>${off("Deploy hook")}`;
  if (n === 5) body = `<p>The two pools of the demo: protected by the hook, and a hookless twin.</p><dl class="kv"><dt>Protected pool id</dt><dd>${POOL_PROTECTED}</dd><dt>Hookless pool id</dt><dd>${POOL_HOOKLESS}</dd></dl>${CAP("Pool ids from the repo deployments file")}${off("Create pool")}`;
  if (n === 6) body = `<p>Edit the fields, preview the window, and publish the announcement.</p>${field("Field", `<span class="na">disabled in this read-only build</span>`)}${field("Updated value", `<span class="na">disabled in this read-only build</span>`)}
    <div class="card soft"><strong>Window preview</strong><span class="pill">${mmss(SPEC.T)}</span><span class="mono">Closes at: unavailable · depends on the publish time. Window T = ${SPEC.T} s ${CAP("repo spec")}</span></div>
    <p>${v.pending ? `Pending now: swap hash ${H(v.st.pendingSwapHash)}, first seen ${when(v.st.pendingFirstSeen)}.` : v.reachable ? "Nothing is pending on chain right now." : NA()}</p>${off("Publish announcement")}`;
  return shell("issuer", `${intro("04", "PUBLISH", "Issuer", "Publish a manifest and manage announced control changes. Read-only here: every publishing step is disabled.")}${rpcPanel(d)}
    <div class="stepper"><nav class="steps" aria-label="Issuer steps">${STEPS.map((t, i) => `<button class="step" data-step="${i + 1}" ${i + 1 === n ? 'aria-current="step"' : ""}><span class="mono">0${i + 1}</span> ${t}</button>`).join("")}</nav>
    <section class="card big"><div class="eyebrow">STEP 0${n} / 06</div><h2 class="t">${STEPS[n - 1]}</h2>${body}</section></div>${snapshotLine(v)}`);
}

// ---- Docs -----------------------------------------------------------------------------------------------------------
const cmd = (t) => `<div class="code"><div class="row" style="margin-bottom:8px"><span class="sub grow">COMMAND</span><button class="btn small" data-copy="${esc(t)}">Copy</button></div>${esc(t)}</div>`;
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

function tick() {
  if (!cache?.d?.block?.ok) return;
  const base = Number(cache.d.block.value.timestamp), t0 = cache.at;
  const now = base + (Date.now() - t0) / 1000;
  document.querySelectorAll("[data-countdown]").forEach((el) => { el.textContent = mmss(Number(el.dataset.countdown) - now); });
}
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
  window.scrollTo(0, 0);
  window.__ready = true;
}
document.addEventListener("click", (e) => {
  const st = e.target.closest("[data-step]"); if (st) { issuerStep = Number(st.dataset.step); render(); return; }
  if (e.target.closest("[data-refresh]")) { cache = null; txCache = null; render(); return; }
  const sk = e.target.closest("[data-skip]"); if (sk) { e.preventDefault(); document.getElementById("main")?.focus(); return; }
  const cp = e.target.closest("[data-copy]"); if (cp && cp.dataset.copy) { navigator.clipboard?.writeText(cp.dataset.copy).then(() => { const o = cp.textContent; cp.textContent = "Copied"; setTimeout(() => (cp.textContent = o), 1200); }).catch(() => {}); }
});
addEventListener("hashchange", () => { window.__ready = false; render(); });
clearInterval(timer); timer = setInterval(tick, 1000);
render();
