---
title: Text records for a token's control-plane notice (breakwater.manifest, breakwater.fields)
status: Draft (not submitted to ENS)
type: Standards Track (text record keys)
created: 2026-12-06
requires: ENSIP-5 (text records), ENSIP-10 (wildcard resolution, `resolve(bytes,bytes)`)
---

# ENSIP draft: `breakwater.manifest` and `breakwater.fields`

> **Status: PROPOSED.** This is a draft written from the Breakwater repository. It has not been submitted to or reviewed by ENS.
>
> **Labels.**
> - Formats and rules are PROPOSED.
> - Behaviour is TESTED (LOCAL) where a test is named; tests were re-run on 2026-12-06 (`docs/evidence/submission-docs/`), against ENS mocks.
> - Sepolia facts are MEASURED (SEPOLIA), backed by tx hashes in `docs/evidence/m6-managed/README.md`.
>
> The formats below are copied from `docs/interfaces.md` §3.5 and §6, `contracts/src/lib/ManifestReader.sol` and `packages/fingerprint/src/{manifest,canonical}.ts`. If anything here disagrees with those files, the files win.
>
> `docs/interfaces.md` is itself still **PROPOSED, not frozen**: D1 and D3 approved, D2 and D4 pending.

## Abstract

This draft defines two ENS text-record keys that a token issuer sets on a name it controls:

- **`breakwater.manifest`** is a fixed-length, 204-character commitment to the token's control plane: admins, minters, code, and the policy parameters. On-chain readers parse it with fixed offsets.
- **`breakwater.fields`** is canonical JSON that discloses the raw values behind each hash, for off-chain readers.

A Uniswap v4 hook (`BreakwaterHook`) reads `breakwater.manifest` outside the swap path. It promotes an announced control-plane change only after a public notice period T, and it reverts swaps on a change that was never announced.

## Motivation

A token's admin set, minter set or code can change, and a pool keeps trading against the new state.

The repository replays two such patterns on Sepolia, with its own test tokens, on twin pools (DEMONSTRATED (SEPOLIA), `docs/replays.md`, `docs/evidence/m4-sepolia/phase4-summary.md`):
- **An admin grant through a forged message (DOT / Hyperbridge pattern).** It drained 9621 bps of the hookless pool's test stablecoin in one transaction.
- **A bulk mint by a minter that already held the role (GALA pattern).** It drained 906 bps.

The protected twin of each pool reverted the same attack.

An issuer that intends a change needs a place to announce it that has three properties:
1. **Owned by the issuer.** ENS name ownership gives this.
2. **Public and timestamped by observation.** Anyone can read it, and the hook records when it first saw a value.
3. **Machine-readable.** A contract can parse it with bounded gas.

A text record on the issuer's ENS name meets all three without a new registry contract.

## Specification

The key words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.

### 1. `breakwater.manifest`

**Format** (`docs/interfaces.md` §3.5):

```
bw1:0x<swapHash>:0x<tripHash>:0x<specHash>
```

- The value MUST be exactly **204** ASCII characters.
- Bytes 0–2 MUST be `bw1`.
- `:` MUST be at offsets **3, 70 and 137**, and `0x` at offsets **4, 71 and 138**. Offsets are zero-based, counted in bytes.
- The three 64-digit hashes start at offsets **6, 73 and 140** (`ManifestReader.parseManifest`).
- Hex digits MUST be **lowercase** (`0-9`, `a-f`). Uppercase is a deviation.
- A manifest in which **any** of the three hashes is `bytes32(0)` is **malformed** (P21): zero is the "none" sentinel.
- **Any deviation means "no manifest"** (fail-frozen). A parser MUST return "no manifest" and MUST NOT try to repair or normalise the value.
- Consumers MUST compare **decoded hashes**, never strings.
- Formatters MUST refuse to produce a manifest with a zero hash (`formatManifest` in `packages/fingerprint/src/manifest.ts`).

Reference regular expression, applied after the length check (`packages/fingerprint/src/manifest.ts`):

```
^bw1:0x([0-9a-f]{64}):0x([0-9a-f]{64}):0x([0-9a-f]{64})$
```

