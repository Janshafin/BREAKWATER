#!/usr/bin/env python3
"""Read-only check of the Sepolia claims in the Breakwater docs against Sepolia itself.

Run from the repo root:  python3 -I docs/evidence/m5-verify/verify_sepolia.py > docs/evidence/m5-verify/verify-output.txt

* Sends ONLY read calls (eth_getTransactionReceipt, eth_getTransactionByHash, eth_getBlockByNumber, eth_getCode,
  eth_getBalance, eth_getTransactionCount, eth_getStorageAt, eth_call). No signing, no keystore, no transaction.
* The RPC URL is read from the environment variable SEPOLIA_RPC_URL. It is never printed: every line of output goes
  through scrub(), and network errors are reported without their text.
* `cast` is used only for local, offline helpers (keccak, abi-encode, abi-decode, sig).
* Every doc claim is compared with the chain. Result per check: PASS or FAIL (a FAIL is a doc/chain mismatch, reported, not hidden).
"""
import json, os, re, subprocess, sys, urllib.request, glob

URL = os.environ.get("SEPOLIA_RPC_URL")
if not URL:
    print("SEPOLIA_RPC_URL is not set: stop.")
    sys.exit(2)
ROOT = os.getcwd()


def scrub(s):
    return str(s).replace(URL, "<rpc>")


def out(*a):
    print(scrub(" ".join(str(x) for x in a)))


_id = 0
_cache = {}


