# M8: ENS names for the keeper and the LP exit agent (PLAN, not executed)

**Status: nothing has been sent to Sepolia.** Every command below is for the owner to sign. The sequence was rehearsed once on a local anvil fork of Sepolia (2026-12-06, about 19:40 IST, deployer impersonated); results are in "Fork rehearsal" below.

Goal: `keeper.breakwater-demo.eth` and `lp-exit.breakwater-demo.eth` resolve live to the agents' addresses, with text records `breakwater.role`, `breakwater.hook` and `url`, so anyone can find and verify the agents from the issuer's own name. The UI's Agents block (`ui/src/main.js`, `agentsBlock`) already resolves these names and shows "not set" until the records exist.

## What we found (read-only, Sepolia, public RPC)

| Read | Result | Meaning |
|---|---|---|
| `UniversalResolver(0xeEeE…EeEe).findResolver(dns("breakwater-demo.eth"))` | `0xC8Cc69230608844166767da2eF2a1525351f309F`, offset 0 | our resolver (M6 step B3) |
| `findResolver(dns("keeper.breakwater-demo.eth"))` | same resolver, offset 7 | subnames already fall back (wildcard) to our resolver; no subregistry exists |
| `ETHRegistry(0xd4eb…a8b4).getSubregistry("breakwater-demo")` | `0x0` | M6 step B6 registered the name with no subregistry |
| `PermissionedResolver(0xC8Cc…309F).roles(ROOT, deployer)` | bits 4 and 132 = `ROLE_SET_TEXT` + `ROLE_SET_TEXT_ADMIN` | the deployer can write **text** records for any name on this resolver, but **not** `addr`: the deployer holds neither `ROLE_SET_ADDRESS` (bit 0) nor its admin (bit 128), so it cannot grant it to itself (other accounts not checked) |
| `ETHRegistry.roles(labelhash("breakwater-demo"), deployer)` | bits 20, 24, 148, 152, 156 | the deployer holds `ROLE_SET_SUBREGISTRY` and `ROLE_SET_RESOLVER` (+ admins) on `breakwater-demo.eth` |

Role constants: `docs/evidence/g1/upstream/src/resolver_libraries_PermissionedResolverLib.sol`, `registry_libraries_RegistryRolesLib.sol`. The resolver's `initialize` grants roles and then runs `calls` through `multicall` with the factory as `msg.sender`, so records are written in a separate transaction (`resolver_PermissionedResolver.sol` L119-L126).

## Options

- **A. Text records only (1 transaction, no new contract).** `multicall` of `setText` on the existing resolver for the two subnames. Resolves today through the wildcard, but there is **no `addr` record**: the name would not resolve to the agent's address. Does not meet the goal.
- **B. Recommended: a subregistry + an agents resolver (6 transactions).** The existing resolver and the `breakwater.manifest` record the hook reads are not touched (`breakwater-demo.eth` keeps resolver `0xC8Cc…309F`; checked on the fork).

## TX0 (independent, 1 transaction): name the hook from the issuer's ENS name

So that the UI does not need a configured hook address: `setText(dns("breakwater-demo.eth"), "breakwater.hook", HOOK)` on the **existing** resolver `0xC8Cc…309F`. The deployer already holds `ROLE_SET_TEXT` there. The hook itself reads only the `breakwater.manifest` key, so this record does not affect it. Until TX0 is mined the UI reads the configured address and labels it "configured fallback"; after it, the UI labels the hook "from ENS record breakwater.hook". Fork rehearsal: status 1, gas used 372,563; the UI built against the fork showed "from ENS record breakwater.hook".

```sh
cast send 0xC8Cc69230608844166767da2eF2a1525351f309F "setText(bytes,string,string)" 0x0f627265616b77617465722d64656d6f0365746800 breakwater.hook 0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880 --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia
# check: expect the hook address
cast call 0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe "resolve(bytes,bytes)(bytes,address)" 0x0f627265616b77617465722d64656d6f0365746800 $(cast calldata "text(bytes32,string)" $(cast namehash breakwater-demo.eth) breakwater.hook) --rpc-url "$SEPOLIA_RPC_URL"
```

`0x0f627265616b77617465722d64656d6f0365746800` is the DNS encoding of `breakwater-demo.eth`.

