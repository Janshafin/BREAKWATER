# readme-ci-cleanup verification (branch d1/readme-ci-cleanup, base origin/main a46599c), 2026-12-05T12:57:09Z
# forge: forge Version: 1.9.0-Homebrew
# contracts/lib: symlink to the vendored deps of the main checkout (git-ignored; removed after this run)

$ rm -rf out cache && forge build
193 │             acc = (acc << 4) | nibble;
    │                    ━━━
    │
    ╰ help: https://getfoundry.sh/forge/linting/uninitialized-local
exit=0

$ forge test
[PASS] test_emptySetHashIsNonZeroAndCanonical() (gas: 1973)
[PASS] test_hashF4TuplesMatchDocsParameterLists() (gas: 2425)
[PASS] test_hashF6RevertsOnLengthMismatch() (gas: 67566)
[PASS] test_sortAddressesKeepsDuplicatesAndReturnsFreshArray() (gas: 4668)
Suite result: ok. 21 passed; 0 failed; 0 skipped; finished in 2.40s (5.06s CPU time)
Ran 7 test suites in 2.40s (5.17s CPU time): 53 tests passed, 0 failed, 0 skipped (53 total tests)
exit=0

$ FOUNDRY_PROFILE=pending forge test
| PoolHandler | swap              | 1292  | 0       | 0        |
|-------------+-------------------+-------+---------+----------|
| PoolHandler | warp              | 1186  | 0       | 0        |
╰-------------+-------------------+-------+---------+----------╯
Suite result: ok. 1 passed; 0 failed; 0 skipped; finished in 2.93s (2.91s CPU time)
Ran 10 test suites in 2.95s (3.49s CPU time): 121 tests passed, 0 failed, 0 skipped (121 total tests)
exit=0

$ FOUNDRY_PROFILE=m3 forge test
| PoolHandler | swap              | 1253  | 0       | 0        |
|-------------+-------------------+-------+---------+----------|
| PoolHandler | warp              | 1280  | 0       | 0        |
╰-------------+-------------------+-------+---------+----------╯
Suite result: ok. 1 passed; 0 failed; 0 skipped; finished in 3.45s (3.42s CPU time)
Ran 7 test suites in 3.47s (10.41s CPU time): 56 tests passed, 0 failed, 0 skipped (56 total tests)
exit=0

$ FOUNDRY_PROFILE=integration forge test
[PASS] test_setup_twinPoolsAreIdenticalAndTheTokenIsAcceptedByTheHook() (gas: 172937)
Suite result: ok. 8 passed; 0 failed; 0 skipped; finished in 11.56ms (6.39ms CPU time)
Ran 1 test for test/integration/ReplayDOTCapDepth.t.sol:ReplayDOTCapDepthTest
[PASS] test_capDepth_restoreBeforeSwapAtExactlyTheCap_logOnly() (gas: 1652446)
Suite result: ok. 1 passed; 0 failed; 0 skipped; finished in 13.27ms (1.37ms CPU time)
Ran 3 test suites in 13.71ms (33.24ms CPU time): 16 tests passed, 0 failed, 0 skipped (16 total tests)
exit=0

$ FOUNDRY_PROFILE=script forge build
193 │             acc = (acc << 4) | nibble;
    │                    ━━━
    │
    ╰ help: https://getfoundry.sh/forge/linting/uninitialized-local
exit=0

$ scripts/check-secrets.sh --self-test
secret gate self-test: all 9 planted violations caught, 0 false positives
exit=0

$ scripts/check-secrets.sh
secret gate: clean
exit=0

$ YAML parse of .github/workflows/ci.yml (ruby psych), jobs and names; existing jobs compared with origin/main
secrets | nil | steps=3 | last run: scripts/check-secrets.sh
contracts-m1 | "contracts (M1 gate, must be green)" | steps=6 | last run: cd contracts && forge test -vv
contracts-pending | "contracts (tests-first M3/M4; must COMPILE, tests expected red until then)" | steps=5 | last run: cd contracts && FOUNDRY_PROFILE=pending forge test
contracts-script | "contracts (script profile builds the deploy scripts)" | steps=4 | last run: cd contracts && FOUNDRY_PROFILE=script forge build
contracts-m3 | "contracts (m3 profile, hook suites and the gas gate)" | steps=4 | last run: cd contracts && FOUNDRY_PROFILE=m3 forge test
contracts-integration | "contracts (integration profile, ReplayDOT and ReplayGALA twin pools)" | steps=4 | last run: cd contracts && FOUNDRY_PROFILE=integration forge test
fingerprint-ts | nil | steps=8 | last run: npm run check:cast -w @breakwater/fingerprint
secrets: unchanged=true
contracts-m1: unchanged=true
contracts-pending: unchanged=true
fingerprint-ts: unchanged=true

$ git diff origin/main --stat -- contracts/src contracts/test docs/interfaces.md   (must be empty)
(lines: 0)

# finished
