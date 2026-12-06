// The Sepolia verifier result, read from the recorded output file at build time (nothing is typed in by hand).
// docs/evidence/m5-verify/verify-output.txt has: `## Subtotal, sections 1 to 9` + `PASS: n   FAIL: n`,
// `Section 10 alone: PASS n   FAIL n`, and a final `## Summary` + `PASS: n   FAIL: n`. Each PASS/FAIL line is also counted.
import raw from "../../docs/evidence/m5-verify/verify-output.txt?raw";

export function parseVerifier(text) {
  const num = (re) => { const m = re.exec(text); return m ? [Number(m[1]), Number(m[2])] : null; };
  const total = num(/## Summary\s*\nPASS:\s*(\d+)\s+FAIL:\s*(\d+)/);
  const snapshot = num(/## Subtotal[^\n]*\nPASS:\s*(\d+)\s+FAIL:\s*(\d+)/);
  const live = num(/^Section 10 alone: PASS\s+(\d+)\s+FAIL\s+(\d+)/m);
  const linePass = (text.match(/^PASS /gm) || []).length;
  const lineFail = (text.match(/^FAIL /gm) || []).length;
  if (!total || !snapshot || !live) return null;
  // The three summary lines and the counted result lines must agree, or the figure is not shown.
  if (snapshot[0] + live[0] !== total[0] || snapshot[1] + live[1] !== total[1] || linePass !== total[0] || lineFail !== total[1]) return null;
  return { checks: total[0], failures: total[1], snapshot: snapshot[0], live: live[0] };
}
export const verifier = parseVerifier(raw);
