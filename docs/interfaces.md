# Breakwater interfaces and canonical encoding (M1)

> **Status: PROPOSED, not frozen.**
>
> This file, `contracts/src/interfaces/**`, `contracts/src/lib/FieldIds.sol`, `packages/fingerprint/vectors.json` and `packages/fingerprint/schemas/*` become frozen only when all four developers approve them.
>
> | Developer | Approval |
> |---|---|
> | D1 | pending |
> | D2 | pending |
> | D3 | pending |
> | D4 | pending |
>
> Until then, any change is allowed, but every change must regenerate the vectors and keep all three implementations green (Solidity, TypeScript/viem, `cast`).

**Sources, in order of precedence:**
1. Plan v3 (`kind-crunching-wren…md`) §C, §D, §F, §J and the N-notes.
2. BUILD_PLAN Steps 2–6, 9–11 and 16.
3. TECHNICAL_ARCHITECTURE (TA) §3–§6.

Where they disagree, Plan v3 wins. Every deviation is listed in §10.

---

## 1. Field identifiers

| ID | `uint8` | Field | Tier | Label | MVP (Plan v3) |
|---|---|---|---|---|---|
| F0 | 0 | CONTROL_EPOCH | swap | self-reported | optional (`HAS_EPOCH`) |
| F1 | 1 | ADMIN_SET | swap | self-reported | **required, always present** |
| F2 | 2 | MINTER_SET | swap | self-reported | required for AccessControl tokens (`HAS_MINTERS`) |
| F3 | 3 | SAFE_CONFIG | swap | authoritative (singleton pinned) | cut (P3), masked |
| F4 | 4 | UPGRADE_PATH | swap | authoritative | **required, always present**, U0 or U2 only |
| F5 | 5 | LZ_DELEGATE | swap | authoritative | cut (P3), masked |
| F6 | 6 | LZ_RECEIVE_LIB | swap | authoritative | cut (P3), masked |
| F7 | 7 | SUPPLY_VELOCITY | rule (not hashed) | rule | required (LeakyBucket) |
| F8 | 8 | PRICE_BAND | rule (not hashed) | rule | separate `BreakwaterHookBand` variant only (P2) |
| F9 | 9 | CUSTODY_OUTFLOW | rule (not hashed) | rule | cut (P3) |
| T1 | 10 | LZ_ULN_CONFIG | trip | authoritative | cut (P3), masked |
| T2 | 11 | LZ_EXECUTOR_CONFIG | trip | authoritative | cut (P3), masked |
| T3 | 12 | LZ_PEER | trip | self-reported | cut (P3), masked |

- **Upgrade classes (`uint8`):**
  - `U0 = 0` IMMUTABLE;
  - `U1 = 1` BEACON;
  - `U2 = 2` TRANSPARENT_V4 (OZ 4.9.x);
  - `U3 = 3` GLASS;
  - `U4 = 4` TIMELOCKED.

  The MVP hook constructor accepts only U0 and U2. U1, U3 and U4 exist in the encoding so the format never changes.
- **Rule fields** F7, F8 and F9 are not fingerprints. They never enter `swapHash`, but their parameters are in `specHash`.

**Constants** (`contracts/src/lib/FieldIds.sol` == `packages/fingerprint/src/fields.ts`):

| Name | Value |
|---|---|
| `FP_VERSION` | `2` |
| `MANIFEST_KEY` | `"breakwater.manifest"` |
| `MANIFEST_KEY_HASH` | `keccak256("breakwater.manifest")` |
| `MINTER_ROLE` | `keccak256("MINTER_ROLE")` |
| `DEFAULT_ADMIN_ROLE` | `0x00…00` |
| `GETTER_GAS` | `30_000` |
| `ENS_GAS` | `120_000` |
| `MAX_RET` | `1024` (bytes) |
| `MAX_RET_LZ_CONFIG` | `2048` (bytes; `getConfig` only, P3) |
| `MAX_ROLE_MEMBERS` | `8` |
| `MAX_SAFE_OWNERS` | `10` |
| `MAX_MODULES` | `10` |
| `MAX_EIDS` | `2` |
| `MAX_CUSTODY` | `2` |
| `MANIFEST_LENGTH` | `204` |

## 2. `fieldMask` (`uint16`)

| Bit | Value | Name | Effect |
|---|---|---|---|
| 0 | `0x01` | `HAS_EPOCH` | F0 present |
| 1 | `0x02` | `ADMIN_OWNABLE` | F1 = `owner()`; otherwise F1 = the sorted `DEFAULT_ADMIN_ROLE` members |
| 2 | `0x04` | `HAS_MINTERS` | F2 present |
| 3 | `0x08` | `HAS_SAFE` | F3 present |
| 4 | `0x10` | `HAS_OAPP` | F5, F6, T1, T2 and T3 present; `eids` non-empty |
| 5 | `0x20` | `HAS_CUSTODY` | F9 active |

