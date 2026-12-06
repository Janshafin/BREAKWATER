/**
 * Public Uniswap v4 addresses on Sepolia (11155111). Copied from the official Uniswap v4 deployments page, never
 * guessed:
 *
 *   https://docs.uniswap.org/contracts/v4/deployments
 *   (on 2026-12-06 it redirects to https://developers.uniswap.org/contracts/v4/deployments, served as
 *   https://developers.uniswap.org/llms.mdx/docs/protocols/v4/deployments; table "Sepolia: 11155111")
 *
 * The fork e2e test checks on chain that each address has code, that `PositionManager.poolManager()` and
 * `PositionManager.permit2()` name the PoolManager and Permit2 below.
 */
export type Address = `0x${string}`;

export const UNISWAP_V4_DEPLOYMENTS_URL = "https://docs.uniswap.org/contracts/v4/deployments";
export const UNISWAP_V4_DEPLOYMENTS_URL_RESOLVED = "https://developers.uniswap.org/llms.mdx/docs/protocols/v4/deployments";

/** Sepolia rows of the page, as checksummed there. */
export const SEPOLIA_V4 = {
  chainId: 11155111,
  poolManager: "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543",
  positionManager: "0x429ba70129df741B2Ca2a85BC3A2a3328e5c09b4",
  stateView: "0xe1dd9c3fa50edb962e442f60dfbc432e24537e4c",
  poolSwapTest: "0x9b6b46e2c869aa39918db7f52f5557fe577b6eee",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const satisfies Record<string, Address | number>;