## Plan B: the transactions

Signer for **all six**: the deployer `0x575A92875ebf31A89674dD6788577572A42252c4` (keystore `breakwater-sepolia`). Agents named: keeper `0xc5b4a606c8cfdd10b2eb90374dbc8cb10f52fc10` (sender of tx A1-6, `docs/evidence/m7-live-demo/README.md`) and LP exit agent `0x593d3132cCC89E8b91B03bdd155c08186455Ca64` (sender of tx A2-3, read from chain). **Owner: confirm these two are the addresses the agents will keep using.**

Set up the shell (the RPC comes from your environment; never paste a keyed URL into a file):

```sh
D=0x575A92875ebf31A89674dD6788577572A42252c4
F=0xDa70306C98E97eCe36F997a21368e53298572991        # VerifiableFactory
PRI=0x115eb53f0c60696633855f90b138178fb40b2b2c      # PermissionedResolverImpl
URI=0x9bd8a88719068d09ecee662f36c0e3856708366a      # UserRegistryImpl
REG=0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4      # ETHRegistry
UR=0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe       # Universal Resolver (reads only)
KEEPER=0xc5b4a606c8cfdd10b2eb90374dbc8cb10f52fc10
LPA=0x593d3132cCC89E8b91B03bdd155c08186455Ca64
HOOK=0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880
REPO=https://github.com/Janshafin/BREAKWATER
enc(){ python3 -c "import sys;n=sys.argv[1];print('0x'+''.join('%02x'%len(l)+l.encode().hex() for l in n.split('.'))+'00')" $1; }
KN=$(enc keeper.breakwater-demo.eth); LN=$(enc lp-exit.breakwater-demo.eth)
RROLES=$(python3 -c "r=1|1<<4; print(r|(r<<128))")    # SET_ADDRESS|SET_TEXT + admins
GROLES=$(python3 -c "r=1|1<<24; print(r|(r<<128))")   # REGISTRAR|SET_RESOLVER + admins
S1=$(cast keccak "breakwater-demo.eth/agents-resolver"); S2=$(cast keccak "breakwater-demo.eth/agents-registry")
PR=$(cast call $F "predictProxyAddress(address,uint256)(address)" $D $S1 --rpc-url "$SEPOLIA_RPC_URL")   # fork: 0x3800154Ea10D1fC6737208Ceb98b4fa8E93cb5D0
PG=$(cast call $F "predictProxyAddress(address,uint256)(address)" $D $S2 --rpc-url "$SEPOLIA_RPC_URL")   # fork: 0x5Ce7535388Ca967E276e0415f82920641BB1c125
cast code $PR --rpc-url "$SEPOLIA_RPC_URL"; cast code $PG --rpc-url "$SEPOLIA_RPC_URL"   # both must print 0x before TX1/TX3
```

| # | Contract | Function | Arguments | Effect |
|---|---|---|---|---|
| 1 | VerifiableFactory `$F` | `deployProxy(address,uint256,bytes)` | `PRI`, `S1`, `initialize([(D, RROLES)], [])` | new PermissionedResolver at `$PR`, deployer may set addr + text |
| 2 | agents resolver `$PR` | `multicall(bytes[])` | 8 calls: for each agent `setAddress(name, 60, addr)`, `setText(name, "breakwater.role", role)`, `setText(name, "breakwater.hook", HOOK)`, `setText(name, "url", REPO)` | the records |
| 3 | VerifiableFactory `$F` | `deployProxy(address,uint256,bytes)` | `URI`, `S2`, `initialize([(D, GROLES)])` | new UserRegistry at `$PG` (the subregistry) |
| 4 | ETHRegistry `$REG` | `setSubregistry(uint256,address)` | `labelhash("breakwater-demo")`, `PG` | `*.breakwater-demo.eth` now looks in `$PG` first |
| 5 | subregistry `$PG` | `register(string,address,address,address,uint256,uint64)` | `"keeper"`, `D`, `0x0`, `PR`, `0`, parent expiry | `keeper.breakwater-demo.eth` → resolver `$PR` |
| 6 | subregistry `$PG` | `register(...)` | `"lp-exit"`, same | `lp-exit.breakwater-demo.eth` → resolver `$PR` |