Bits 6–15 must be 0.

**Validity rules V1–V12.** These are checked by the hook constructor (M3, `InvalidSpec()`) and by `validateSpec` in TypeScript. The encoders themselves never enforce them.
- V1. `fieldMask & ~0x3f == 0`.
- V2. `ADMIN_OWNABLE` ⇒ `!HAS_MINTERS`. Ownable tokens have no role sets, so F2 is masked.
- V3. `HAS_OAPP` ⇔ `1 ≤ eids.length ≤ 2`. `!HAS_OAPP` ⇒ `oapp == endpoint == 0` and `eids == []`.
- V4. `eids` is strictly ascending, which also means no duplicates.
- V5. `!HAS_SAFE` ⇒ `safe == 0` and `pinnedCodehashes[2] == 0`.
- V6. `HAS_CUSTODY` ⇔ `1 ≤ custody.length ≤ 2`, and `custodyCaps.length == custody.length`. `!HAS_CUSTODY` ⇒ `custody == []`, `custodyCaps == []` and `custodyWindow == 0`.
- V7. `upgradeClass ≤ 4`. U0 and U3 ⇒ `aux == 0` and `pinnedCodehashes[1] == 0`.
- V8. `mode ∈ {0, 1}`. `mode == SNAPSHOT (1)` ⇔ `ensNode == 0`, and SNAPSHOT ⇒ `rootRegistry == 0`. MANAGED (0) ⇒ both are non-zero.
- V9. `Q ≥ T + 2·P`. `velocityWindow > 0`.
- V10. `manifestKeyHash == MANIFEST_KEY_HASH` and `fpVersion == FP_VERSION`.
- V11 (liveness, added after the M1 review). `T > 0` and `P > 0`. With `T = 0` a pending manifest would mature the moment it is seen, which removes the public-notice guarantee. `velocityCap == 0` is allowed: it means a fixed-supply token. The team should also decide a minimum T (open question Q6).
- V12 (non-zero bindings, added after the M1 review):
  - `token ≠ 0` and `pinnedCodehashes[0] ≠ 0`;
  - U1, U2 and U4 ⇒ `aux ≠ 0` and `pinnedCodehashes[1] ≠ 0`;
  - `HAS_SAFE` ⇒ `safe ≠ 0` and `pinnedCodehashes[2] ≠ 0`;
  - `HAS_OAPP` ⇒ `oapp ≠ 0` and `endpoint ≠ 0`;
  - `HAS_CUSTODY` ⇒ `custodyWindow > 0`, and no custody address is 0.
- **Constructor errors** (Plan v3 §F.1 and BUILD_PLAN Step 9 take precedence):
  - a V1–V12 violation, or a non-zero band or reopen-fee parameter, gives `InvalidSpec()`;
  - **Precedence (PROPOSED, M1 review):** these pure checks run **before** any deploy-time external read. So a spec that breaks V1–V12 gives `InvalidSpec()` even when a later read would also fail (for example U2 with `aux = 0`). The one exception is an `upgradeClass` in 0..4 but outside {U0, U2}, which keeps `UnreadableUpgradePath()` per Plan v3 §F.1;
  - an `upgradeClass` outside {U0, U2}, or a codehash mismatch at deploy, gives `UnreadableUpgradePath()`;
  - `fieldMask` bits outside the MVP set (`HAS_SAFE`, `HAS_OAPP`, `HAS_CUSTODY`), or a token shape the MVP can't read (for example more than 8 role members at deploy), gives `UnsupportedToken()`.
- **MVP-deployable** (Plan v3) additionally requires:
  - `fieldMask ⊆ {HAS_EPOCH, ADMIN_OWNABLE, HAS_MINTERS}`;
  - `upgradeClass ∈ {U0, U2}`;
  - `maxDropTicks == bandWindow == 0`;
  - `baseFeePips == 3000`;
  - `reopenFeeStartPips == reopenDecaySecs == 0`.

## 3. Canonical encoding (normative)

