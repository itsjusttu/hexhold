# Hexhold

A free-to-play territory strategy game on a hex map shared by all players, built on Gno.land.

**Status:** work in progress. The rules engine and a first season world are live on the Onyx testnet. Version 2 of the world, with house bots, and the quick arena are written and tested and wait for deployment. The web client (three.js) is in progress.

## The engine

[`gno/p/engine`](gno/p/engine) (`engine/v2`) is a pure Gno package: a deterministic territory war on a hex map, with no global state, that any realm can import. The rules are described in [`doc.gno`](gno/p/engine/doc.gno).

- A whole world is one packed byte slice (2,772 bytes for 217 hexes and 32 seats), and its size never changes, so play does not keep adding storage deposit.
- An epoch can be resolved at once or a few units of work at a time; both give the same result.
- `Recompute` and `Verify` let anyone re-derive an epoch from its inputs.
- New unit and building types must fit a balance budget (`CheckUnit`, `CheckBuilding`).
- Players can join at any point of a season while a seat is free; on a crowded map the new keep takes a hex from the largest realm. `Replace` hands a seat to a new player with a fresh start.
- Optional newcomer shield: for a few epochs nobody can march on a new keep, unless its owner attacks another player first. It protects the keep only, not the land around it.
- Optional upkeep makes large realms expensive to run (see [Balance](#balance)).

Three more pure packages go with it: [`gno/p/commit`](gno/p/commit) (commit-reveal for hidden orders), [`gno/p/bot`](gno/p/bot) (the scripted player behind every house bot) and [`gno/p/view`](gno/p/view) (the SVG map, event text and order form that both realms show in gnoweb).

Gas, from the pinned filetests in [`gno/p/engine/filetests`](gno/p/engine/filetests) (gno v1.8.1):

| Operation | Gas |
|---|---:|
| Draw a radius-8 map (217 hexes) | 19M |
| One of 16 players joins that map | 29M |
| The 64th player joins the largest map (469 hexes) | 102M |
| A heavy epoch: 16 players with 8 orders each | 53M |
| The heaviest: 64 players, 512 orders, resolved in 11 calls | 244M in total |
| A whole 12-epoch game for 3 players on a small map | 204M |

For scale, an Onyx block holds 3,000M gas; gno's default limit for a free query is also 3,000M.

## The season world

[`gno/r/world`](gno/r/world) (`world/v3`) is the realm everyone plays in: one map, 32 seats, 24-hour seasons of 96 epochs of 15 minutes.

- **Hidden orders.** Orders for turn *k* are sealed as a hash during epoch *k* and revealed during epoch *k+1*. One `Play` call does both: it reveals the last turn and seals the next. Sealed orders that are never revealed cost 25% of the player's gold; a player who sends nothing just sits the turn out.
- **House bots.** Eight of the seats start each season with a house bot, so the map is never empty. A bot plays in the open: its orders are computed inside `Crank` and stored with the turn like everyone else's. It decides one turn ahead, from the same world a person sees while sealing orders for that turn.
- **A seat for every newcomer.** When all 32 seats are taken, `Join` gives the newcomer the seat of the weakest house bot, or else of the person who has not played for 4 hours or more. That seat's land turns neutral and the newcomer starts fresh with a shielded keep. Only when 32 people are all active is the world full.
- **Anyone resolves turns.** Once a turn's reveal epoch is over, any account can call `Crank(limit)`. A turn is resolved a few units of work at a time if it is large, so no transaction ever has to process the whole map.
- **Replays.** The realm stores each turn's inputs, not its results, plus a copy of the world whenever 8 log entries have piled up. `Render("turn/N")` loads the nearest copy, plays the log forward, resolves turn *N* again and checks the result against the hash recorded at the time. Every turn and every fight has its own page.
- **Seasons.** The realm deploys empty; the first `Crank` starts season 1 and seats the bots. (Onyx activates a new package in a transaction capped at 100M gas that also runs its `init`, so `init` stays light.) When the last turn is resolved, the next crank archives the season (winner, final hash) and draws the next map from the hash of the final world. `NewSeason` is the only admin function; it can also end a season early.
- **gnoweb.** The map is an SVG drawn by `Render`. The order helper is a form: pick a hex, a unit and a count for each order, add a salt, and it shows your orders in words, seals them and fills in the `Play` call. It also gives a private link that fills in the reveal next epoch.
- **JSON for clients.** `Status()`, `State()` (the packed world) and `Replay(turn)` answer free `vm/qeval` queries.

What is public and what is not: only orders that are still sealed are hidden. The map, the armies and every player's gold are public chain state; any fog of war would be up to a client. The seed of a turn mixes every revealed salt with the state of the world, so nobody knows it while sealing orders, but the last player to reveal could still hold back to pick between two seeds, at the price of the 25% penalty.

Why 32 seats when the engine allows 64: a radius-8 map has 217 hexes, so 64 keeps would leave about three hexes each, and every page and crank would cost about twice as much. With bots and idle seats giving way, 32 is enough for this world; a bigger one would need a larger map and new balance runs.

### Cost of running the world

Measured as real transactions on a local node (gnodev), one person and the 8 house bots, 41 turns:

| Transaction | Gas | Storage deposit |
|---|---:|---:|
| Deploy `world/v3` (empty) | 66M | 41 kB |
| First `Crank` (season 1 starts, bots seated) | 189M | 16 kB |
| `Join` | 41M | |
| `Crank`, early turns | 110-250M | ~1.4 kB |
| `Crank`, from turn 15 on, as bots grow | 310-336M | ~1.7 kB, ~5.4 kB when a world copy is taken |
| `Crank`, season rollover | 197M | 61 kB refunded |
| `Record` in the arena | 184M | |

The storage deposit of a season's log comes back to whoever sends the crank that ends the season, so what running the world really costs is gas: at the testnet price of 1 ugnot per 1,000 gas, about 0.25-0.37 GNOT per turn, or roughly 30 GNOT a day with 15-minute epochs. Pages are free queries. The pinned filetest gas is about three times the gas of the same work in a real transaction, so the filetest tables are upper bounds.

### Playing with gnokey

```sh
W=gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v3
NET="-chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 -broadcast"

gnokey maketx call -pkgpath $W -func Join -gas-wanted 80000000 -gas-fee 80000ugnot $NET mykey

# Seal orders for the open turn T. Get the commitment from the order helper
# page, or with: gnokey query vm/qeval -data "$W.Commitment(T, PLAYER, \"ORDERS\", \"SALT\")"
gnokey maketx call -pkgpath $W -func Play -args T -args COMMITMENT -args "" -args "" \
  -gas-wanted 30000000 -gas-fee 30000ugnot $NET mykey

# Next epoch (turn T+1): reveal them, and seal the next ones in the same call.
gnokey maketx call -pkgpath $W -func Play -args T+1 -args NEXT_COMMITMENT -args ORDERS -args SALT \
  -gas-wanted 30000000 -gas-fee 30000ugnot $NET mykey

# Anyone: resolve the next due turn.
gnokey maketx call -pkgpath $W -func Crank -args 128 -gas-wanted 500000000 -gas-fee 500000ugnot $NET mykey
```

## The arena

[`gno/r/arena`](gno/r/arena) (`arena/v1`) is the quick mode: you against three house bots on a 61-hex map, 12 turns, no waiting and no wallet.

- A battle is its seed plus your orders for each turn, and its link holds both: `arena/v1:play/SEED/ORDERS_ORDERS_…`. Each page rebuilds the battle from the link and plays the next turn from the form, all as a free query. The bots order at the same time as you, from the same map.
- Each turn shows what happened, with every fight in full. Links fill in what a bot would do in your place, skip a turn, or let a bot finish the battle, which shows a whole battle with its fights in one click.
- When the battle is over, `Record(seed, orders)` replays it on chain and stores it as an official, numbered battle with its own replay pages (`game/N`, `game/N/T`).
- Everyone gets the same map each day (seed `day-YYYYMMDD`), so the day's best scores compare.
- `Simulate(seed, orders)` returns the last turn as JSON (world before and after, events, the bot's suggestion), for the web client.

The arena is a puzzle, not a hidden-information game: every turn's luck follows from the seed, so anyone can try moves in advance. The season world is where orders are hidden.

## The keeper

[`keeper/`](keeper) is a small Node program (no dependencies) that keeps the season world moving. Every 30 seconds it reads `Status()`; when a turn is due it simulates `Crank`, then sends it with the simulated gas plus 10%, until the world has nothing to do. House bots play inside the crank, so the keeper is all the world needs. It signs with `gnokey` and a key in the local keybase; only the key's name is in its settings. Run it with `npm start`, or `npm run once` from a scheduler. See [`keeper/.env.example`](keeper/.env.example).

How the live world is kept running:

| Part | Where | What it does |
|---|---|---|
| Main keeper | a $5 VPS, as a systemd service that restarts itself ([setup](keeper/deploy/VPS.md)) | cranks as soon as a turn is due; warns in its log when a watched balance is low |
| Backup keeper | [GitHub Actions](.github/workflows/keeper-backup.yml), every hour (every 30 minutes once the repository is public), its own low-value key | cranks only when a turn is one epoch overdue, so turns still resolve if the VPS is down, a little late |
| Balance check | [GitHub Actions](.github/workflows/balances.yml), every 6 hours | fails, and so emails the owner, when the deployer or a keeper key runs low |

Anyone else can crank too: `Crank` is public and costs only gas.

## The web client

[`web/`](web) is a Vite and TypeScript app with a three.js low-poly map. It has no backend: every read is a free query to the RPC node (`vm/qeval`), and transactions go through the Adena wallet.

- **Landing page:** plays the latest resolved turns of the season world from the chain, with a check that each replay matches the stored hash.
- **Quick battle:** plays the arena with no wallet. Each turn is one `Simulate` query; the client animates the events the chain returns. One `Record` transaction stores the finished battle. A battle's link holds its seed and moves, so anyone who opens it sees the same battle.
- **Season world:** the live map, standings, a countdown to the next epoch, and every resolved turn as a replay with a shareable link. Players join and play through Adena. Orders are hashed in the browser (the same hash as `commit.Hash`) and kept in local storage until the next epoch reveals them.
- **No WebGL:** a flat canvas map with the same animations, also available from a switch on the map.

The client never simulates a turn. It decodes the world's packed bytes and applies the chain's events in order. The tests check, on turns captured from a chain, that this gives exactly the world the chain reports.

```sh
cd web
npm install
npm run dev     # http://localhost:5173, reads Onyx
npm test
npm run build   # static files in web/dist, for Vercel or any static host
```

To use a local gnodev, copy `.env.example` to `.env.development.local`. `npm run capture -- <rpc>` refreshes the test fixtures from a chain.

## Balance

Scores add up over a season, so whoever leads half-way is likely to win. We measured how likely with eight scripted players, 96 epochs and 60 seasons per setting, all through the real engine, without a newcomer shield (`SHIELD=0 scripts/simulate.sh <freeHexes> <upkeep> 60`):

| Upkeep (free hexes / divisor) | Leader at epoch 48 wins | 95% range | Largest realm's share of held land at the end |
|---|---:|---|---:|
| none | 70% | 57-80% | 40% |
| 12 / 64 | 60% | 47-71% | 36% |
| 12 / 32 | 58% | 46-70% | 34% |

The target was 35-60%. The first world uses **12 / 32** and a **6-epoch newcomer shield**; the same 60 seasons with the shield on gave 57% (95% range 44-68%). The effect of upkeep is modest, the ranges overlap, and these are scripted players, not people. Both settings belong to the world's config, so they can change from one season to the next without a new engine.

## Layout

| Path | Contents |
|---|---|
| `gno/p/` | pure packages: rules engine, commit-reveal, scripted player, gnoweb views |
| `gno/r/` | realms: world, quick arena, example plugin, agent leaderboard |
| `scripts/` | tests, deploy script, season simulator |
| `keeper/` | off-chain epoch cranker |
| `web/` | browser client |
| `agent/` | sample AI player over gnomcp ([how to run](agent/README.md)) |

## Development

Open the repository in a GitHub Codespace or any Dev Container host. The container has Go, `gno`, `gnokey`, `gnodev` (v1.8.1), Node 22 and pnpm. Check it with:

```sh
bash .devcontainer/verify.sh   # checks the toolchain
bash scripts/test.sh           # tests, lint, format check
```

Hexhold is an independent project and is not affiliated with or endorsed by Gno.land.