```sh
# TX1
cast send $F "deployProxy(address,uint256,bytes)" $PRI $S1 $(cast calldata "initialize((address,uint256)[],bytes[])" "[($D,$RROLES)]" "[]") --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia
# TX2
C=()
for pair in "$KN $KEEPER keeper" "$LN $LPA lp-exit-agent"; do set -- ${=pair}   # run in zsh
  C+=("$(cast calldata "setAddress(bytes,uint256,bytes)" $1 60 $2)")
  C+=("$(cast calldata "setText(bytes,string,string)" $1 breakwater.role $3)")
  C+=("$(cast calldata "setText(bytes,string,string)" $1 breakwater.hook $HOOK)")
  C+=("$(cast calldata "setText(bytes,string,string)" $1 url $REPO)")
done
cast send $PR "multicall(bytes[])" "[$(IFS=,; echo "${C[*]}")]" --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia
# TX3
cast send $F "deployProxy(address,uint256,bytes)" $URI $S2 $(cast calldata "initialize((address,uint256)[])" "[($D,$GROLES)]") --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia
# TX4
TID=$(cast keccak breakwater-demo)
cast send $REG "setSubregistry(uint256,address)" $TID $PG --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia
# TX5, TX6
EXP=$(cast call $REG "getExpiry(uint256)(uint64)" $TID --rpc-url "$SEPOLIA_RPC_URL" | awk '{print $1}')   # fork: 1828030608
for l in keeper lp-exit; do
  cast send $PG "register(string,address,address,address,uint256,uint64)" $l $D 0x0000000000000000000000000000000000000000 $PR 0 $EXP --rpc-url "$SEPOLIA_RPC_URL" --account breakwater-sepolia
done
```

Check afterwards (read-only):

```sh
for n in keeper lp-exit; do N=$(enc $n.breakwater-demo.eth); NH=$(cast namehash $n.breakwater-demo.eth)
  cast call $UR "findResolver(bytes)(address,bytes32,uint256)" $N --rpc-url "$SEPOLIA_RPC_URL" | head -1      # expect $PR
  cast call $UR "resolve(bytes,bytes)(bytes,address)" $N $(cast calldata "addr(bytes32)" $NH) --rpc-url "$SEPOLIA_RPC_URL" | head -1
done
cast call $UR "findResolver(bytes)(address,bytes32,uint256)" $(enc breakwater-demo.eth) --rpc-url "$SEPOLIA_RPC_URL" | head -1   # expect 0xC8Cc…309F, unchanged
```

Order: TX1 before TX2; TX3 before TX4-TX6. Between TX4 and TX5/TX6 the two subnames resolve to nothing (today they resolve only to empty records), which is harmless.

## Fork rehearsal (2026-12-06, local anvil fork of Sepolia, `--auto-impersonate`)

All six transactions: status 1. Reads afterwards: `findResolver(keeper…)` and `findResolver(lp-exit…)` = `0x3800154Ea10D1fC6737208Ceb98b4fa8E93cb5D0`; `addr` = `0xc5b4…fc10` and `0x593d…Ca64`; `breakwater.role` = `keeper` and `lp-exit-agent`; `findResolver(breakwater-demo.eth)` still `0xC8Cc…309F`. The UI built against the fork showed both agents with address, role, "✓ this hook" and the repo URL, and the ENS manifest unchanged. Not checked: the ENS app's display of the subnames; the subregistry has no `setParent` call (not needed for resolution on the fork; the ENS app may want it for reverse display); gas on the real chain.

## Risks

- `setSubregistry` changes how every `*.breakwater-demo.eth` subname is looked up; there are no other subnames today. The hook and the keeper find the manifest's resolver with `root.getSubregistry("eth")` then `ETHRegistry.getResolver("breakwater-demo")` (`contracts/src/lib/ManifestReader.sol` L89-L103, mirrored in `packages/keeper/src/ens.ts`); neither reads `getSubregistry("breakwater-demo")`, so TX4 does not change what they read. The resolver of `breakwater-demo.eth` is unchanged (checked on the fork).
- Role bitmaps were chosen from the upstream constants above; `register` was called with `roleBitmap = 0` (the deployer controls the subregistry root, not the tokens).
