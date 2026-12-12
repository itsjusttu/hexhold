// Where the client reads and writes. Defaults are the live Onyx deployment;
// a .env.local file can point the client at a local gnodev (see .env.example).

const env = import.meta.env;
const owner = "g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj";

export const config = {
  owner,
  // VITE_RPC may list several nodes, comma-separated: reads fall back to the
  // next one when a node is down. Adena is given the first. The default has
  // a second Onyx node behind another address.
  rpcs: (env.VITE_RPC ?? "https://rpc.onyx.testnets.gno.land:443,https://rpc.latest.testnets.gno.land:443").split(",").map((u: string) => u.trim()).filter(Boolean),
  chainId: env.VITE_CHAIN_ID ?? "onyx-1",
  chainName: env.VITE_CHAIN_NAME ?? "Onyx testnet",
  gnoweb: env.VITE_GNOWEB ?? "https://onyx.testnets.gno.land",
  world: env.VITE_WORLD ?? `gno.land/r/${owner}/hexhold/world/v5`,
  arena: env.VITE_ARENA ?? `gno.land/r/${owner}/hexhold/arena/v3`,
  badges: env.VITE_BADGES ?? `gno.land/r/${owner}/hexhold/badges721/v1`,
  faucet: "https://faucet.gno.land",
  explorer: env.VITE_EXPLORER ?? "https://gnoscan.io",
  get rpc(): string {
    return this.rpcs[0];
  },
};

// gnowebUrl links to a realm page: gnowebUrl(config.world, "turn/3").
export function gnowebUrl(pkg: string, path = ""): string {
  const base = `${config.gnoweb}/${pkg.replace(/^gno\.land\//, "")}`;
  return path ? `${base}:${path}` : base;
}
