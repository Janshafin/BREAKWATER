# Pre-submission checklist

**Status:** 2026-12-06.
- Tick an item only once its evidence exists: a saved output, a tx hash or a merged PR.
- Owners are the repo's developer roles (D1–D4), "Lead" for decisions the repo assigns to the team lead, and "Presenter" for whoever records the video.
- Items already done on 2026-12-06 are ticked, with their evidence.

## Code and tests

| ☐ | Item | Owner |
|---|---|---|
| [x] | All four Foundry profiles green on `main` at `dd4d924`: default 53, pending 121, m3 63, integration 16 (`docs/evidence/docs-final/2026-12-06-final3-forge-{default,pending,m3,integration}.txt`). Re-run again if `main` moves before submission | D1 |
| [x] | `FOUNDRY_PROFILE=script forge build` green on `main` at `dd4d924`, exit 0 (`docs/evidence/docs-final/2026-12-06-final3-forge-script-build.txt`) | D1 |
| [x] | Keeper (`packages/keeper/`) unit tests green, TESTED (LOCAL): 272 passed, 1 skipped (`docs/evidence/docs-final/2026-12-06-final3-keeper-unit-tests.txt`, `main` at `dd4d924`) | D3 |
| [x] | LP exit agent (`packages/lp-exit-agent/`) unit tests green, TESTED (LOCAL): 53 unit tests (`docs/evidence/docs-final/2026-12-06-final3-lp-exit-agent-unit-tests.txt`, `main` at `dd4d924`) | D1 |
| [x] | Agents fork e2e passed on a local Sepolia fork, TESTED (FORK), nothing sent to Sepolia (`docs/evidence/agents-fork/fork-story-transcript.txt`) | D1 |
| [x] | Package tests green on `main` at `dd4d924`: fingerprint 463, mock-chain 381, bw-cli 203, keeper 272 + 1 skipped, lp-exit-agent 53 (`docs/evidence/docs-final/2026-12-06-final3-*-unit-tests.txt`). Typecheck last saved at `c0ff626`, exit 0 for all five (`docs/evidence/docs-final/typecheck.txt`) | D3 |
| [ ] | CI green on the final `main` commit (`.github/workflows/ci.yml`) | D1 |
| [x] | `contracts/src/BreakwaterHook.sol` unchanged since the frozen hook: git blob `b5bb2dd041e6131ef4c6b0b3b5c4882c09546095` (`docs/evidence/m6-managed/README.md`, E1); `git hash-object` gives the same blob at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-forge-script-build.txt`, last line) | D1 |
| [ ] | Decide whether to add tests for the gaps in `docs/test-map.md` (2 partial, 3 uncovered). Tests only: the hook stays frozen | Lead |
| [x] | Keeper anvil e2e (`BW_ANVIL_E2E=1 npm run test:e2e -w @breakwater/keeper`) run and its output saved: **3 of 3 passed** on `main` at `dd4d924` (`docs/evidence/docs-final/2026-12-06-final3-keeper-anvil-e2e.txt`); the first run (1 of 3, `docs/evidence/docs-final/keeper-anvil-e2e.txt`) was fixed by `81cb2d0` | D3 |
| [x] | LP exit agent merged to `main` with tests: PR #30, merge `07cc7cc` (`packages/lp-exit-agent/`) | D1 |
| [ ] | `docs/interfaces.md` approved by D2 and D4, or left marked PROPOSED | D2, D4 |

## Sepolia evidence

| ☐ | Item | Owner |
|---|---|---|
| [x] | MANAGED setup A1 to G3 recorded with tx hashes (`docs/evidence/m6-managed/README.md`) | D1 |
| [ ] | `zsh docs/evidence/m5-verify/run-verify.zsh` (asks for the RPC URL, never stores it) prints a sections 1–9 subtotal of `PASS: 200   FAIL: 0` and `FAIL 0` for section 10 (MANAGED), on the final `main`; output saved in `verify-output.txt` | D1 |
| [x] | MANAGED demo step H (announced change, promoted after T) run; tx hashes recorded in `docs/evidence/m7-live-demo/README.md`. Attempt 1 missed the window; the redo (HR-1 to HR-4) succeeded | Lead, D1 |
| [x] | MANAGED demo step I (unannounced change reverts) run; tx hashes and decoded reverts (by eth_call replay) recorded in `docs/evidence/m7-live-demo/README.md` | Lead, D1 |
| [x] | Hook state re-read after H and I (`status()`, `liveSwapHash()`) and recorded: QUARANTINED at block 12281732 (`docs/evidence/m7-live-demo/README.md`, "Final state") | D1 |
| [x] | The step H and I results added to `docs/SUBMISSION.md`, `docs/coverage-matrix.md`, `docs/test-map.md`, `docs/ENSIP-draft.md` and `README.md`, and the texts updated | D1 |
| [ ] | Every Sepolia hash in the submission texts appears in `docs/evidence/` | D1 |
| [ ] | The PoolManager is called "official" only after the Uniswap v4 deployments page has been checked directly | D1 |

## Docs

| ☐ | Item | Owner |
|---|---|---|
| [x] | `README.md` claims table and "Not done" list updated after the live run, with the missed window and the operator error | D1 |
| [x] | `docs/demo-script.md` ENS answer and "What is not done" segment updated to match | D1 |
| [x] | Submission texts counted by script: short ≤100 characters; long and how-it's-made ≤250 words; each prize text ≤80 words (`docs/SUBMISSION.md`) | D1 |
| [x] | Texts re-counted after any edit: last re-count 2026-12-06 after the live-demo update (long description 243 words, how it's made 238, ENS 69, how we used AI 89) | D1 |
| [ ] | Every submission text grepped (case-insensitive) for the banned-word list in the submission brief. Only the Safe product name may remain, and the paste-ready texts use "multisig" | D1 |
| [ ] | Web name search finished by hand (`docs/SUBMISSION.md`, "Name search (web)") | Lead |
| [ ] | `FEEDBACK.md` reviewed for any sponsor feedback prize | Lead |

## AI log

| ☐ | Item | Owner |
|---|---|---|
| [ ] | `docs/AI-USAGE-LOG.md` "Pre-kickoff planning": the details and dates filled in | Lead |
| [ ] | The first row of its usage table (ChatGPT, T1) given a real date and verified, or removed | Lead |
| [x] | One entry for the live-run session and this docs update (`docs/AI-USAGE-LOG.md`, 2026-12-06) | D1 |
| [ ] | One entry for every other AI session up to submission | each developer |

## Video

| ☐ | Item | Owner |
|---|---|---|
| [ ] | Resolution 1080p | Presenter |
| [ ] | Length between 2 and 4 minutes | Presenter |
| [ ] | No music | Presenter |
| [ ] | The presenter's own voice (no text-to-speech) | Presenter |
| [ ] | No speed-up of any segment | Presenter |
| [ ] | Every number spoken appears in the "numbers you may say out loud" table of `docs/demo-script.md`, or in `docs/evidence/m6-managed/README.md` or `docs/evidence/m7-live-demo/README.md` | Presenter |
| [ ] | `SEPOLIA_RPC_URL` never shown on screen; terminal history and environment checked before recording | Presenter |
| [ ] | What is not built or not run is said on camera | Presenter |

## Submission form

| ☐ | Item | Owner |
|---|---|---|
| [ ] | Name, tagline, short and long description, how it's made, and how we used AI pasted from `docs/SUBMISSION.md` | Lead |
| [ ] | Prize tracks selected; Uniswap and ENS texts pasted; track names and limits checked on the form | Lead |
| [ ] | Repo link public and pointing at `main`; demo video link works when logged out | Lead |
| [ ] | Team members and roles filled in (they are not in the repo) | Lead |
| [ ] | Contract addresses given: the two SNAPSHOT hooks (`docs/replays.md`) and the MANAGED hook `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` | Lead |

## Integrity

| ☐ | Item | Owner |
|---|---|---|
| [x] | No invented hash, address, number, date or quote. Every one is traceable through "Facts used" in `docs/SUBMISSION.md` | D1 |
| [x] | Every Sepolia hash linked on Etherscan in the submission docs appears in `docs/evidence/` | D1 |
| [ ] | Every unfinished item is marked as not built or not run, in the texts, the README and the video | D1 |
| [ ] | Every Sepolia claim says "our own test tokens" and the mode used (SNAPSHOT or MANAGED) | D1 |
| [ ] | The Alchemy key used during the live demo rotated: it was exposed in a local AI session's output (`docs/AI-USAGE-LOG.md`, 2026-12-06 live demo entry). It is not in the repo | Lead |
| [ ] | Every "bounded" claim names the bound (`velocityCap` per `velocityWindow`, repeatable each window) | D1 |
| [ ] | `scripts/check-secrets.sh` clean on the final `main`; no `.env` file or keystore in git | D1 |
| [ ] | No private key, RPC URL or ENS commit secret in any doc, log or video frame | each developer |