**What the three hashes commit to** (`docs/interfaces.md` §3):
- **`swapHash`** = `keccak256(abi.encode(uint256 FP_VERSION, bytes32 fh0, …, bytes32 fh6, uint32[] eids))`. It covers the swap-tier field hashes:
  - F0 control epoch;
  - F1 admin set or owner;
  - F2 minter set;
  - F3 Safe config;
  - F4 upgrade path or codehash;
  - F5 and F6, the LayerZero fields.

  A masked field is `bytes32(0)`.
- **`tripHash`** = `keccak256(abi.encode(uint256 FP_VERSION, bytes32 th1, bytes32 th2, bytes32 th3, uint32[] eids))`. In the MVP it is a constant (all trip fields masked), and it is never zero.
- **`specHash`** = `keccak256` of the standard ABI encoding of the 29 spec parameters, in the order of `docs/interfaces.md` §4. These are the chain, the token, the notice period T, the quarantine limit Q, the heartbeat P, the grace G, the velocity cap and window, `ensNode`, `fieldMask`, and the rest.
- All hashing uses standard `abi.encode`, never `abi.encodePacked`. Address sets are sorted ascending.
- `FP_VERSION` is `2`.
- Golden vectors: `packages/fingerprint/vectors.json` (15 cases), re-derived independently in Solidity and with `cast`.

### 2. `breakwater.fields`

**Format** (`docs/interfaces.md` §6; schema `packages/fingerprint/schemas/fields.schema.json`):

