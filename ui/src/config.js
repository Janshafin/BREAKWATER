// Public addresses only (contracts/deployments/11155111-managed.json, contracts/config/gala-managed-sepolia.json).
export const CHAIN_ID = 11155111;
export const HOOK = "0x43651Dd473bA23F77581CfD7B8164a1cFBAe2880";
export const TOKEN = "0x74831703B39D60d45cB3eB4b24132D4ACBB91448";
export const RESOLVER = "0xC8Cc69230608844166767da2eF2a1525351f309F";
export const ENS_NAME = "breakwater-demo.eth";
export const ENS_LABELS = ["breakwater-demo", "eth"];
export const ENS_NODE = "0x550c25c3f0d00a60a93416391f389189489874f5f42481685a39a1354c02ce67";
export const MANIFEST_KEY = "breakwater.manifest";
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