**General rules**
- Every hash is `keccak256` over **standard ABI encoding**: Solidity `abi.encode`, viem `encodeAbiParameters`, or `cast abi-encode` with the parameter list as a tuple and no selector. **`abi.encodePacked` is never used.**
- All integer types encode as 32-byte big-endian words. The declared widths below exist only to range-check inputs: a value outside its declared width is rejected, never truncated.
- **Address sets** (admins, minters, Safe owners, Safe modules) are sorted **ascending by numeric value** before encoding.
  - Duplicates are preserved. They cannot occur on-chain, because EnumerableSet and Safe lists are unique.
  - In TypeScript, sorting lowercase 40-hex-digit strings lexicographically is equivalent to numeric sorting.
- **Masked** means the field hash is `bytes32(0)`. A present field whose set is empty is `keccak256(abi.encode(address[]([])))`, which is not zero. Masked and empty are therefore always distinguishable.
- A masked field's raw values, if supplied, **must be ignored**.

### 3.1 Swap-tier field hashes `fh0 … fh6`

`fh_i = keccak256(abi.encode(<parameters>))` when present, otherwise `bytes32(0)`.

| Field | Present when | `abi.encode` parameter list |
|---|---|---|
| F0 | `HAS_EPOCH` | `(uint256 epoch)` |
| F1 | always | `ADMIN_OWNABLE`: `(address owner)`. Otherwise: `(address[] admins)`, sorted |
| F2 | `HAS_MINTERS` | `(address[] minters)`, sorted |
| F3 | `HAS_SAFE` | `(bytes32 singletonCodehash, address[] owners, uint256 threshold, address[] modules, address guard, address fallbackHandler, address moduleGuard)`; owners and modules sorted |
| F4 | always | see 3.2 |
| F5 | `HAS_OAPP` | `(address delegate)` |
| F6 | `HAS_OAPP` | `(uint32[] eids, address[] recvLib, bool[] isDefault, address[] timeoutLib, uint256[] expiry)`. Each array is parallel to `spec.eids` (ascending) and has the same length |

### 3.2 F4 upgrade-path tuples (BUILD_PLAN Step 9)

The class ID is **not** part of `fh4`. It is bound by `specHash.upgradeClass`.

Note: U3 `(bytes32, address, uint256)` and U4 `(bytes32, address, uint256)` have the same ABI shape. So `fh4(U3, implementation = X, upgradeCount = N)` equals `fh4(U4, timelock = X, minDelay = N)`. This is safe only because `specHash` binds `upgradeClass`, and a hook only ever compares `fh4` values computed under its own class.

| Class | `abi.encode` parameter list | Live source |
|---|---|---|
| U0 | `(bytes32 tokenCodehash)` | `EXTCODEHASH(token)` |
| U1 | `(bytes32 tokenCodehash, address beacon, address implementation, address beaconOwner)` | beacon = `spec.aux`; `beacon.implementation()`; `beacon.owner()` |
| U2 | `(bytes32 tokenCodehash, address proxyAdmin, address implementation, address proxyAdminOfToken, address proxyAdminOwner)` | proxyAdmin = `spec.aux`; `ProxyAdmin.getProxyImplementation(token)`; `ProxyAdmin.getProxyAdmin(token)`; `ProxyAdmin.owner()` |
| U3 | `(bytes32 tokenCodehash, address implementation, uint256 upgradeCount)` | `IGlassProxy(token).implementation()`, `.upgradeCount()` |
| U4 | `(bytes32 tokenCodehash, address timelock, uint256 minDelay)` | timelock = `spec.aux`; `getMinDelay()` |

### 3.3 Trip-tier hashes `th1 … th3` (P3; masked in the MVP)

- Per-eid entry hashes, one for each `eid` in `spec.eids` order:
  - `e1[eid] = keccak256(abi.encode(uint32 eid, address sendLib, bytes sendUln, address recvLib, bytes recvUln))`
  - `e2[eid] = keccak256(abi.encode(uint32 eid, bytes executorCfg))`
  - `e3[eid] = keccak256(abi.encode(uint32 eid, bytes32 peer))`
- `th_k = keccak256(abi.encode(bytes32[] e_k))` when `HAS_OAPP`, otherwise `bytes32(0)`.

### 3.4 Top-level hashes

```
swapHash = keccak256(abi.encode(uint256 FP_VERSION, bytes32 fh0, bytes32 fh1, bytes32 fh2, bytes32 fh3,
                                bytes32 fh4, bytes32 fh5, bytes32 fh6, uint32[] eids))
tripHash = keccak256(abi.encode(uint256 FP_VERSION, bytes32 th1, bytes32 th2, bytes32 th3, uint32[] eids))
specHash = keccak256(abi.encode(<the 29 parameters of §4, in that order>))      // flat parameter list
```