- `format` is `"breakwater.fields/1"`, and `fpVersion` is `"2"`.
- **Canonical JSON:**
  - keys sorted recursively by code point;
  - no insignificant whitespace (the `JSON.stringify` of the key-sorted value);
  - string escaping exactly as ECMA-262 `JSON.stringify`: `"` and `\` escaped; U+0008, U+0009, U+000A, U+000C and U+000D written as `\b \t \n \f \r`; other code points below U+0020 written `\u00xx` in lowercase hex; lone surrogates written `\udxxx`; every other character emitted as raw UTF-8.
- Integers are decimal strings. Addresses, `bytes32` and `bytes` values are lowercase `0x` hex.
- Unknown keys MUST be rejected.
- `fields` has all ten keys, F0–F6 and T1–T3. Each entry carries `hash`, `label`, `masked` and `tier`, and **`raw` only when the field is present**. `raw.F1` has exactly one key, `owner` or `admins`.
- **Labels are fixed per field:**
  - `authoritative`: F3, F4, F5, F6, T1, T2;
  - `self-reported`: F0, F1, F2, T3.
- `policyHints.note` is at most 280 characters of **untrusted issuer text**. Readers display it and MUST NOT interpret it.

**Acceptance rule** (`verifyFields` in `packages/fingerprint/src/canonical.ts`). A reader MUST reject the record if any of these holds:
1. `raw !== canonicalize(JSON.parse(raw))` byte for byte;
2. the record fails the schema;
3. `token !== spec.token`, `chainId !== spec.chainId`, or `fpVersion !== spec.fpVersion`;
4. a `masked` flag disagrees with `spec.fieldMask`;
5. consistency rule C-F4 fails;
6. a validity rule V1–V14 fails;
7. any field hash, `specHash`, `swapHash` or `tripHash` fails to recompute;
8. the record's hashes differ from the `breakwater.manifest` hashes.

**Binding.** No hash covers the top-level `chainId`, `fpVersion`, `hook` or `poolId`. Readers MUST therefore:
- compare `hashes.specHash` with the live `hook.specHash()`;
- check `chainId`, `hook` and `poolId` against values they already expect.

### 3. Where the records live

- The records are set on the issuer's name. The demo spec uses the shape `<token>.<issuer>.eth` (`docs/interfaces.md` §4, `ensNode`). The Sepolia deployment uses `breakwater-demo.eth`.
- The hook takes the name **only as leaf-first labels** and derives the DNS-encoded name and `namehash(labels)` itself. In MANAGED mode the constructor requires `namehash(labels) == ensNode` (C5).
- At most **3 labels** (C6), each **1 to 63 bytes**.

### 4. How the on-chain reader resolves (ENSv2)

`ManifestReader.read(rootRegistry, labels)` takes these steps:
1. It walks `rootRegistry.getSubregistry(labels[n-1])` and so on down to the parent, then calls `parent.getResolver(labels[0])`.
2. It calls `resolver.resolve(dnsName, abi.encodeCall(text, (node, "breakwater.manifest")))`.
3. It decodes two levels, `bytes` and then `string`, with a bounded decoder that never reverts.
4. It runs the fixed-offset parse from §1.

**Bounds:**
- Every call is a `STATICCALL` with **120,000 gas** (`ENS_GAS`) and a **1,024-byte** return cap (`MAX_RET`).
- The worst case is n + 1 capped calls.
- A zero, codeless, reverting or looping registry or resolver, a zero (missing or expired) entry, or an over-long return gives `ok = false`. No path reverts.

The Sepolia ENSv2 addresses used are RootRegistry `0xb458d6a3a77919449d03e7a6903c26827c1ec43f` and ETHRegistry `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4` (`docs/interfaces.md` §9).

## Resolver recommendations

1. **Return the manifest byte for byte.** Do not trim, case-fold or re-encode it. A single changed byte makes it "no manifest".
2. **Keep `breakwater.manifest` cheap to read.** The hook gives each ENS call 120,000 gas and accepts at most 1,024 bytes of returndata. The 204-character manifest's ABI-encoded return fits.
3. **`breakwater.fields` is for off-chain readers only.** The hook never reads it. Its size can exceed `MAX_RET`: the Sepolia record is 3,213 bytes (`docs/evidence/m6-managed/README.md`).
4. **Restrict who can set the two keys.** The repository relies on the name owner, its parent and its subregistry as the trust root (see Security considerations). The Sepolia demo used a `PermissionedResolver` proxy deployed for the name (`docs/evidence/m6-managed/README.md`, step B3).
5. **Publish `breakwater.fields` before `breakwater.manifest`.** A reader that sees a new manifest can then fetch the matching disclosure at once. The Sepolia setup did this: D1 (fields), then D2 (manifest).

## Security considerations

1. **Fail-frozen.**
   - An unreadable, malformed or foreign ENS record is "no manifest".
   - It **freezes promotions**: no pending change can become active while ENS does not confirm it in the same `poke`.
   - It **never blocks swaps whose live state matches the active one**.
   - Tests (local, against ENS mocks): `test_M4_SM10_pokeIsFailFrozenOnBadEns`, `testFuzz_pokeNeverRevertsOnArbitraryResolverReturndata`, `test_M3_D1_…` to `test_M3_D3_…`, `test_M4_D6_…`.
2. **The hook never reads ENS in the swap path.**
   - ENS is read only in the constructor, `poke()` and `reopen()`.
   - A matured but unpromoted pending manifest makes the swap revert `PromotionRequired()` rather than read ENS.
   - Test: `test_M3_D4_noEnsCallDuringSwaps`.
3. **What a hostile or compromised record can do, and its bound.** A record can only **start, replace or cancel a public countdown**. Each of these emits `ManifestPending` or `ManifestCancelled`. It cannot make a swap succeed against a control plane that differs from the active one before T has passed with that value seen in ENS. Concretely:
   - **Starting a countdown pauses liquidity adds** while the pool is PENDING (`AddsPaused`, `test_M4_SM04_addsPausedWhilePending`). Swaps and removals continue.
   - **Replacing the value restarts the clock** (`test_M4_SM03_…`, `test_M4_S5a_…`). A bound on consecutive replacements is **not specified** (P20 gave no number). A hostile name owner can therefore keep a pool PENDING, and adds paused, for as long as it keeps replacing the value.
   - **After a quarantine, the record decides whether `reopen` is possible.** Without a matching, matured, heartbeat-fresh manifest before Q, the pool becomes EXIT_ONLY: swaps and adds closed, removal open.
   - **A squatter alone cannot legitimise drift.** Promotion also requires the token's live state to equal the announced one.
4. **Trust root.** The ENS name owner, its parent and its subregistry decide liveness (P20, `docs/interfaces.md` §11). Whoever controls the name controls the notice channel, so a pool is only as independent as the name.
5. **MANAGED deploy fails closed.** A missing or malformed manifest at construction gives `ManifestMalformed`. A foreign spec or a non-live swap hash gives `SpecMismatch` (`test_M3_CT03_…` to `test_M3_CT06_…`).
6. **Grace expiry needs no ENS.** A pending value that never became live is cancelled after `firstSeen + T + G`, even if ENS is unreadable then (`test_poke_graceExpiryFiresEvenWhenEnsIsUnreadable`).
7. **Heartbeat.** A pending value must be seen again within P. A gap restarts the notice period while ACTIVE or PENDING (`test_M4_S5b_…`). Known limit HK-3: while QUARANTINED a gap only refreshes `lastSeen`.
8. **Self-reported fields.** F0, F1, F2 and T3 are labelled `self-reported`. The manifest commits to them; it does not prove that they describe the issuer's intent.
9. **`policyHints.note` is untrusted text.** Agents display it and never interpret it.

## Backwards compatibility

- These are new keys, and no existing record uses them.
- The `bw1:` prefix and `fpVersion` version the format. A reader that sees another prefix treats it as "no manifest".
- Field IDs U1–U4 and the cut fields stay in the encoding so that the format does not change when they are built. The MVP hook refuses them at deploy.

## Reference implementation

- **On-chain reader:** `contracts/src/lib/ManifestReader.sol`, a library that never reverts.
- **Off-chain:** `packages/fingerprint`. It contains `formatManifest` and `parseManifest` (`src/manifest.ts`), `canonicalize` and `verifyFields` (`src/canonical.ts`), the encoders (`src/encode.ts`), `vectors.json` and the JSON schemas.
- **Issuer CLI:** `tools/bw-cli` (`bw fingerprint`, offline).
- **Tests:** local, against ENS mocks: `contracts/test/pending/unit/ManifestReader.t.sol`, and the hook suites listed above.
- **Sepolia (MEASURED (SEPOLIA), setup only):**
  - `breakwater-demo.eth` was registered;
  - `breakwater.fields` was set (tx `0x4075e3820799dbbabe96e2ec1b1703d05e63989b491ccc20c8f983b9b691f8ab`), then `breakwater.manifest` (tx `0x46a1f36d8df65da022beae41fa4b8af86169ab4f58cb9b79c6dbed7bf42e750b`);
  - a MANAGED hook at `0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880` was deployed (tx `0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb`). Its constructor read the manifest through the production `ManifestReader`, and the hook then reported ACTIVE with the manifest's hashes.

  Source: `docs/evidence/m6-managed/README.md`.
- **Sepolia, live demo on `breakwater-demo.eth` (2026-12-06), DEMONSTRATED (SEPOLIA):** an announced change in `breakwater.manifest` was promoted after T (step H: HR-1 [`0xa956dee0…93d1`](https://sepolia.etherscan.io/tx/0xa956dee0abc169e58791e9b7d6d9e33df07cb939f59e6009bc82433799bd93d1), HR-4 [`0xf45f7f7a…6144`](https://sepolia.etherscan.io/tx/0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144)), and an unannounced change made swaps revert and the pool quarantined (step I: I3b [`0xd1e7d269…1d28`](https://sepolia.etherscan.io/tx/0xd1e7d2698a9579d26eaf92cd5adf06fecbb220cf4c1f8348cb7f90fed0f91d28), I4 [`0xac7b9449…7a56`](https://sepolia.etherscan.io/tx/0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56)). It was not one clean take: attempt 1 missed the grant window, and attempt 2 quarantined the pool by an operator error. Source: `docs/evidence/m7-live-demo/README.md`.

## Open questions

1. **Bound on REPLACED cycles.** Should the standard cap how often a pending value can be replaced, to limit how long adds stay paused? P20 left this open.
2. **Size limit for `breakwater.fields`.** Should the standard state one, given that the Sepolia record is 3,213 bytes?
3. **Minimum T.** Production floors are T ≥ 3600 s and P ≥ 600 s, and testnets allow T ≥ 60 s (V13). Should the ENSIP recommend a floor, or leave it to each hook?
4. **Uppercase hex.** Should readers accept uppercase hex? The current rule (lowercase only) is stricter than many ENS text consumers.
5. **Key namespace.** Keep `breakwater.*` or move to a neutral prefix before submission?
6. **Approval.** `docs/interfaces.md` still needs the D2 and D4 approvals before the format is frozen.
