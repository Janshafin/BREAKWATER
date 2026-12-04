/**
 * Verbatim UI labels for the MOCK scenarios (approved plan, §1 and §2). Do not reword without team approval:
 * the restore-before-swap wording is DECIDED (P7, docs/gates.md "T12 wording") and must never say "blocked"
 * except as "bounded, not blocked". Markdown emphasis from the plan is dropped; the words are unchanged.
 */

/** Plan v3 N6 claim status. Every mock claim is PLANNED: no test has run against a real hook. */
export const CLAIM_STATUS_PLANNED = "PLANNED" as const;

/** Extra tag on the F7 quarantine/reopen tail (interfaces.md §11 F7 steps 3–4 are THEORETICAL; P23 is OPEN). */
export const P23_TAG = "THEORETICAL — P23 OPEN" as const;

export const MOCK_BANNER = "MOCK — no Breakwater contract is deployed. Every address, hash and transaction is fake." as const;

export const SCENARIO_LABELS = {
  dotAdminChange:
    "DOT pattern replay (mock) — admin drift without notice → swap reverts on F1. Claim status: PLANNED (test S2 not yet green). U0 token; not a proxy upgrade.",
  restoreBeforeSwap:
    "Restore-before-swap: bounded, not blocked (mock). Drift undone before the next observation (a swap or a `poke`) is not detected; the net `totalSupply` increase is rate-bounded by the F7 cap per window and repeatable each window. Balance credits that leave `totalSupply` unchanged, and tokens whose code CALLs a replaceable ledger, are not covered. Claim status: PLANNED.",
  galaSupplyVelocity:
    "GALA pattern replay (mock) — mint above the F7 cap → swap reverts `VelocityExceeded`. LP removal unaffected. Claim status: PLANNED.",
  announcedChange: "Announced change (mock) — PLANNED (S4/S5)",
} as const;

export type ScenarioKey = keyof typeof SCENARIO_LABELS;

/**
 * Notes attached to LP-agent policy triggers (approved decision 3 and plan §2).
 * `implementationChanged` is the approved wording. The other two notes are AI-worded and stay marked PROPOSED.
 */
export const TRIGGER_NOTES = {
  implementationChanged: "not reachable under U0 (P15)",
  unverifiableDiff: "PROPOSED: FieldUnreadable, or a malformed or absent manifest",
  f7VelocityExceeded: "PROPOSED: F7 VelocityExceeded is observation-only (rule: null) — flag for team",
} as const;