- In the MVP, with every trip field masked and `eids = []`, `tripHash` is a constant. It is never zero.
- **specHash in Solidity.** A flat 29-argument `abi.encode` hits "stack too deep" with `via_ir = false` (measured at M1). Solidity therefore computes `abi.encode(SpecParams memory s)`, where `SpecParams` is a struct with exactly the §4 fields in §4 order, and hashes the bytes **after the first 32-byte word**.
  - Because `SpecParams` is a dynamic tuple, that first word is the offset `0x20`, and the remainder is byte-identical to the flat encoding.
  - The golden vectors prove this against viem and `cast`.

### 3.5 Manifest (`breakwater.manifest`, an ENS text record)

`bw1:0x<swapHash>:0x<tripHash>:0x<specHash>`

- Exactly 204 ASCII characters, with lowercase hex only.
- `:` at offsets 3, 70 and 137. `0x` at offsets 4, 71 and 138.
- Any deviation means "no manifest" (fail-frozen).
- Compare decoded hashes, never strings.

## 4. Spec parameters (the `specHash` list, in order)

This is the TA §4 order verbatim, with `fieldMask` appended as parameter 29.

| # | Name | ABI type | MVP value | When cut or unused |
|---|---|---|---|---|
| 1 | `chainId` | `uint256` | `block.chainid` (Sepolia 11155111) | — |
| 2 | `rootRegistry` | `address` | ENSv2 RootRegistry (MANAGED) | `0` in SNAPSHOT |
| 3 | `token` | `address` | protected token | — |
| 4 | `oapp` | `address` | `0` | `0` unless `HAS_OAPP` |
| 5 | `endpoint` | `address` | `0` | `0` unless `HAS_OAPP` |
| 6 | `eids` | `uint32[]` | `[]` | `[]` unless `HAS_OAPP` |
| 7 | `safe` | `address` | `0` | `0` unless `HAS_SAFE` |
| 8 | `aux` (TA: `proxyAdmin`) | `address` | U2: ProxyAdmin; U0: `0` | U1: beacon; U4: timelock; U0/U3: `0` |
| 9 | `T` (notice, s) | `uint64` | demo 300 | — |
| 10 | `Q` (quarantine limit, s) | `uint64` | demo 720 | — |
| 11 | `P` (heartbeat, s) | `uint64` | demo 150 | — |
| 12 | `mode` | `uint8` | 0 MANAGED / 1 SNAPSHOT | — |
| 13 | `upgradeClass` | `uint8` | 0 or 2 | — |
| 14 | `pinnedCodehashes` | `bytes32[3]` | `[tokenCodehash, auxCodehash, 0]` | `[1] = 0` for U0/U3; `[2]` = Safe singleton codehash only if `HAS_SAFE` |
| 15 | `custody` | `address[]` | `[]` | `[]` unless `HAS_CUSTODY` |
| 16 | `custodyCaps` | `uint256[]` | `[]` | parallel to `custody` |
| 17 | `custodyWindow` | `uint64` | 0 | 0 unless `HAS_CUSTODY` |
| 18 | `velocityCap` | `uint256` | demo 1,000,000 tokens (in token base units) | — |
| 19 | `velocityWindow` | `uint64` | demo 3600 | — |
| 20 | `maxDropTicks` | `uint24` | 0 (F8 cut from core) | set only by `BreakwaterHookBand` |
| 21 | `bandWindow` | `uint64` | 0 | set only by `BreakwaterHookBand` |
| 22 | `G` (grace, s) | `uint64` | demo 300 | — |
| 23 | `baseFeePips` | `uint24` | 3000 (static 0.30%) | — |
| 24 | `reopenFeeStartPips` | `uint24` | 0 (reopening fee cut) | — |
| 25 | `reopenDecaySecs` | `uint64` | 0 | — |
| 26 | `ensNode` | `bytes32` | `namehash(<token>.<issuer>.eth)` | `0` in SNAPSHOT |
| 27 | `manifestKeyHash` | `bytes32` | `MANIFEST_KEY_HASH` | — |
| 28 | `fpVersion` | `uint256` | 2 | — |
| 29 | `fieldMask` | `uint16` | see §2 | — |

The demo values come from Plan v3 §F.2. They are "demonstration values, not recommendations".

## 5. Golden vectors: `packages/fingerprint/vectors.json` (format `breakwater.vectors/1`)

**Encoding conventions**
- Integers are decimal strings with no leading zeros (`"0"` for zero).
- Addresses, `bytes32` and `bytes` values are lowercase `0x` hex. An empty `bytes` value is `"0x"`.
- Booleans are JSON booleans.

