# demo-env.zsh: shared variables and helpers for the M7 live demo (RUNBOOK.md rev 2, copied verbatim).
# Source it; do not run it. Public values only: no keys, no RPC URL. SEPOLIA_RPC_URL comes from the environment.
#   source "/Users/janshafin/Desktop/untitled folder/bw-agents/docs/evidence/m7-live-demo/demo-env.zsh"
[ -n "$SEPOLIA_RPC_URL" ] || { echo "demo-env: SEPOLIA_RPC_URL is not set in this window; nothing loaded"; return 1; }
cd "/Users/janshafin/Desktop/untitled folder/bw-agents" || { echo "demo-env: cd failed; nothing loaded"; return 1; }
EV=docs/evidence/m7-live-demo
HOOK=0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880
TOKEN=0x74831703B39D60d45cB3eB4b24132D4ACBB91448   # ReplayGALA (currency1)
MUSD=0x1756ED12a203FF366F86729A4aC9e58b4aF7d3fE    # MockUSD (currency0)
RES=0xC8Cc69230608844166767da2eF2a1525351f309F     # breakwater-demo.eth resolver
PST=0x9b6b46e2c869aa39918db7f52f5557fe577b6eee     # PoolSwapTest (deployer approved it in G3)
PM=0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4      # v4 PositionManager
SV=0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c      # v4 StateView
D=0x575A92875ebf31A89674dD6788577572A42252c4       # deployer = issuer = token admin = ENS owner
K=0xC5B4A606c8cFDd10B2EB90374dbC8cB10f52fc10       # keeper
LP=0x593d3132cCC89E8b91B03bdd155c08186455Ca64      # LP, owns position 42992
NODE=0x550c25c3f0d00a60a93416391f389189489874f5f42481685a39a1354c02ce67
DNS=0x0f627265616b77617465722d64656d6f0365746800    # dnsName("breakwater-demo.eth")
MR=0x9f2df0fed2c77648de5860a4cc508cd0818c85b8b8a1ab4ceeef8d981c8956a6   # keccak256("MINTER_ROLE")
X=0x00000000000000000000000000000000000a11ce       # announced minter (no key exists: it can never mint)
Y=0x0000000000000000000000000000000000000bad       # unannounced minter (no key exists: it can never mint)
POOL_P=0x631c8808905389d0cf93b4facd90234a450fff5ce497090156fd324ff03d8e8d   # protected pool (hook)
POOL_0=0xc8bf4140ecf1bd52126041db8c72ea3d9962add432be3ac8580712e9927daeb8   # hookless twin (hooks = 0)
M1='bw1:0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7:0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf:0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4'
M2='bw1:0xd0b1ed84d24660c2bb2352f6d46f323090ca18ebc5318d06b85ea8b19b88b256:0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf:0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4'
S1=0x369f127c304d435a1537f64cf4701ad980b2961a0a6ead0a48b61d6137f498a7   # swap hash, minters = {D}        (active now)
S2=0xd0b1ed84d24660c2bb2352f6d46f323090ca18ebc5318d06b85ea8b19b88b256   # swap hash, minters = {D, X}     (M2)
S3=0x2f6cb212a4331d7a8fa5055b55cd57bd42cede69d78ed4c08bf42e58b4e1bcf9   # swap hash, minters = {D, X, Y}  (live after I2)
SIG='swap((address,address,uint24,int24,address),(bool,int256,uint160),(bool,bool),bytes)'
PARAMS='(false,-1000000000000000000,1461446703485210103287273052203988822378723970341)'   # 1 token in → mUSD out
SWAP=$(cast calldata "$SIG" "($MUSD,$TOKEN,3000,60,$HOOK)" "$PARAMS" "(false,false)" 0x)                                         # protected pool
SWAP0=$(cast calldata "$SIG" "($MUSD,$TOKEN,3000,60,0x0000000000000000000000000000000000000000)" "$PARAMS" "(false,false)" 0x)   # hookless twin: same trade
st()  { cast call $HOOK "status()((uint8,bytes32,bytes32,bytes32,bytes32,uint64,uint64,uint64,uint64))" --rpc-url "$SEPOLIA_RPC_URL"; }
live(){ cast call $HOOK "liveSwapHash()(bytes32)" --rpc-url "$SEPOLIA_RPC_URL"; }
now() { cast block latest --field timestamp --rpc-url "$SEPOLIA_RPC_URL"; }
ens() { cast call $RES "resolve(bytes,bytes)(bytes)" $DNS $(cast calldata "text(bytes32,string)" $NODE breakwater.manifest) --rpc-url "$SEPOLIA_RPC_URL"; }
clock() {
  local r n s P F L Q lv
  r=$(cast call $HOOK "status()" --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null) || { echo "clock: RPC error"; return 1; }
  s=$(cast to-dec 0x${r:2:64}); P=0x${r:194:64}; F=$(cast to-dec 0x${r:322:64}); L=$(cast to-dec 0x${r:386:64}); Q=$(cast to-dec 0x${r:450:64})
  n=$(now)
  echo "now $n   state $s (0 ACTIVE, 1 PENDING, 2 QUARANTINED, 3 EXIT_ONLY)"
  if [ "$F" != 0 ]; then
    echo "F $F   F+60 $((F+60))   F+80 $((F+80))   F+180 $((F+180))   (now - F = $((n-F)) s)"
    echo "promoting poke must be mined by lastSeen+300 = $((L+300))   ($((L+300-n)) s left; L394-396, L267-272)"
    lv=$(cast call $HOOK "liveSwapHash()(bytes32)" --rpc-url "$SEPOLIA_RPC_URL" 2>/dev/null)
    if   [ "$lv" = "$P" ];      then echo "X is granted (live == pending): waiting for the keeper's promoting poke"
    elif [ $n -lt $((F+80)) ];  then echo "grantRole(X): WAIT $((F+80-n)) s"
    elif [ $n -lt $((F+168)) ]; then echo "grantRole(X): SEND NOW ($((F+180-n)) s to the F+180 cutoff)"
    else echo "grantRole(X): DO NOT SEND (cutoff F+180; under one block left or past it). Abort path A1."; fi
  fi
  [ "$Q" != 0 ] && echo "quarantinedAt $Q   EXIT_ONLY deadline $((Q+900))   ($((Q+900-n)) s left)"
  return 0
}
echo "demo-env: loaded in $PWD (HOOK $HOOK)"
