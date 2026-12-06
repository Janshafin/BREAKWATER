# redo-env.zsh: values for the H redo (announced grant of Y via manifest M3) and step I (unannounced grant of Z).
# Computed with @breakwater/fingerprint from the token's live fields at Sepolia block 12281537 (minters {D, X}):
# the same code reproduced the hook's liveSwapHash (S2), activeTripHash and specHash exactly. Public values only.
# Source after demo-env.zsh:
#   source "/Users/janshafin/Desktop/untitled folder/bw-agents/docs/evidence/m7-live-demo/redo-env.zsh"
[ -n "$HOOK" ] && [ -n "$S3" ] || { echo "redo-env: source demo-env.zsh first; nothing loaded"; return 1; }
M3='bw1:0x2f6cb212a4331d7a8fa5055b55cd57bd42cede69d78ed4c08bf42e58b4e1bcf9:0x64aa30b1977c7fc3b2ccf5704b5ad880197cc8941ec647e8799522c8745c4dbf:0xc3874b6833f901695f40643505decde23eaec86ce98d6887a12e21057cb573c4'   # swap S3 {D,X,Y}, trip and spec as M2
S4=0xb318e085649b8627e4d792faec922837fcbc0ba33c9e41fcf7ad7d3eff4109c7   # swap hash, minters = {D, X, Y, Z} (live after the step-I grant of Z)
Z=0x0000000000000000000000000000000000c0ffee        # unannounced minter for step I (no key exists: it can never mint)
echo "redo-env: M3 (swap ${M3:4:10}…), S4 ${S4:0:10}…, Z $Z loaded"