```jsonc
{
  "format": "breakwater.vectors/1",
  "fpVersion": "2",
  "generatedBy": "packages/fingerprint/scripts/gen-vectors.ts",
  "constants": { "manifestKey": "breakwater.manifest", "manifestKeyHash": "0x…", "minterRole": "0x…",
                 "emptyAddressArrayHash": "0x…" },
  "cases": [ {
    "name": "kebab-case-unique",
    "description": "what it covers",
    "mvpDeployable": true,
    "sameHashesAs": "",                    // name of an earlier case with identical expected hashes, or ""
    "spec": { "chainId": "…", "rootRegistry": "0x…", "token": "0x…", "oapp": "0x…", "endpoint": "0x…",
              "eids": ["…"], "safe": "0x…", "aux": "0x…", "T": "…", "Q": "…", "P": "…", "mode": "…",
              "upgradeClass": "…", "pinnedCodehashes": ["0x…","0x…","0x…"], "custody": ["0x…"],
              "custodyCaps": ["…"], "custodyWindow": "…", "velocityCap": "…", "velocityWindow": "…",
              "maxDropTicks": "…", "bandWindow": "…", "G": "…", "baseFeePips": "…", "reopenFeeStartPips": "…",
              "reopenDecaySecs": "…", "ensNode": "0x…", "manifestKeyHash": "0x…", "fpVersion": "2",
              "fieldMask": "…" },
    "raw": {
      "f0": { "epoch": "…" },                                     // needed iff HAS_EPOCH
      "f1": { "owner": "0x…" }  |  { "admins": ["0x…"] },         // owner iff ADMIN_OWNABLE, else admins (unsorted allowed)
      "f2": { "minters": ["0x…"] },                               // needed iff HAS_MINTERS
      "f3": { "singletonCodehash": "0x…", "owners": [], "threshold": "…", "modules": [],
              "guard": "0x…", "fallbackHandler": "0x…", "moduleGuard": "0x…" },   // iff HAS_SAFE
      "f4": { "tokenCodehash": "0x…", /* class keys from §3.2 */ },
      "f5": { "delegate": "0x…" },                                 // iff HAS_OAPP
      "f6": { "recvLib": [], "isDefault": [], "timeoutLib": [], "expiry": [] },  // iff HAS_OAPP, parallel to eids
      "t1": { "sendLib": [], "sendUln": [], "recvLib": [], "recvUln": [] },      // iff HAS_OAPP
      "t2": { "executorCfg": [] },                                 // iff HAS_OAPP
      "t3": { "peer": [] }                                         // iff HAS_OAPP
    },
    "expected": { "fh": ["0x…" ×7], "th": ["0x…" ×3], "swapHash": "0x…", "tripHash": "0x…",
                  "specHash": "0x…", "manifest": "bw1:0x…:0x…:0x…" }
  } ]
}
```

**Raw-value rules**
- `raw` keys for masked fields may be present (see the masked-mutation case). Consumers must ignore them.
- **`raw.f1`.** Exactly the key selected by `ADMIN_OWNABLE` is read: `owner` if the bit is set, `admins` otherwise. If the other key is present, it is ignored.
- **Parallel arrays.** All arrays in `f6`, `t1`, `t2` and `t3` are parallel to `spec.eids`, so they have the same length and the same order.
- **Hashing uses `raw` only.** Encoders hash the `raw` values and never substitute `spec` values.
- **Consistency rule C-F4** (checked by validators and `verifyFields`, never by encoders). In a well-formed record:
  - `raw.f4.tokenCodehash == spec.pinnedCodehashes[0]`. On-chain, a mismatch reverts `ControlDrift(F4)` before any hashing.
  - `raw.f4.{beacon | proxyAdmin | timelock} == spec.aux` for U1, U2 and U4.
- **Version binding.** `swapHash` and `tripHash` use the constant `FP_VERSION`. `specHash` uses `spec.fpVersion`, which V10 requires to equal `FP_VERSION`.
- **Integer widths.** Every integer encodes to a 32-byte word, so a width error cannot show up in any hash. Widths (§4) are enforced on input, by the TS encoder's input parsing (`encode.ts`), `validateSpec` and the Solidity vectors reader. They are never enforced by truncation.
- `f4` keys by class:
  - U0: `tokenCodehash`;
  - U1: `+ beacon, implementation, beaconOwner`;
  - U2: `+ proxyAdmin, implementation, proxyAdminOfToken, proxyAdminOwner`;
  - U3: `+ implementation, upgradeCount`;
  - U4: `+ timelock, minDelay`.

**Required cases** (at least 12, generated by script, never written by hand; synthetic addresses and codehashes come from `keccak256("bw.vector.<label>")`):

