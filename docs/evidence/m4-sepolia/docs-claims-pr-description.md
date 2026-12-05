# PR: document the Sepolia run and tie every README claim to a test or a transaction

**Title:** Docs: Sepolia sections, README claims table with evidence, Sepolia observations and recorded decisions

**Docs only.** No change under `contracts/src`, `contracts/test`, `docs/interfaces.md` or `.github`. No Sepolia transaction, no signing, no key was used for this change.

## What changed

- `docs/replays.md`: new sections "Sepolia runs (shared facts)", "ReplayDOT (Sepolia)", "ReplayGALA (Sepolia)" and "Sepolia: totals" (contract, hook and pool addresses, the hook-deployment and attack transaction hashes with Etherscan links, the decoded reverts, the drains of 9621 and 906 bps, reserves before and after). The two local sections stay TESTED (LOCAL). The sentence "No replay is DEMONSTRATED (SEPOLIA) yet" is replaced.
- `README.md`: the claims table now links each claim to test names and, where one exists, a Sepolia transaction hash, with its label. A "Not done" list names what has no evidence: MANAGED mode on a real chain, a real ENS read or write, the keeper, the LP agent, hook state after the attacks, gas CI. Stale text corrected (the intro, five Build status rows). Known limits gets bullets for "bounded, not blocked", S-5, HK-3, the stale comment and the Sepolia observations.
- `docs/gas-report.md`: (e) Sepolia observations and (f) decisions recorded as Jan's.
- `docs/AI-USAGE-LOG.md`: a catch-up entry (delegated-account failure, the repeated command that deployed a second contract set, the orphaned set).

## Labels

DEMONSTRATED (SEPOLIA) is used only where a transaction hash is shown. Everything else is TESTED (LOCAL), MEASURED, OBSERVED or ESTIMATE.

## Caveats stated in the docs (exact)

1. No fork rehearsal: N1 was done by `eth_call` on Sepolia.
2. The revert decodes are `eth_call` at the block before the receipt block, not traces.
3. Hook state was not re-read after the attacks.
4. One burner key plays every role (Plan v3 N7 deviation).
5. SNAPSHOT mode only.
6. The replay tokens are our own test tokens built with `bytecode_hash = "none"` (P24 known limit).

## Decisions recorded as Jan's (please edit or remove any you disagree with before merging)

1. P18 and P19 are not adopted; the hook stays frozen.
2. F7 limits are documented as "bounded, not blocked".
3. HK-3 is accepted and documented as a known limit.
4. The stale "more than 8 role members" comment in `IBreakwaterHook.sol` is a known stale comment; it is not changed.

## For review

- **Per-byte figure.** The brief called the cost "code deposit ... about 1,500 to 1,800 gas per byte". The docs state what the receipts support: whole-transaction gas divided by runtime bytes is 1,617 for each hook and about 1,700 to 1,810 for the three other contracts (the token sizes are approximate: default-profile sizes against a `bytecode_hash = "none"` build). It does not isolate the code-deposit charge (EIP-170 charges 200 gas per byte, which would be 3,981,800 of the hook's 32.2M), and the cause was not investigated.
- **Per-transaction cap.** Worded as OBSERVED for two transactions in two blocks on one network, as the brief asked. The block gas limit read at block 12275650 was 200,000,000.
- **Not done in this PR:** the README Layout and Setup sections still describe the M1 state; the Etherscan links were copied from `phase4-summary.md` and not opened; the RPC key that appeared once in a Phase 2 tool output should be rotated.

## Checks

`scripts/check-secrets.sh` and its self-test, the RPC-URL grep (0 on every changed file), every test name cited exists in `contracts/test` and has a `[PASS]` line in the saved raw runs, every Sepolia hash and address in the new sections appears in `docs/evidence/m4-sepolia/`, and `git diff origin/main --stat -- contracts/src contracts/test docs/interfaces.md .github` is empty.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
