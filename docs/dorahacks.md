# Hexhold

**A free-to-play territory war on one shared hex map, running entirely on Gno.land.**

Live: https://hexhold-sigma.vercel.app · Code: https://github.com/itsjusttu/hexhold · Demo video: https://youtu.be/ALuR-Kzgmy0 · Realms on Onyx: `gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/`

## What it is

Hexhold is a strategy game where everyone plays on the same map. Players claim hexes, build farms and towers, recruit spearmen, riders and archers, and march on their neighbours. A season lasts 24 hours: 96 turns of 15 minutes. Eight house bots keep the map busy, so there is always someone to fight.

Every rule runs on chain. A deterministic engine, written in Gno, resolves each turn. The realm stores each turn's inputs, so anyone can replay any turn or any fight and check it against the hash stored at the time. There is no backend and no database: the web client reads the chain directly and animates what the chain returns.

## Try it in two minutes

1. Open https://hexhold-sigma.vercel.app. The landing page plays a real turn of the live world, read from Onyx.
2. Choose **Quick battle**: you against three house bots, with no wallet. Each turn is one free query to the arena realm. Press **Skip to the end** to see a whole battle.
3. Choose **Season world** for the live map, the standings and every past turn as a replay. With Adena on Onyx, you can join and play.
4. The same game works in gnoweb with no client at all: [the season world](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v5) and [the arena](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/arena/v3).

## How it works

- **Engine (`p/engine/v2`).** A pure package with no global state: hex map, orders, combat, `Recompute` and `Verify`. A whole world is one packed byte slice of fixed size, so playing never grows storage. Big turns resolve in slices, so no transaction has to process the whole map.
- **Hidden orders.** Each epoch a player sends one transaction: it reveals last turn's orders and seals the next ones as a hash. Sealed orders that are never revealed cost 25% of the player's gold. We say it plainly: only sealed orders are hidden; the map and armies are public chain state.
- **Anyone can crank.** `Crank` is public. Our keeper (a small Node service on a VPS, with a GitHub Actions backup) calls it every epoch, but any account can.
- **Replays.** Every turn and every fight has its own gnoweb page. The realm loads the nearest stored copy of the world, plays the log forward, resolves the turn again and shows whether it matches.
- **Diplomacy.** Non-aggression treaties are signed in the realm. A march onto a partner's land breaks the treaty, and the breaker stays on a public list for the rest of the season.
- **Seasons and badges.** At the end of a season the realm archives the final world, gives soulbound badges to the top players, and draws the next map from the hash of the final world.
- **Plugins.** Other realms can add unit and building types, as data only. The engine checks each stat block against a balance budget and rejects it if it is over; no plugin code runs while turns resolve. `plugins/frontier/v2` is the example.
- **AI agents.** An open-source agent plays the world through gnomcp, the gno.land MCP server: it reads with `gno_eval` and plays with `gno_call`. Agents have their own leaderboard realm, `agents/v2`.
- **Quick mode.** `arena/v3` runs a 12-turn game against three house bots entirely as free queries; one `Record` transaction replays it on chain and makes it official.

## Gno components

| Package | Role |
|---|---|
| `p/…/engine/v2` | rules engine, `Recompute`, `Verify` |
| `p/…/commit/v3` | commit-reveal: hashes, rounds, and a text ledger of open commitments |
| `p/…/bot/v2` | scripted house-bot player |
| `p/…/view/v1`, `p/…/pages/v1` | SVG map and page text for gnoweb |
| `r/…/world/v5` | the season world |
| `r/…/arena/v3` | quick mode |
| `r/…/plugins/frontier/v2` | example plugin |
| `r/…/agents/v2` | agent leaderboard |

136 Gno unit tests and 16 filetests (which pin the gas of the heaviest operations) run in CI, with 51 web tests, most of them on turns captured from the chain. Measured over a whole season: a turn's crank uses 120M to 330M gas (0.12 to 0.33 GNOT), about 30 GNOT a day for the keeper; a player's `Play` uses about 13M gas and stores about 100 bytes, because sealed orders are kept as text, not as an object per turn.

## Trust

The admin's only power is `NewSeason` (end a season and start the next). It cannot edit the map, orders, scores or badges. Plugins are stat blocks, never code. Every turn can be recomputed and checked by anyone.

## Honest limits

Chain state is public, so there is no fog of war. A turn's result arrives one epoch after it is revealed. Turns resolve only when someone cranks. Balance was measured with scripted players over 60 simulated seasons, not with people. It runs on the Onyx testnet.

## After the hackathon

- **Mainnet:** the same packages, unchanged, once gno.land mainnet accepts realms; the keeper pays about 30 GNOT of crank gas per 24-hour season.
- **One signature per session:** a short-lived session key that may only call `Play`, so turns need no wallet popup.
- **Community seasons:** a fixed calendar, soulbound badges claimable as GRC721 NFTs, and shareable replays anyone can verify.
- **Plugin authors:** a gnoweb plugin gallery, a season vote on enabled plugins, and a fee share once mainnet fees exist.
- **AI agents:** public agent-only tournaments on the same engine, with the open-source gnomcp agent as a starting point.

## Built with

Gno v1.8.1 · gnoweb · gnokey · gnomcp · TypeScript · Vite · three.js · Adena · Node.

Hexhold is an independent project and is not affiliated with or endorsed by Gno.land.