1. Every optional field masked (`fieldMask = 0`), AccessControl F1, U0.
2. The MVP ANKR shape: U2, AccessControl, `HAS_MINTERS`, MANAGED, `ensNode = namehash("ankr.issuer.eth")`.
3. The same as 2, with the admin and minter inputs unsorted. Its hashes must equal case 2 (`sameHashesAs`).
4. An empty minter set (`HAS_MINTERS`, `minters = []`). `fh2` is non-zero and differs from masked.
5. Ownable F1 in SNAPSHOT mode, U0.
6. All optional fields set (`HAS_EPOCH | HAS_MINTERS | HAS_SAFE | HAS_OAPP | HAS_CUSTODY`), 2 eids, U1. Not MVP.
7. 1 eid with `HAS_OAPP`, U3. Not MVP.
8. U1 beacon, with nothing else optional.
9. U3 glass.
10. U4 timelock.
11. Boundaries:
    - 8 admins and 8 minters;
    - epoch `2^256−1`;
    - eid `2^32−1`;
    - 10 Safe owners and 10 modules;
    - `uint64` max durations and `uint256` max caps;
    - empty and longer than 32-byte `bytes` in the ULN and executor configs.
12. A mutation of case 2 (one extra minter): only `fh2`, `swapHash` and the manifest change.
13. A masked mutation of case 1 (`raw.f0.epoch` set while `HAS_EPOCH` is off): the hashes equal case 1.
14. A mutation of case 2 for the ANKR attack (U2 `implementation` changed): only `fh4`, `swapHash` and the manifest change.
15. Case 2 in SNAPSHOT mode (`mode = 1`, `ensNode = rootRegistry = 0`): only `specHash` and the manifest change.

**Verification (all must agree byte for byte).** The vectors are **generated** by TypeScript/viem (`scripts/gen-vectors.ts`). Two implementations that share no code with the generator re-derive them independently:
- (a) Solidity, `contracts/test/m1/FingerprintVectors.t.sol`, using `contracts/src/lib/FingerprintEncoding.sol`. It was written from this document without reading the TS code.
- (b) Foundry `cast abi-encode` + `cast keccak`, `packages/fingerprint/scripts/cast-check.ts`. It imports nothing from `src/`.

`packages/fingerprint/test/vectors.test.ts` (vitest) is a **regression lock** on the TS encoder. It is not an independent check.

## 6. `breakwater.fields` (an ENS text record): canonical JSON

Schema: `packages/fingerprint/schemas/fields.schema.json`.

