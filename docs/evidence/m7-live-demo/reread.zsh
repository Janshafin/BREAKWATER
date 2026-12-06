# reread.zsh: read-only re-read of every M7 demo tx (receipt, tx, block timestamp), events decoded by topic0.
# Read-only re-read of every demo tx: block, timestamp, status, from, to, nonce, and decoded events.
typeset -A EVN
for sig in "ManifestPending(address,bytes32,bytes32,uint64)" "ManifestCancelled(address,bytes32,uint8)" "ManifestActivated(address,bytes32,bytes32)" "Quarantined(address,uint8,bytes32,bytes32)" "ExitOnly(address)" "Reopened(address,bytes32,uint64,uint256,uint256)" "TextChanged(bytes32,string,string,string)" "RoleGranted(bytes32,address,address)" "RoleRevoked(bytes32,address,address)" "Transfer(address,address,uint256)"; do EVN[$(cast keccak "$sig")]=${sig%%\(*}; done
EVN[0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f]=Swap
EVN[0xf208f4912782fd25c7f114ca3723a2d5dd6f3bcc3ac8db5af63baa85f711d5ec]=ModifyLiquidity
EVN[0x14cf4389d9a790cb32a054e033d7e3d3b78119dee4fea3c0983aac1db3f54015]=TextChanged
PAIRS=(); for k in ${(k)EVN}; do PAIRS+=("$k=${EVN[$k]}"); done
TXS=(
"A1-1 setText(M2) #1|0x9defe6164d6a7f3ba35efa5ede85ecaff593f31bd3042f179add79f698560c19"
"A1-2 keeper D7 PENDING|0xf4e245192687acfe9e2bd63585b71254c8101e5e2804952491a0bb4e7404b02a"
"A1-3 keeper heartbeat|0xcee71ec4a261671a6ea999aab27cd9c87bb0f70fa7166bc88aabb9491708f150"
"A1-4 keeper grace-expiry cancel|0x03c0affbbbdf00cc8cfff01267ae70afd5506aee084d9f4b3371b94e615926b1"
"A1-5 keeper re-records M2|0xafc3cf210c32c2f815ef4797d4a91429a25dc56a877a410142e3dd46b6698a37"
"A1-6 keeper poke (no effect)|0xfde7ed49836f1bdd16e46956b511204737f7ab54554371334663160ea927ce4c"
"A1-7 setText(M1) withdraw|0xff4951e8f5036645093bfff90c0c978107c0e320d895b00efa5254c48d9ffbe1"
"A1-8 keeper cancel (ENS back to active)|0x9e9a186e5f0dd8e67cc48d1e407fb7f1003fc2b31fe9c13fd069ea438ef2a041"
"A2-1 grantRole(X) while ENS = M1 (operator error)|0x67910b4d792842b0dbeb78f432e7873c4d56a8b9eb2265238a996d99df933b50"
"A2-2 keeper quarantine field 2|0x11d6520f63844060e2c670343f521cd6a16f506d1f5525e3465caf92d8151fed"
"A2-3 LP agent exit position 42992|0x85c4e7b2be6c3ea62e6575ac923563fadeb448c426f5863ec433b11c64884996"
"A2-4 setText(M2) after the fact|0x3a840aee6ef12a511ae30729d63b1c3e7b5a77770b8cb1392e87a6b2f7fea623"
"A2-5 keeper records M2 for reopen|0x856b57d8ce76c79b983d3be6c8aa39205fc0bad388f0a0f11d7bc8c23b8f3d06"
"A2-6 keeper reopen|0x124c01d8b73b32b3b9c347b345d0e025f7812026e2e5d7e6b30e6e943ae9797b"
"HR-1 setText(M3)|0xa956dee0abc169e58791e9b7d6d9e33df07cb939f59e6009bc82433799bd93d1"
"HR-2 keeper D7 PENDING|0x42ff35a7d7dc5555ec418db89e7bfb1d82a43b9d7faba5e2daf65d5b2cab77df"
"HR-3 grantRole(Y) at F+84 (gated)|0x74eea868f247799c2a185c4296eac33f3c76801e6c3b7edf8de7f0225c91741f"
"HR-4 keeper promote|0xf45f7f7a06c5aed9d481733a9dbc05ec3dafeac22f9e81f1b1cd8406347d6144"
"I0 protected swap after promotion|0xe65c7df0421f150dd50c18e1d80a73c2bebea46ca7f3af13c5b394f3afb536cb"
"I2 grantRole(Z) unannounced|0x6ad4285d64b058a7e419d7f6d39d35f3c08f564f282c8c579d61debe154d304e"
"I3b protected swap mined (ControlDrift)|0xd1e7d2698a9579d26eaf92cd5adf06fecbb220cf4c1f8348cb7f90fed0f91d28"
"I4 keeper quarantine field 2|0xac7b9449b9736c4101c2b33dcb6eeb590a4106ea15f44b7d3243ae9840ce7a56"
"I6a protected swap mined (PoolQuarantined)|0x99431144848df2b8151f2d1db91ca706179c2c8ab299235b6d633eb425241b85"
"I6b hookless twin swap|0xfd2d9b47f71d433aa313bfbe7227cf455bf206280f45bd688866fd8d2200af3b"
)
for e in $TXS; do
  name=${e%%|*}; h=${e##*|}
  rc=$(cast receipt $h --json --rpc-url "$SEPOLIA_RPC_URL") || { print -r -- "$name | $h | RECEIPT READ FAILED"; continue; }
  tx=$(cast tx $h --json --rpc-url "$SEPOLIA_RPC_URL")
  bn=$(print -r -- "$rc" | python3 -I -c 'import json,sys;d=json.load(sys.stdin);d=d.get("data",d) if "schema_version" in d else d;print(int(d["blockNumber"],16))')
  ts=$(cast block $bn --field timestamp --rpc-url "$SEPOLIA_RPC_URL")
  print -r -- "$rc" | python3 -I -c '
import json,sys
r=json.loads(sys.argv[1]); t=json.loads(sys.argv[2]); r=r.get("data",r) if "schema_version" in r else r; t=t.get("data",t) if "schema_version" in t else t; ev=dict(x.split("=",1) for x in sys.argv[6:])
names=[]
for l in r["logs"]:
  n=ev.get(l["topics"][0],l["topics"][0][:10]); extra=""
  if n=="Quarantined": extra="(field %d)"%int(l["data"][2:66],16)
  if n=="ManifestCancelled": extra="(reason %d)"%int(l["data"][66:130],16)
  if n in("ManifestPending","ManifestActivated","Reopened"): extra="(%s…)"%l["data"][2:10]
  names.append(n+extra)
print("%s | %s | block %s | ts %s | status %d | from %s | to %s | nonce %d | events: %s"%(sys.argv[3],r["transactionHash"],sys.argv[4],sys.argv[5],int(r["status"],16),r["from"],r["to"],int(t["nonce"],16) if isinstance(t["nonce"],str) else t["nonce"],", ".join(names) or "none"))
' "$rc" "$tx" "$name" "$bn" "$ts" ${PAIRS[@]} 2>&1 | head -3
done
