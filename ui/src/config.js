// Public addresses only (contracts/deployments/11155111-managed.json, contracts/config/gala-managed-sepolia.json).
export const CHAIN_ID = 11155111;
// Fallback only: used (and labelled "configured") until breakwater-demo.eth has a breakwater.hook record.
export const HOOK = "0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880";
export const TOKEN = "0x74831703B39D60d45cB3eB4b24132D4ACBB91448";
export const ENS_NAME = "breakwater-demo.eth";
// ENSv2 Universal Resolver on Sepolia (UpgradableUniversalResolverProxy, docs/evidence/g1/upstream/addresses.md).
// The resolver of every name below, and every agent address, is found through it at read time.
export const ENS_UNIVERSAL_RESOLVER = "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe";
// Agent names are `<label>.breakwater-demo.eth`; their records are set by docs/evidence/m8-agent-names/PLAN.md.
export const AGENT_LABELS = ["keeper", "lp-exit"];
export const AGENT_TEXT_KEYS = ["breakwater.role", "breakwater.hook", "url"];
export const MANIFEST_KEY = "breakwater.manifest";
// Text record on ENS_NAME that names the hook; when set, the UI reads that hook and HOOK above is unused.
export const HOOK_KEY = "breakwater.hook";
export const POOL_PROTECTED = "0x631c8808905389d0cf93b4facd90234a450fff5ce497090156fd324ff03d8e8d";
export const POOL_HOOKLESS = "0xc8bf4140ecf1bd52126041db8c72ea3d9962add432be3ac8580712e9927daeb8";
export const ETHERSCAN = "https://sepolia.etherscan.io";
// From the repo spec file, not read from chain: shown with that label.
export const SPEC = { T: 60, Q: 900, P: 300, G: 300, velocityWindow: 3600, baseFeePips: 3000, fieldMask: 4 };
export const STATES = ["ACTIVE", "PENDING", "QUARANTINED", "EXIT_ONLY"];
export const DEPLOY_BLOCK = 12278181n; // hook deploy tx, deployments/11155111-managed.json
export const FIELDS = [
  ["F0","CONTROL_EPOCH","self-reported","swap"],["F1","ADMIN_SET","self-reported","swap"],["F2","MINTER_SET","self-reported","swap"],
  ["F3","SAFE_CONFIG","authoritative if the singleton is pinned","swap"],["F4","UPGRADE_PATH","authoritative","swap"],["F5","LZ_DELEGATE","authoritative","swap"],
  ["F6","LZ_RECEIVE_LIB(eid)","authoritative","swap"],["F7","SUPPLY_VELOCITY","rule","swap"],["F8","PRICE_BAND","rule","swap"],["F9","CUSTODY_OUTFLOW","rule","swap"],
  ["T1","LZ_ULN_CONFIG(eid)","authoritative","trip"],["T2","LZ_EXECUTOR_CONFIG(eid)","authoritative","trip"],["T3","LZ_PEER(eid)","self-reported","trip"],
];
export const HOOK_DEPLOY_TX = "0xce55ccb150784cfe6fee9b37ce7edb0169ed4cebd1268dc6e2586ea97446f7cb"; // deployments/11155111-managed.json