**Canonical form:**
- Keys are sorted recursively (code-point order).
- No insignificant whitespace (`JSON.stringify` of the key-sorted value).
- **String escaping** is exactly ECMA-262 `JSON.stringify`:
  - `"` and `\` are escaped;
  - U+0008, U+0009, U+000A, U+000C and U+000D are written `\b \t \n \f \r`;
  - other code points below U+0020 are written `\u00xx` with lowercase hex;
  - lone surrogates are written `\udxxx`;
  - every other character, including non-ASCII, is emitted as raw UTF-8.

  A publisher in another language must match this byte for byte (in Python, `ensure_ascii=False`). Every value except `policyHints.note` is ASCII.
- Integers are decimal strings. Addresses, `bytes32` and `bytes` are lowercase `0x` hex.
- Unknown keys are rejected.
- A record is accepted only if `raw === canonicalize(JSON.parse(raw))` byte for byte (Plan v3 P1), **and** every hash recomputes.

```jsonc
{
  "chainId": "11155111",
  "fields": {                       // keys F0..F6, T1..T3: all ten always present
    "F1": { "hash": "0x…", "label": "self-reported", "masked": false, "raw": { "admins": ["0x…"] }, "tier": "swap" },
    "F3": { "hash": "0x000…000", "label": "authoritative", "masked": true, "tier": "swap" }   // masked: no raw
  },
  "format": "breakwater.fields/1",
  "fpVersion": "2",
  "hashes": { "specHash": "0x…", "swapHash": "0x…", "tripHash": "0x…" },
  "hook": "0x…",                    // zero address before deployment
  "policyHints": { "note": "…", "relevantTriggers": ["newMinter"] },
  "poolId": "0x…",                  // zero before pool initialisation
  "spec": { /* the 29 §4 parameters, same encoding as vectors.json spec */ },
  "token": "0x…"                    // must equal spec.token
}
```

- **Labels and tiers are fixed per field** (see §1):
  - `authoritative`: F3, F4, F5, F6, T1, T2;
  - `self-reported`: F0, F1, F2, T3.
- **Stricter than the vectors (§5).** A published record carries `raw` only for present fields, and `raw.F1` has exactly one key (`owner` or `admins`).
- **C-F4** (§5) is checked by `verifyFields`. Such records can pass the schema and still be rejected.
- **Binding.** No hash covers the top-level `chainId`, `fpVersion`, `hook` or `poolId`.
  - `verifyFields` requires `chainId == spec.chainId` and `fpVersion == spec.fpVersion`, and it runs V1–V12.
  - **Consumers must still** compare `hashes.specHash` with the live `hook.specHash()`, and pass the expected `chainId`, `hook` and `poolId` as `verifyFields` options.
- **`policyHints.note`** is ≤ 280 characters of untrusted issuer text. Agents display it and **never** interpret it.
- **`policyHints.relevantTriggers`** is a subset of the policy trigger enum (§7).

## 7. LP-agent policy: `policy.schema.json`

A local configuration file. It is never published to ENS.

| Key | Type | Rule |
|---|---|---|
| `format` | const `"breakwater.policy/1"` | |
| `triggers` | array, unique | items from `newAdmin`, `newMinter`, `implementationChanged`, `unverifiableDiff`, `delegateBecomesEOA`, `thresholdLowered`, `unknownDVN`, `newPeer` |
| `dvnAllowlist` | array of lowercase addresses, unique | may be empty |
| `maxPriceImpactBps` | integer | 0–10000 |
| `slippageBps` | integer | 0–10000 |
| `maxSellAmount` | decimal string (uint256) | |
| `deadlineSecs` | integer | 1–3600 |
| `dryRun` | boolean | |

- All keys are required. No additional keys are allowed.
- The MVP triggers are `newAdmin`, `newMinter`, `implementationChanged` and `unverifiableDiff` (Plan v3 §G). The others belong to cut fields.

## 8. Interfaces

| File | Status | Notes |
|---|---|---|
| `contracts/src/interfaces/IBreakwaterHook.sol` | PROPOSED core (Plan v3) | TA §6 reconciled with v3. Changes are listed in §10 |
| `contracts/src/interfaces/IBreakwaterHookVariants.sol` | PROPOSED, P2/P3 | `IBreakwaterTrip` (LZ trip tier), `IBreakwaterBand` (F8), `IBreakwaterCustody` (F9) |
| `contracts/src/interfaces/IControlEpoch.sol`, `IGlassProxy.sol` | PROPOSED | token-side (TA §6) |
| `contracts/src/interfaces/external/*.sol` | PROPOSED | only the functions the hook calls, each with an upstream source link at a pinned commit |

`packages/fingerprint/abi/IBreakwaterHook.json` is generated with `forge inspect IBreakwaterHook abi --json`. Never edit it by hand.

## 9. Environment variables (names only; Plan v3 N7 overrides BUILD_PLAN Step 1)

- **Local `.env`** holds non-secret configuration only:
  - `SEPOLIA_RPC_URL`, `BASE_SEPOLIA_RPC_URL`;
  - `DEPLOYER_ACCOUNT`, `ATTACKER_ACCOUNT`, `ISSUER_ACCOUNT` (Foundry keystore **names**, used with `--account`);
  - `ENS_NAME`, `HOOK_ADDRESS`, `OLLAMA_HOST`.
- **Never in `.env` or in the repo:** private keys or mnemonics.
- **Secret names that exist only in Vercel Production** (and the Worker or GitHub secret store): `KEEPER_PK`, `LP_AGENT_PK`, `CRON_SECRET`, `UNISWAP_API_KEY`.
- `scripts/check-secrets.sh` enforces this rule.

## 10. Deviations and open questions (for team approval)

**Plan v3 changes applied to TA §6 / BUILD_PLAN Step 3:**
1. Every event carries `address indexed caller` first (Plan v3 §F.2.6).
2. Added `PromotionRequired()` (Plan v3 §D, D5).
3. Added `UnsupportedToken()` (Plan v3 §F.1).
4. `Reopened` carries `oldSupply` and `newSupply` (Plan v3 R6).
5. Moved out of the core interface into `IBreakwaterHookVariants.sol`:
   - `trip()`, `liveTripFields()` and `DefaultPathwayNotAllowed` (P3);
   - `bandHeadroom()` and `PriceBandExceeded` (F8, P2 variant);
   - `CustodyOutflowExceeded` (F9, P3).
6. Hook permissions are `beforeInitialize | beforeAddLiquidity | beforeSwap` only, with a static fee of 3000.
   - Plan v3 §C and §F.2 **supersede** BUILD_PLAN Step 7 G3, BUILD_PLAN Step 15 (`afterSwap`, `DYNAMIC_FEE_FLAG`) and Plan v3's own older MVP bullet that lists `afterSwap`.
   - X2 is covered by `contracts/test/m1/HookFlagsProbe.t.sol`.

**New proposals (M1, for the tests-first R-series; strike any of them at review):**
7. `ManifestCancelled` gains `uint8 reason`: 0 = REVERTED_TO_ACTIVE, 1 = EXPIRED (`T+G`), 2 = REPLACED.
8. `reopen()` errors, replacing BUILD_PLAN's reuse of `PoolQuarantined`:
   - `NotQuarantined()`;
   - `ReopenWindowClosed(uint64 deadline)`;
   - `NoEligiblePending()`;
   - `LiveNotPending(bytes32 pendingSwapHash, bytes32 liveSwapHash)`;
   - `ManifestNotConfirmed()`.
9. `InvalidSpec()` for constructor parameter validation (§2 V1–V12, `Q ≥ T+2P`).

**Encoding refinements** (BUILD_PLAN Step 6 left these open):
10. `fieldMask` is appended as `specHash` parameter 29.
11. Per-eid trip hashes are `th_k = keccak256(abi.encode(bytes32[] entryHashes))`.
12. `aux` generalises TA's `proxyAdmin` slot (beacon, ProxyAdmin or timelock).
13. Integer widths (§4) are fixed.
14. `specHash` in Solidity uses the struct-encode-skip-offset method (§3.4). The bytes are identical to TA's flat formula.

**Implementation deviations from BUILD_PLAN:**
15. **Remappings.** The prefixes are `@uniswap/v4-core/`, `@uniswap/v4-periphery/` and `@openzeppelin/uniswap-hooks/`, not `v4-core/` and so on. A second alias would compile v4-core twice and make two distinct `PoolKey` types.
16. **Dependencies.** They are vendored from commit tarballs (`scripts/vendor-deps.sh`, `contracts/deps.lock`), not as git submodules: the team ruled out `git init` for M1. `contracts/lib/` is git-ignored and must be re-fetched with the script.
17. **LayerZero packages.** Not vendored: they are cut (P3), and the hook only needs our own `IEndpointV2Subset` / `IOAppPeers`.

**Further deviations found in the M1 review:**
18. **X3 is only partly closed.** Plan v3 §I lists "mined salt for the flags" under M1. M1 shows HookMiner feasibility for the exact three-flag set on the probe hook's init code (`contracts/test/m1/HookMinerFeasibility.t.sol`). The real deploy salt depends on the final hook init code and constructor arguments, so it is mined at M3.
19. **§6 record shape vs BUILD_PLAN Step 6.**
    - `version` is replaced by `format` (`"breakwater.fields/1"`) plus `fpVersion`.
    - `hashes` and `poolId` are added; Plan v3 §F.3 says the record carries the pool.
    - Each field entry carries `hash`, `label`, `tier` and `masked`.
20. **New validity rules V11 and V12 (§2)**, plus the constructor-check precedence (§2). Both were added after the M1 review. Pending tests `test_M3_CT08`–`CT10` cover them; assumption A-H17 covers the precedence.

**Open questions:**
- **Q1. Resolved at source level (M1).** ENSv2 `getSubregistry(string)` and `getResolver(string)` take a `string` label.
  - Source: `ensdomains/contracts-v2@07e55a0` `IRegistry.sol` L11/L16.
  - Detail: `docs/upstream-interfaces.md`.
  - Still open at M2 (G2, X11): whether the **deployed** Sepolia contracts match this source.
- **Q2.** The Sepolia RootRegistry full address is not yet confirmed (BUILD_PLAN G2). The vectors use synthetic addresses only.
- **Q3.** The keeper may need an explicit `quarantineField` in `Status`. Today it reads it from the `Quarantined` event.
- **Q4. UUPS proxy declared as U0** (from the tests-first review, A-U4). U0 pins only `EXTCODEHASH(token)`, and a UUPS proxy's codehash never changes when it is upgraded. Decide whether U0 must also require empty ERC-1967 implementation and admin slots at deploy. Without that check, a UUPS token could pass as "immutable".
- **Q5. Payload of `ControlDrift(F4)`.** The pending tests assume:
  - the library-level codehash check carries raw codehashes `(pinned[0], EXTCODEHASH(token))` (A-U1);
  - hook-level drift carries the field hashes `fh_i` (A-H1).

  Decide on one convention, or document both in NatSpec.
- **Q6. Minimum notice period.** V11 forbids only `T = 0` and `P = 0`. Decide whether the hook enforces a floor (for example T ≥ 1 h for production), with the demo values (T = 300 s) allowed only on testnets.
