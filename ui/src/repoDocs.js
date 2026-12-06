// Everything here is read from files in this repo at build time (nothing typed in by hand).
import matrixRaw from "../../docs/coverage-matrix.md?raw";
import fp from "../../docs/evidence/docs-final/fingerprint-unit-tests.txt?raw";
import mc from "../../docs/evidence/docs-final/mock-chain-unit-tests.txt?raw";
import bw from "../../docs/evidence/docs-final/bw-cli-unit-tests.txt?raw";
import kp from "../../docs/evidence/docs-final/keeper-unit-tests.txt?raw";
import lp from "../../docs/evidence/docs-final/lp-exit-agent-unit-tests.txt?raw";

// Unit test counts: the "Tests  N passed (N)" line of each recorded vitest run.
const count = (t) => { const m = /^\s*Tests\s+(\d+) passed(?: \((\d+)\))?/m.exec(t); return m ? { passed: Number(m[1]), total: Number(m[2] ?? m[1]) } : null; };
export const tests = [["fingerprint", fp], ["mock-chain", mc], ["bw-cli", bw], ["keeper", kp], ["lp-exit-agent", lp]].map(([name, t]) => ({ name, ...(count(t) || {}), ok: Boolean(count(t)) }));

// docs/coverage-matrix.md: two pipe tables ("## The matrix") and the bullets under "## Not claimed".
const cells = (l) => l.replace(/^\|\s*/, "").replace(/\s*\|\s*$/, "").split(/\s+\|\s+/);
function parseMatrix(t) {
  const i = t.indexOf("## The matrix"); if (i < 0) return null;
  const j = t.indexOf("## Not claimed", i);
  const lines = t.slice(i, j < 0 ? undefined : j).split("\n").filter((l) => l.startsWith("|") && !/^\|[-| ]+\|$/.test(l));
  const patterns = [], behaviours = [];
  for (const l of lines) {
    const c = cells(l);
    if (c.length === 4 && c[0] !== "Pattern") patterns.push(c);
    else if (c.length === 2 && c[0] !== "Behaviour") behaviours.push(c);
  }
  const notClaimed = j < 0 ? [] : t.slice(j).split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
  const labels = [];
  const k = t.indexOf("**Labels**");
  if (k >= 0) for (const l of t.slice(k).split("\n").slice(1)) { if (!l.startsWith("- ")) break; labels.push(l.slice(2)); }
  const status = /\*\*Status:\*\*\s*([^\n]+)/.exec(t)?.[1] ?? null;
  return patterns.length ? { patterns, behaviours, notClaimed, labels, status } : null;
}
export const matrix = parseMatrix(matrixRaw);

// Minimal inline markdown: **bold**, `code`, [text](https://…). Everything else is escaped text.
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export function md(s) {
  return esc(s)
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}
