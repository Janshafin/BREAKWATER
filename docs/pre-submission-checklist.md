# Pre-submission checklist

**Status:** 2026-12-06.
- Tick an item only once its evidence exists: a saved output, a tx hash or a merged PR.
- Owners are the repo's developer roles (D1–D4), "Lead" for decisions the repo assigns to the team lead, and "Presenter" for whoever records the video.
- Items already done on 2026-12-06 are ticked, with their evidence.

## Code and tests

| ☐ | Item | Owner |
|---|---|---|
| [x] | All four Foundry profiles green: default 53, pending 121, m3 56, integration 16 (`docs/evidence/submission-docs/forge-*.txt`, base `1759ec4`) | D1 |
| [ ] | The same four profiles re-run on the final `main` commit, if it differs from `1759ec4` | D1 |
| [ ] | `FOUNDRY_PROFILE=script forge build` green on the final `main` | D1 |
| [x] | Keeper (`packages/keeper/`) unit tests green, TESTED (LOCAL): 270 unit tests (`docs/evidence/agents-merged/keeper-unit-tests.txt`, `main` at `07cc7cc`) | D3 |
| [x] | LP exit agent (`packages/lp-exit-agent/`) unit tests green, TESTED (LOCAL): 53 unit tests (`docs/evidence/agents-merged/lp-exit-agent-unit-tests.txt`, `main` at `07cc7cc`) | D1 |
| [x] | Agents fork e2e passed on a local Sepolia fork, TESTED (FORK), nothing sent to Sepolia (`docs/evidence/agents-fork/fork-story-transcript.txt`) | D1 |
| [ ] | Root `npm test` and `npm run typecheck` green on the final `main`: fingerprint, mock-chain, bw-cli, keeper, lp-exit-agent | D3 |
| [ ] | CI green on the final `main` commit (`.github/workflows/ci.yml`) | D1 |
| [ ] | `contracts/src/BreakwaterHook.sol` unchanged since the frozen hook: git blob `b5bb2dd041e6131ef4c6b0b3b5c4882c09546095` (`docs/evidence/m6-managed/README.md`, E1) | D1 |
| [ ] | Decide whether to add tests for the gaps in `docs/test-map.md` (2 partial, 3 uncovered). Tests only: the hook stays frozen | Lead |
| [ ] | Keeper anvil e2e (`BW_ANVIL_E2E=1 npm run test:e2e -w @breakwater/keeper`) run and its output saved, or described as never run | D3 |
| [x] | LP exit agent merged to `main` with tests: PR #30, merge `07cc7cc` (`packages/lp-exit-agent/`) | D1 |
| [ ] | `docs/interfaces.md` approved by D2 and D4, or left marked PROPOSED | D2, D4 |

## Sepolia evidence

| ☐ | Item | Owner |
|---|---|---|
| [x] | MANAGED setup A1 to G3 recorded with tx hashes (`docs/evidence/m6-managed/README.md`) | D1 |
| [ ] | `python3 -I docs/evidence/m5-verify/verify_sepolia.py` prints `PASS: 200   FAIL: 0` on the final `main`, run just before recording | D1 |
| [ ] | MANAGED demo step H (announced change, promoted after T) run; tx hashes recorded in `docs/evidence/m6-managed/README.md` | Lead signs, D1 records |
| [ ] | MANAGED demo step I (unannounced change reverts) run; tx hash and decoded revert recorded | Lead signs, D1 records |
| [ ] | Hook state re-read after H and I (`status()`, `liveSwapHash()`) and recorded | D1 |
| [ ] | The step H and I slots filled in `docs/SUBMISSION.md`, `docs/coverage-matrix.md`, `docs/test-map.md` and `docs/ENSIP-draft.md`, and the "after the run" sentences added to the texts | D1 |
| [ ] | Every Sepolia hash in the submission texts appears in `docs/evidence/` | D1 |
| [ ] | The PoolManager is called "official" only after the Uniswap v4 deployments page has been checked directly | D1 |

## Docs

| ☐ | Item | Owner |
|---|---|---|
| [ ] | `README.md` claims table and "Not done" list updated after the live run: MANAGED setup, real ENS writes (`docs/SUBMISSION.md`, "Open for Jan" 1). The agents on `main` are already in the README | D1 |
| [ ] | `docs/demo-script.md` ENS answer and "What is not done" segment updated to match | D1 |
| [x] | Submission texts counted by script: short ≤100 characters; long and how-it's-made ≤250 words; each prize text ≤80 words (`docs/SUBMISSION.md`) | D1 |
| [x] | Texts re-counted after any edit: last re-count 2026-12-06 after the agents update (long description 249 words, how it's made 238) | D1 |
| [ ] | Every submission text grepped (case-insensitive) for the banned-word list in the submission brief. Only the Safe product name may remain, and the paste-ready texts use "multisig" | D1 |
| [ ] | Web name search finished by hand (`docs/SUBMISSION.md`, "Name search (web)") | Lead |
| [ ] | `FEEDBACK.md` reviewed for any sponsor feedback prize | Lead |

## AI log

| ☐ | Item | Owner |
|---|---|---|
| [ ] | `docs/AI-USAGE-LOG.md` "Pre-kickoff planning": the details and dates filled in | Lead |
| [ ] | The first row of its usage table (ChatGPT, T1) given a real date and verified, or removed | Lead |
| [ ] | One entry for every AI session up to submission, including the live-run session | each developer |

## Video

| ☐ | Item | Owner |
|---|---|---|
| [ ] | Resolution 1080p | Presenter |
| [ ] | Length between 2 and 4 minutes | Presenter |
| [ ] | No music | Presenter |
| [ ] | The presenter's own voice (no text-to-speech) | Presenter |
| [ ] | No speed-up of any segment | Presenter |
| [ ] | Every number spoken appears in the "numbers you may say out loud" table of `docs/demo-script.md`, or in `docs/evidence/m6-managed/README.md` | Presenter |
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
| [ ] | Every "bounded" claim names the bound (`velocityCap` per `velocityWindow`, repeatable each window) | D1 |
| [ ] | `scripts/check-secrets.sh` clean on the final `main`; no `.env` file or keystore in git | D1 |
| [ ] | No private key, RPC URL or ENS commit secret in any doc, log or video frame | each developer |