def rpc(method, params):
    global _id
    key = json.dumps([method, params])
    if key in _cache:
        return _cache[key]
    _id += 1
    body = json.dumps({"jsonrpc": "2.0", "id": _id, "method": method, "params": params}).encode()
    req = urllib.request.Request(URL, data=body, headers={"Content-Type": "application/json", "User-Agent": "breakwater-verify/1"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            res = json.loads(r.read())
    except Exception as e:  # never print the exception text: it may contain the URL
        raise RuntimeError("network error (%s)" % type(e).__name__)
    _cache[key] = res
    return res


def ok(method, params):
    res = rpc(method, params)
    if "error" in res:
        raise RuntimeError("rpc error " + str(res["error"].get("code")))
    return res["result"]


def cast(*args):
    p = subprocess.run(["cast", *args], capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError("cast failed: " + " ".join(args[:2]))
    return p.stdout.strip()


PASS = FAIL = 0
FAILS = []


def check(name, expected, actual, src=""):
    global PASS, FAIL
    good = expected == actual
    if good:
        PASS += 1
        out("PASS  %s: %s%s" % (name, actual, ("   [doc: %s]" % src) if src else ""))
    else:
        FAIL += 1
        FAILS.append(name)
        out("FAIL  %s: doc says %s, chain says %s   [doc: %s]" % (name, expected, actual, src))


def info(name, value):
    out("INFO  %s: %s" % (name, value))


def hx(n):
    return n if isinstance(n, str) else hex(n)


def toint(h):
    return int(h, 16)


def receipt(h):
    return ok("eth_getTransactionReceipt", [h])


def tx(h):
    return ok("eth_getTransactionByHash", [h])


# ---------------------------------------------------------------- docs
DOCS_LINE_CHECK = [
    "README.md", "docs/replays.md", "docs/gas-report.md",
    "docs/evidence/m4-sepolia/phase2-summary.md", "docs/evidence/m4-sepolia/phase4-summary.md",
    "docs/evidence/m4-sepolia/2.1-orphaned-first-set.md",
]
DOCS_ALL = sorted(set(DOCS_LINE_CHECK + glob.glob("docs/*.md") + glob.glob("docs/evidence/m4-sepolia/*.md")))
HASH = re.compile(r"0x[0-9a-fA-F]{64}")

out("# Breakwater: Sepolia claims checked against Sepolia (read-only)")
out("chain id (chain says):", toint(ok("eth_chainId", [])), " head block now:", toint(ok("eth_blockNumber", [])))
check("chain id", 11155111, toint(ok("eth_chainId", [])), "all docs: Sepolia 11155111")

# ---- 1. every 66-char hash in the docs: is it a transaction?
out("\n## 1. Every 0x+64-hex value in the docs: transaction or not")
all_hashes = {}
for d in DOCS_ALL:
    for ln, line in enumerate(open(d, encoding="utf-8").read().split("\n"), 1):
        for h in HASH.findall(line):
            all_hashes.setdefault(h.lower(), []).append((d, ln))
txs, nontx = {}, []
for h in sorted(all_hashes):
    r = receipt(h)
    if r:
        txs[h] = r
    else:
        nontx.append(h)
info("distinct 64-hex values found in %d doc files" % len(DOCS_ALL), len(all_hashes))
info("of which mined transactions on Sepolia", len(txs))
for h in nontx:
    info("non-tx value %s" % h, "; ".join(sorted({d for d, _ in all_hashes[h]})))
info("not transactions (pool ids, field hashes, salts, state hashes: checked in sections 5 and 6 where a claim exists)", len(nontx))

# ---- 2. line-by-line: block, gasUsed, status on every doc line carrying a tx hash
out("\n## 2. Doc lines that carry a transaction hash: block, gasUsed, status vs the receipt")
num = re.compile(r"(?<![0-9A-Za-z_.])\d[\d,]*(?![0-9A-Za-z_])")
checked_lines = 0
for d in DOCS_LINE_CHECK:
    for ln, line in enumerate(open(d, encoding="utf-8").read().split("\n"), 1):
        hs = [h.lower() for h in HASH.findall(line) if h.lower() in txs]
        if len(hs) != 1:
            continue
        r = txs[hs[0]]
        blk, gas, st = toint(r["blockNumber"]), toint(r["gasUsed"]), toint(r["status"])
        stripped = re.sub(r"https?://\S+", " ", HASH.sub(" ", line))
        stripped = re.sub(r"0x[0-9a-fA-F]+", " ", stripped)
        ints = {int(x.replace(",", "")) for x in num.findall(stripped) if x.replace(",", "").isdigit()}
        in_range = [i for i in ints if 12_200_000 <= i <= 12_300_000]
        if not in_range:
            continue  # a prose or claims-table line that gives no block: nothing to compare
        checked_lines += 1
        tag = "%s:%d %s..." % (d, ln, hs[0][:10])
        check(tag + " block", True, blk in ints, "block on chain %d" % blk)
        check(tag + " gasUsed", True, gas in ints, "gasUsed on chain %d" % gas)
        low = line.lower()
        if "reverted" in low or "(failed" in low:
            check(tag + " status reverted", 0, st)
        elif "| success" in low or "1 (success)" in low or " success |" in low:
            check(tag + " status success", 1, st)
info("doc lines compared", checked_lines)

# ---- 3. specific numbers
DEPLOYER = "0x575A92875ebf31A89674dD6788577572A42252c4".lower()
dep = json.load(open("contracts/deployments/11155111.json"))
out("\n## 3. Transactions: sender, target, nonce, gas limit sent")
P4 = {
    "DOT protected": ("0x2df1edb094d5d3bf5ff52c8beb0e44aba001bd676b2508b91724575be80217c8", 36, 2102014, 12275839, 264203, 0, 264361667111650),
    "GALA protected": ("0xdecd028b3c931b181544996697c28fa629f3b25f1cdf8bd7cc7716f3f6e17976", 37, 832402, 12275909, 133407, 0, 133468341205635),
    "DOT hookless": ("0xfacebdf8cfa50ced3975dafbf96f80b6d3ebc12d49d7cff280718001916410c7", 38, None, 12275930, 1221477, 1, 662777084631),
    "GALA hookless": ("0xa93742bf655b9ed9c03178b1559d3166cf1f8e2045d066690acae84fbd75c5b2", 39, None, 12275950, 483194, 1, 257110426564),
}
fee_sum = 0
for name, (h, nonce, glimit, blk, gas, st, fee) in P4.items():
    t, r = tx(h), receipt(h)
    check(name + ": from deployer", DEPLOYER, t["from"].lower(), "phase4-summary section 1")
    check(name + ": nonce", nonce, toint(t["nonce"]), "phase4-summary section 1")
    if glimit:
        check(name + ": gas limit sent", glimit, toint(t["gas"]), "phase4-summary section 1")
    check(name + ": block", blk, toint(r["blockNumber"]))
    check(name + ": gasUsed", gas, toint(r["gasUsed"]))
    check(name + ": status", st, toint(r["status"]))
    f = toint(r["gasUsed"]) * toint(r["effectiveGasPrice"])
    check(name + ": fee paid (gasUsed x effectiveGasPrice)", fee, f, "phase4-summary section 4")
    fee_sum += f
check("sum of the four fees", 398749895828480, fee_sum, "phase4-summary section 4")
HOOK_TX = {
    "DOT hook deploy": ("0x8b44b71434bae9707fcd9ad09b6895ff3928771202e6d13085d74e359d2f994e", 44482224, 12275554, 32204326),
    "GALA hook deploy": ("0x1e502d52a2c4012da3d6578c500150891449dceba96ace2074abcde265718403", 44469350, 12275608, 32195006),
}
for name, (h, glimit, blk, gas) in HOOK_TX.items():
    t, r = tx(h), receipt(h)
    check(name + ": gas limit sent", glimit, toint(t["gas"]), "replays.md / gas-report (e)")
    check(name + ": block", blk, toint(r["blockNumber"]))
    check(name + ": gasUsed", gas, toint(r["gasUsed"]))
    check(name + ": status success", 1, toint(r["status"]))
    check(name + ": gas limit sent is above 16,777,216 (EIP-7825 cap not enforced here)", True, toint(t["gas"]) > 16_777_216, "gas-report (e) point 2")

out("\n## 4. Deployer balance, nonce and the cost claims")
bal = lambda b: toint(ok("eth_getBalance", [dep["deployer"], hx(b)]))
nonce_at = lambda b: toint(ok("eth_getTransactionCount", [dep["deployer"], hx(b)]))
check("deployer nonce at block 12275766", 36, nonce_at(12275766), "4.0-pre-attack-state / phase4 section 4")
check("deployer nonce at block 12275955", 40, nonce_at(12275955), "phase4-summary section 4")
check("deployer balance at block 12275766 (wei)", 99922937669069573, bal(12275766), "phase4-summary section 4")
check("deployer balance at block 12275955 (wei)", 99524187773241093, bal(12275955), "phase4-summary section 4")
check("balance decrease equals the four fees", 398749895828480, bal(12275766) - bal(12275955), "phase4-summary section 4")
info("deployer nonce now / balance now (wei)", "%d / %d" % (nonce_at("latest"), toint(ok("eth_getBalance", [dep["deployer"], "latest"]))))
# Phase 2: 0.1 ETH funding minus the fees of the 36 transactions sent by the fresh account (current + orphaned sets, hooks, pools)
p2 = open("docs/evidence/m4-sepolia/phase2-summary.md").read()
p2 += open("docs/evidence/m4-sepolia/2.1-orphaned-first-set.md").read()
sec_a = p2.split("## 5. ORPHANED sets")[0]
sec_b = open("docs/evidence/m4-sepolia/2.1-orphaned-first-set.md").read()
phase2_hashes = []
for blob in (sec_a, sec_b):
    for h in HASH.findall(blob):
        h = h.lower()
        if h in txs and h not in phase2_hashes:
            r = txs[h]
            if r["from"].lower() == DEPLOYER:
                phase2_hashes.append(h)
fees36 = sum(toint(txs[h]["gasUsed"]) * toint(txs[h]["effectiveGasPrice"]) for h in phase2_hashes)
check("number of Phase 2 transactions sent by the fresh account", 36, len(phase2_hashes), "phase2-summary section 8")
check("0.1 ETH minus the 36 Phase 2 fees equals the balance after 2.7", 99922937669069573, 10**17 - fees36,
      "phase2-summary section 8 (this assumes the account was funded with exactly 0.1 ETH and received nothing else)")
info("sum of the 36 Phase 2 fees (wei)", fees36)

# ---- 5. contracts: code, sizes, hook address bits, pools, state
out("\n## 5. Contracts, hook address bits, pools and token state")
for k, a in dep.items():
    code = ok("eth_getCode", [a, "latest"])
    if k in ("deployer", "dotAttacker", "galaMinter") and False:
        pass
    if k == "deployer":
        check("deployer has no code (S12)", "0x", code, "phase2-summary: cast code printed 0x")
    else:
        check("%s has code at %s" % (k, a), True, code != "0x", "deployments/11155111.json")
sizes = {k: (len(ok("eth_getCode", [dep[k], "latest"])) - 2) // 2 for k in dep if k != "deployer"}
info("runtime sizes on chain (bytes)", json.dumps(sizes))
check("hookDOT runtime size", 19909, sizes["hookDOT"], "phase2-summary section 2; gas-report (e)")
check("hookGALA runtime size", 19909, sizes["hookGALA"], "phase2-summary section 2; gas-report (e)")
check("hookDOT low 14 address bits", 10368, int(dep["hookDOT"], 16) & 0x3FFF, "phase2-summary section 2")
check("hookGALA low 14 address bits", 10368, int(dep["hookGALA"], 16) & 0x3FFF, "phase2-summary section 2")
for nm, (sz_doc, tx_h, gasu) in {
    "replayGALA": (5033, "0x6", 9045017), "mockUSD": (2451, "", 4160145), "replayDOT": (5164, "", 9359478)}.items():
    info("gas-report (e) table: %s on-chain runtime bytes now" % nm, "%d (doc table used %d from the default-profile size table; doc says approximate)" % (sizes[nm], sz_doc))
# gas-per-byte arithmetic (floor), as in gas-report (e)
for nm, gas, sz, doc in [("hook DOT", 32204326, 19909, 1617), ("hook GALA", 32195006, 19909, 1617),
                          ("ReplayGALA", 9045017, 5033, 1797), ("MockUSD", 4160145, 2451, 1697), ("ReplayDOT", 9359478, 5164, 1812)]:
    check("gas per byte (floor) %s" % nm, doc, gas // sz, "gas-report (e) table")
blk = ok("eth_getBlockByNumber", [hx(12275650), False])
check("block gas limit at block 12275650", 200000000, toint(blk["gasLimit"]), "gas-report (e) point 2")

PM = "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543"
info("PoolManager code size now (bytes); preflight evidence says 24009", (len(ok("eth_getCode", [PM, "latest"])) - 2) // 2)
check("PoolManager code size", 24009, (len(ok("eth_getCode", [PM, "latest"])) - 2) // 2, "docs/evidence/m3/sepolia-preflight-2026-12-05-new-deployer.txt")

POOLS = {
    "DOT hookless": ("0x5b2407d53b9c7e03adeff42a1cbb0214bf45cfc05f237390e3dc0b41b09acf69", "replayDOT", None),
    "DOT protected": ("0x970eb1c599034b60fe4a0b1c562968bf5357a7949c937428caa829d10932f474", "replayDOT", "hookDOT"),
    "GALA hookless": ("0x3834c0bfff4d7618d4ddfd2e8b6b7d105b9332230e6aca6a54de071d52845336", "replayGALA", None),
    "GALA protected": ("0x4620050e1be64f98d386f87734c8dfe82772109637371834aca9935acba7a78c", "replayGALA", "hookGALA"),
}
ZERO = "0x0000000000000000000000000000000000000000"
for nm, (pid, tok, hk) in POOLS.items():
    a, b = sorted([dep["mockUSD"], dep[tok]], key=lambda s: int(s, 16))
    enc = cast("abi-encode", "f(address,address,uint24,int24,address)", a, b, "3000", "60", dep[hk] if hk else ZERO)
    check("pool id recomputed from (currency0, currency1, 3000, 60, hooks): " + nm, pid, cast("keccak", enc), "phase2-summary section 3")
    check(nm + ": mUSD is currency0", dep["mockUSD"].lower(), a.lower(), "4.0-pre-attack-state: token is currency0: False")

# TickMath / SqrtPriceMath port (Uniswap v4-core), used only to turn pool state into reserves
Q96 = 1 << 96
MAXU256 = (1 << 256) - 1
_TM = [(0x2, 0xfff97272373d413259a46990580e213a), (0x4, 0xfff2e50f5f656932ef12357cf3c7fdcc), (0x8, 0xffe5caca7e10e4e61c3624eaa0941cd0),
       (0x10, 0xffcb9843d60f6159c9db58835c926644), (0x20, 0xff973b41fa98c081472e6896dfb254c0), (0x40, 0xff2ea16466c96a3843ec78b326b52861),
       (0x80, 0xfe5dee046a99a2a811c461f1969c3053), (0x100, 0xfcbe86c7900a88aedcffc83b479aa3a4), (0x200, 0xf987a7253ac413176f2b074cf7815e54),
       (0x400, 0xf3392b0822b70005940c7a398e4b70f3), (0x800, 0xe7159475a2c29b7443b29c7fa6e889d9), (0x1000, 0xd097f3bdfd2022b8845ad8f792aa5825),
       (0x2000, 0xa9f746462d870fdf8a65dc1f90e061e5), (0x4000, 0x70d869a156d2a1b890bb3df62baf32f7), (0x8000, 0x31be135f97d08fd981231505542fcfa6),
       (0x10000, 0x9aa508b5b7a84e1c677de54f3e99bc9), (0x20000, 0x5d6af8dedb81196699c329225ee604), (0x40000, 0x2216e584f5fa1ea926041bedfe98),
       (0x80000, 0x48a170391f7dc42444e8fa2)]


def sqrt_at_tick(tick):
    at = abs(tick)
    price = 0xfffcb933bd6fad37aa2d162d1a594001 if at & 1 else 1 << 128
    for bit, c in _TM:
        if at & bit:
            price = (price * c) >> 128
    if tick > 0:
        price = MAXU256 // price
    return (price >> 32) + (1 if price % (1 << 32) else 0)


assert sqrt_at_tick(0) == Q96 and sqrt_at_tick(-887272) == 4295128739 and sqrt_at_tick(887272) == 1461446703485210103287273052203988822378723970342
mul_div_up = lambda a, b, d: (a * b + d - 1) // d
div_up = lambda a, d: (a + d - 1) // d
TL, TU = -887220, 887220  # TickMath.minUsableTick/maxUsableTick(60), CreateTwinPools.s.sol lines 55-56
SA, SB = sqrt_at_tick(TL), sqrt_at_tick(TU)
LIQ = 440000000000000000


def reserves(sqrtp):
    a0 = div_up(mul_div_up(LIQ << 96, SB - sqrtp, SB), sqrtp)
    a1 = mul_div_up(LIQ, sqrtp - SA, Q96)
    return a0, a1  # amount0 = mUSD (currency0), amount1 = token


def pool_state(pid, block):
    base = toint(cast("index", "bytes32", pid, "6"))
    s0 = ok("eth_getStorageAt", [PM, hx(base), hx(block) if block != "latest" else "latest"])
    li = ok("eth_getStorageAt", [PM, hx(base + 3), hx(block) if block != "latest" else "latest"])
    return toint(s0) & ((1 << 160) - 1), toint(li)


out("\n### pool state before the attacks (block 12275766) and the reserve claims")
before = {}
for nm, (pid, tok, hk) in POOLS.items():
    sp, li = pool_state(pid, 12275766)
    check(nm + ": liquidity at 12275766", LIQ, li, "phase2-summary section 3")
    r0, r1 = reserves(sp)
    before[nm] = (sp, r0, r1)
    check(nm + ": mUSD reserve before (rounded up, recomputed from chain)", 987262184076, r0, "phase4-summary section 3")
    check(nm + ": token reserve before (rounded up)", 196097858423690397085634, r1, "phase4-summary section 3")
AFTER = {"DOT hookless": (12275937, 37366597832, 5181097858423690397085629), "GALA hookless": (12275955, 897755918957, 215648814908532329675066),
         "DOT protected": (12275955, 987262184076, 196097858423690397085634), "GALA protected": (12275955, 987262184076, 196097858423690397085634)}
for nm, (b, m_doc, t_doc) in AFTER.items():
    sp, li = pool_state(POOLS[nm][0], b)
    r0, r1 = reserves(sp)
    check("%s: mUSD reserve at block %d" % (nm, b), m_doc, r0, "phase4-summary section 3")
    check("%s: token reserve at block %d" % (nm, b), t_doc, r1, "phase4-summary section 3")
check("DOT drain bps = floor(drained x 10000 / 987262184075)", 9621, 949895586242 * 10000 // 987262184075, "phase4-summary section 2")
check("GALA drain bps", 906, 89506265119 * 10000 // 987262184075, "phase4-summary section 2")
check("DOT: reserve fall (rounded-up reads) minus the attacker's receipt = 2 raw units of rounding", 2, (987262184076 - 37366597832) - 949895586242, "4.6-hookless-dot.txt line 78 (stated there)")
check("GALA drained = reserve before - reserve after", 89506265119, 987262184076 - 897755918957, "phase4-summary")

out("\n### Transfer logs in the hookless attack transactions (who received what)")
TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
for nm, key, tok_key, amount in [("DOT hookless", "DOT hookless", "replayDOT", 949895586242), ("GALA hookless", "GALA hookless", "replayGALA", 89506265119)]:
    r = receipt(P4[key][0])
    musd = [l for l in r["logs"] if l["address"].lower() == dep["mockUSD"].lower() and l["topics"][0] == TRANSFER]
    recv = [(("0x" + l["topics"][2][-40:]), toint(l["data"])) for l in musd if ("0x" + l["topics"][1][-40:]).lower() == PM.lower()]
    check(nm + ": a mUSD transfer out of the PoolManager of the drained amount", True, any(v == amount for _, v in recv), "phase4-summary section 1")
    for to, v in recv:
        info(nm + ": mUSD from PoolManager to %s" % to, v)
    mint = [toint(l["data"]) for l in r["logs"] if l["address"].lower() == dep[tok_key].lower() and l["topics"][0] == TRANSFER
            and toint(l["topics"][1]) == 0]
    info(nm + ": token mints in the same transaction (raw)", mint)

out("\n### Token supply and balances now")
sel_ts, sel_bo = cast("sig", "totalSupply()"), cast("sig", "balanceOf(address)")
callv = lambda to, data, blk="latest": ok("eth_call", [{"to": to, "data": data}, blk])
ts = lambda t, blk="latest": toint(callv(dep[t], sel_ts, blk))
check("ReplayDOT totalSupply at 12275766", 430000000000000000000000, ts("replayDOT", hx(12275766)), "phase4-summary section 3")
check("ReplayGALA totalSupply at 12275766", 430000000000000000000000, ts("replayGALA", hx(12275766)), "phase4-summary section 3")
check("ReplayDOT totalSupply now", 5430000000000000000000000, ts("replayDOT"), "phase4-summary section 3")
check("ReplayGALA totalSupply now", 449609785842369039708560, ts("replayGALA"), "phase4-summary section 3")
check("GALA minted = 5 x cap", 19609785842369039708560, ts("replayGALA") - 430000000000000000000000, "replays.md ReplayGALA (Sepolia)")
check("GALA cap x 5 equals the moved amount (cap 3921957168473807941712)", 19609785842369039708560, 5 * 3921957168473807941712, "replays.md")
check("cap = 2% of the token reserve before (floor)", 3921957168473807941712, 196097858423690397085634 * 2 // 100, "replays.md: velocity cap = 2% of the token reserve (token reserve rounded up here; compare)")
bo = lambda holder: toint(callv(dep["mockUSD"], sel_bo + holder[2:].lower().rjust(64, "0")))
check("DOT attacker contract mUSD balance now", 949895586242, bo(dep["dotAttacker"]), "phase4-summary section 3 (attacker contracts hold the mUSD)")
check("GALA minter contract mUSD balance now", 89506265119, bo(dep["galaMinter"]), "phase4-summary section 3")
check("MockUSD totalSupply at 12275766", 4600000000000, toint(callv(dep["mockUSD"], sel_ts, hx(12275766))), "4.0-pre-attack-state.txt")

# ---- 6. replay the protected attacks one block earlier and decode the revert
out("\n## 6. Protected attacks: re-run at receipt block - 1 and decode the revert (an eth_call, not a trace of the mined transaction)")
WRAPPED = cast("sig", "WrappedError(address,bytes4,bytes,bytes)")
CD = cast("sig", "ControlDrift(uint8,bytes32,bytes32)")
VE = cast("sig", "VelocityExceeded(uint256,uint256)")
info("selectors computed locally: WrappedError / ControlDrift / VelocityExceeded(uint256,uint256)", "%s / %s / %s" % (WRAPPED, CD, VE))
for nm, hook_k, want in [("DOT protected", "hookDOT", "ControlDrift"), ("GALA protected", "hookGALA", "VelocityExceeded")]:
    h = P4[nm][0]
    t, r = tx(h), receipt(h)
    blk = toint(r["blockNumber"]) - 1
    res = rpc("eth_call", [{"from": t["from"], "to": t["to"], "data": t["input"], "gas": t["gas"]}, hx(blk)])
    err = res.get("error", {})
    data = err.get("data") if isinstance(err.get("data"), str) else None
    check(nm + ": eth_call at block-1 reverts with data", True, bool(data), "4.4-protected-*.txt")
    if not data:
        continue
    check(nm + ": outer error is WrappedError", WRAPPED, data[:10])
    dec = cast("abi-decode", "x()(address,bytes4,bytes,bytes)", "0x" + data[10:]).split("\n")
    target, sel, reason, details = dec[0].strip(), dec[1].strip(), dec[2].strip(), dec[3].strip()
    check(nm + ": wrapped target is the hook", dep[hook_k].lower(), target.lower(), "replays.md decoded revert")
    check(nm + ": wrapped selector is beforeSwap 0x575e24b4", "0x575e24b4", sel, "replays.md decoded revert")
    check(nm + ": details = HookCallFailed 0xa9e35b2f", "0xa9e35b2f", details[:10], "replays.md decoded revert")
    if want == "ControlDrift":
        check(nm + ": inner error is ControlDrift", CD, reason[:10])
        f, exp, live = cast("abi-decode", "x()(uint8,bytes32,bytes32)", "0x" + reason[10:]).split("\n")
        check(nm + ": ControlDrift field id", 1, int(f.strip().split()[0]), "replays.md: field 1 (ADMIN_SET)")
        check(nm + ": expected field hash", "0xce1e63595200d25ae6bfe1937ef8c00ca7aa18474ab290cea31475d44b3d970f", exp.strip(), "replays.md")
        check(nm + ": live field hash", "0xae3a1d379a1a733df209394df18de98bc6ce6edc51404a8212266d478627dfed", live.strip(), "replays.md")
    else:
        check(nm + ": inner error is VelocityExceeded", VE, reason[:10])
        mv, cp = cast("abi-decode", "x()(uint256,uint256)", "0x" + reason[10:]).split("\n")
        check(nm + ": moved", 19609785842369039708560, int(mv.strip().split()[0]), "replays.md / phase4-summary section 1")
        check(nm + ": cap", 3921957168473807941712, int(cp.strip().split()[0]), "replays.md / phase4-summary section 1")

out("\n### N1: G_min is the smallest gas limit at which the expected inner error still appears (eth_call at receipt block - 1)")
for nm, gmin, want_sel in [("DOT protected", 1051007, CD), ("GALA protected", 332402, VE)]:
    h = P4[nm][0]
    t, r = tx(h), receipt(h)
    blk = toint(r["blockNumber"]) - 1

    def inner(gas):
        res = rpc("eth_call", [{"from": t["from"], "to": t["to"], "data": t["input"], "gas": hx(gas)}, hx(blk)])
        d = res.get("error", {}).get("data")
        if not isinstance(d, str) or d[:10] != WRAPPED:
            return "no WrappedError (" + (d[:10] if isinstance(d, str) else str(res.get("error", {}).get("message", "?"))[:40]) + ")"
        dec = cast("abi-decode", "x()(address,bytes4,bytes,bytes)", "0x" + d[10:]).split("\n")
        return dec[2].strip()[:10]
    check(nm + ": at G_min the inner error is the expected one", want_sel, inner(gmin), "gas-report (e) point 3; 3-n1-*.txt")
    below = inner(gmin - 1)
    check(nm + ": one gas below G_min the inner error is NOT the expected one", True, below != want_sel, "gas-report (e) point 3 (got: %s)" % below)

# ---- 7. orphaned set and first attempt
out("\n## 7. Orphaned set and the delegated first account")
orph = open("docs/evidence/m4-sepolia/phase2-summary.md").read()
for k, a in re.findall(r"\| (MockUSD|ReplayDOT|FlawedGateway|ReplayDOTAttacker|ReplayGALA|ReplayGALAMinter) \| `(0x[0-9a-fA-F]{40})` \|", sec_b + orph.split("## 5. ORPHANED")[1].split("### 5.2")[0]):
    check("orphaned %s has code" % k, True, ok("eth_getCode", [a, "latest"]) != "0x", "2.1-orphaned-first-set.md")
old = "0xF181E84FD8273f6fd8bb9C32a67497cfCCdCa039"
code_old = ok("eth_getCode", [old, "latest"])
check("old signer carries the EIP-7702 delegation designator (0xef0100 + 63c0c19a...)", "0xef010063c0c19a282a1b52b07dd5a65b58948a07dae32b", code_old, "phase2-summary section 5.2 (state now, not at the time of the failure)")
for h in ("0x5e5d59757e0b296e9e4c7279800fa8b37d1d8ac06e761d4775ec7c2d8354dfc6", "0xec279d42d5deab54d235b4e8b2b4438643fa295bda93dbc636871cc1482c7bd5"):
    check("first-attempt tx %s... sent by the old signer" % h[:10], old.lower(), txs[h]["from"].lower(), "phase2-summary section 5.2")

# ---- 8. NEW read-only measurement: the two hooks now (the docs say they were not re-read after the attacks)
out("\n## 8. NEW (read-only, today): the two hooks after the attacks. This is a new MEASURED item, not a claim in the docs")
sel_q, sel_live, sel_mode, sel_status = cast("sig", "isQuarantined()"), cast("sig", "liveSwapHash()"), cast("sig", "mode()"), cast("sig", "status()")
for nm, hk in (("DOT", dep["hookDOT"]), ("GALA", dep["hookGALA"])):
    try:
        st = callv(hk, sel_status)
        words = [st[2 + 64 * i: 2 + 64 * (i + 1)] for i in range(len(st[2:]) // 64)]
        quarantined = toint(callv(hk, sel_q))
        live = callv(hk, sel_live)
        mode = toint(callv(hk, sel_mode))
        info("%s hook state word (0 = ACTIVE per 4.0-pre-attack-state.txt)" % nm, toint(words[0]))
        info("%s hook isQuarantined()" % nm, bool(quarantined))
        info("%s hook mode() (1 = SNAPSHOT per 4.0)" % nm, mode)
        info("%s hook activeSwapHash (stored)" % nm, "0x" + words[1])
        info("%s hook liveSwapHash() (computed now from the token)" % nm, live)
        info("%s live == active ?" % nm, live.lower() == "0x" + words[1].lower())
    except Exception as e:
        info("%s hook read" % nm, "failed (%s)" % e)

out("\n## 9. Etherscan links and addresses in the Sepolia docs")
links = bad = 0
for d in DOCS_LINE_CHECK:
    for ln, line in enumerate(open(d, encoding="utf-8").read().split("\n"), 1):
        for u in re.findall(r"https://sepolia\.etherscan\.io/tx/(0x[0-9a-fA-F]{64})", line):
            links += 1
            hs = {h.lower() for h in HASH.findall(re.sub(r"https://\S+", "", line))}
            if hs and u.lower() not in hs:
                bad += 1
                out("FAIL  %s:%d link hash is not the row hash" % (d, ln))
            if u.lower() not in txs:
                bad += 1
                out("FAIL  %s:%d link hash is not a mined transaction" % (d, ln))
check("Etherscan tx links whose hash differs from the row's hash or is not a transaction", 0, bad, "%d links in %d files" % (links, len(DOCS_LINE_CHECK)))
ADDR = re.compile(r"0x[0-9a-fA-F]{40}(?![0-9a-fA-F])")
addrs = {}
for d in DOCS_LINE_CHECK + ["contracts/deployments/11155111.json"]:
    for a in ADDR.findall(open(d, encoding="utf-8").read()):
        addrs.setdefault(a.lower(), set()).add(d)
nocode = [a for a in sorted(addrs) if ok("eth_getCode", [a, "latest"]) == "0x"]
info("distinct addresses in the Sepolia docs", len(addrs))
info("addresses with no code (EOAs or zero address): expected = deployer, old signer, attacker EOA-like entries only", nocode)

out("\n## Summary")
out("PASS: %d   FAIL: %d" % (PASS, FAIL))
for f in FAILS:
    out("  FAILED: " + f)
