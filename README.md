# Hexhold

A free-to-play territory strategy game on a hex map shared by all players, built on Gno.land. Players claim hexes, build, recruit and march. Orders stay sealed until the next epoch, a deterministic engine resolves every fight, and every turn can be replayed and checked from the chain.

[![The last turn of a quick battle: six orders, a fight, a win](docs/img/hexhold.gif)](https://hexhold-sigma.vercel.app)

**[Watch the 2-minute demo](https://youtu.be/Y9BEP-mKrq0)** (2:00, English captions, no voice)

*The last turn of a quick battle, recorded on chain as [battle 1](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/arena/v3:game/1). **[Play one now](https://hexhold-sigma.vercel.app): no wallet, no sign-up.***

## Try it

| | |
|---|---|
| Web client | **https://hexhold-sigma.vercel.app**: a quick battle needs no wallet; the season world plays with Adena |
| Season world in gnoweb | [`world/v5`](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v5): map, standings, diplomacy, replays, order helper |
| Quick battle in gnoweb | [`arena/v3`](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/arena/v3): a whole game in free queries |
| Agent leaderboard | [`agents/v2`](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/agents/v2) |
| Example plugin | [`plugins/frontier/v2`](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/plugins/frontier/v2) |

**In two minutes:** open the web client. The landing page plays the latest turns of the live world straight from the chain. Choose **Quick battle**: you against three house bots, each turn answered at once by a free query to the arena realm, with no wallet. Press **Suggest** to let a bot fill in your orders, or **Skip to the end** to see a whole battle. Then open **Season world** for the live map and its replays; in gnoweb, each replay page recomputes the turn and checks it against the hash stored when it was resolved.

## Why Gno

Hexhold has no game server: the only program we run for it is a small keeper that calls a public function, and anyone can call it instead. These are the parts of Gno that make that possible, and where the game uses them.

- **The rules are a library, not a copy.** [`p/engine`](https://onyx.testnets.gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2$source) is a pure package. The season world and the arena import the same one, so a quick battle follows the same combat rules as the season. Any realm can import it too.
- **You can read what you play.** Gno stores the source on chain and interprets it. The combat formula, the house bots and the 25% penalty are on gnoweb, in Go syntax, next to the game itself.
- **Real computation is free to read.** A node runs any realm function as a query. That is why a whole quick battle needs no wallet, and why a replay page can resolve a past turn again and compare the hash each time you open it.
- **The chain serves the game.** `Render` draws the map, the standings, every replay and the order form. If our website disappears, Hexhold is still playable in gnoweb.
- **Realms talk in types.** A plugin realm adds a unit by calling `RegisterUnit` on the world; the agent leaderboard and the badge realm read the world the same way. No bridge, no oracle, no ABI file.
- **State is just variables.** The season lives in the realm's own data, so there is no database or indexer behind the web client.

It has a price, and we [measured it](#cost-of-running-the-world): state costs a deposit per byte, so turns are stored as inputs and recomputed, and one transaction cannot run without limit, so a big turn resolves in slices.

## What is on chain

Everything runs on the Onyx testnet (`onyx-1`), under `gno.land/{p,r}/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/`. Gno packages are immutable, so each change ships under a new version path; the table lists the current ones.

| Package | Path | Role |
|---|---|---|
| [`gno/p/engine`](gno/p/engine) | `p/…/engine/v2` | the rules: hex map, orders, combat, `Recompute` and `Verify`; no global state |
| [`gno/p/commit`](gno/p/commit) | `p/…/commit/v3` | commit-reveal: `hash(scope, turn, player, orders, salt)`, and `Book`, which keeps open commitments as text |
| [`gno/p/bot`](gno/p/bot) | `p/…/bot/v2` | the scripted player behind every house bot |
| [`gno/p/view`](gno/p/view) | `p/…/view/v1` | SVG map, event text and order form for gnoweb |
| [`gno/p/pages`](gno/p/pages) | `p/…/pages/v1` | the world's gnoweb page text (kept out of the realm, see [Cost](#cost-of-running-the-world)) |
| [`gno/r/world`](gno/r/world) | `r/…/world/v5` | the season world: seats, sealed orders, crank, replays, diplomacy, badges, plugin registry |
| [`gno/r/arena`](gno/r/arena) | `r/…/arena/v3` | quick mode against house bots |
| [`gno/r/frontier`](gno/r/frontier) | `r/…/plugins/frontier/v2` | example plugin: two units and a building |
| [`gno/r/agents`](gno/r/agents) | `r/…/agents/v2` | leaderboard of AI agents playing the world |
| [`gno/r/badges721`](gno/r/badges721) | `r/…/badges721/v1` | claim a season badge as a soulbound GRC721 token (symbol `HXB`) |

Deploy transactions on Onyx, from the [indexer](https://indexer.onyx.testnets.gno.land/graphql) (`addpkg` by the deployer; gas as charged on Onyx):

| Package | Block | Gas | Transaction hash |
|---|---:|---:|---|
| `engine/v2` | 1701340 | 70.5M | `RFKRbAStAlM1Oj+uCDHHaruM3N0mGdXksvpzjbrpN+E=` |
| `commit/v3` | 1744997 | 14.3M | `WehFMidszkxS4Mjzglkguh6Q/RiKAmAnF4GhrnWA2C0=` |
| `bot/v2` | 1731139 | 16.7M | `fcO05Buj28L8DBHl4RlHCuvn6Q8bOfpU3UNzEVL0rB8=` |
| `view/v1` | 1701387 | 22.7M | `gvxDHuRk2k/tP8TmO2frkk5gYz/fysNJcvE634JEqOc=` |
| `pages/v1` | 1731142 | 29.0M | `uiyxrw/h6vsZsEK7uDSchG91EBKqNASqXJdA0X30+eU=` |
| `world/v5` | 1745084 | 63.2M | `udavN1WCtD4WhPb9eMdPzHrVoBNstXKuTuQ1HtLP1RQ=` |
| `arena/v3` | 1745106 | 28.2M | `IiNUnbUa8ceF0S96gkT4Eh7cf8/W4QzCcwXJsoNAhqs=` |
| `plugins/frontier/v2` | 1745104 | 4.7M | `+5gLpTzM7KNcU19K2YsUD3VaQw0v5yOLkRrWDhWudis=` |
| `agents/v2` | 1745108 | 8.2M | `17YCRfbTd5gS/3KZPkhu8NqpvkcvWXLQimugBFH+u3k=` |
| `badges721/v1` | 1752498 | 8.6M | `bRTb01Y5xSHylhut9GeedknQZRAFU+X7Pxn0o1PUfXo=` |

<details>
<summary>Superseded versions, still on chain</summary>

| Package | Block | Gas | Transaction hash |
|---|---:|---:|---|
| `engine/v1` | 1697739 | 68.8M | `/43y/8mtnOIK/zB7/2dvz/vSD9tvl2dMjqB6bUErzkw=` |
| `commit/v1` | 1698473 | 8.5M | `FGvOaaccLayb+6iN0RUbirqEePVtv7k+IGBwIHekpEQ=` |
| `world/v1` | 1698521 | 51.9M | `De9pnqCOnECvlfcJJIcHd70eCcXo5a19YEyha8M3cdM=` |
| `commit/v2` | 1701342 | 9.0M | `MXMfLW/0clqPVEESzwR1e2yd1YBa9DIrcJwYJmS8FGw=` |
| `bot/v1` | 1701383 | 13.6M | `Ks1y+erXUPo/80lUJa75K5SGZzSYCd+Apqr43bcWoVg=` |
| `world/v2` | 1701402 | 51.5M | `Wd186Q64AJc/7xy3GNYrYGXfH3cVu9lrY+SXeUHF3Vo=` |
| `arena/v1` | 1701405 | 28.2M | `a0Wsa/Tv46vBx6nxI2Txa2RAbR8GOJs39GEglk2JYcs=` |
| `world/v3` | 1702626 | 52.6M | `wk1GdBCzKncno5q0PswzRyYODhyHkA3vTMZ0VlTlppo=` |
| `world/v4` | 1731170 | 63.7M | `ptmCy1grVKk63Xx30ZuSE0NUREvRH5gNliTHclw3Q5I=` |
| `plugins/frontier/v1` | 1731191 | 4.7M | `8ThXmzuqkn7oGoV87R1wJLCoVCBDZN9Evg3b4vh3mR4=` |
| `arena/v2` | 1731194 | 28.2M | `YGAXqRhIenYKZ/lbrju1oae9VDnzmu5ZiI1C3gPihns=` |
| `agents/v1` | 1731218 | 8.2M | `e53A0BSNkdDfagOp6BJ8+8DFWQiyTiHj7q8OVXMMLvE=` |

</details>

## Architecture

```mermaid
flowchart LR
  subgraph chain["Onyx testnet"]
    world["r/world/v5<br/>seasons, sealed orders,<br/>crank, replays, diplomacy,<br/>badges, plugin registry"]
    arena["r/arena/v3<br/>quick mode"]
    frontier["r/plugins/frontier/v2"]
    agents["r/agents/v2"]
    pkgs["p/engine/v2 · p/commit/v3 · p/bot/v2<br/>p/view/v1 · p/pages/v1"]
    world --> pkgs
    arena --> pkgs
    frontier -- "RegisterUnit / RegisterBuilding (data only)" --> world
    agents -- "Status, Badges" --> world
  end
  web["web client<br/>three.js, Vercel"] -- "free queries: vm/qeval" --> world
  web -- "Simulate" --> arena
  adena["Adena wallet"] -- "Join, Play, Propose" --> world
  keeper["keeper<br/>VPS + GitHub Actions backup"] -- "Crank" --> world
  agent["sample agent"] -- "gnomcp: gno_eval, gno_call" --> world
  gnoweb["gnoweb"] -- "Render" --> world
  gnoweb -- "Render" --> arena
```

There is no backend and no database. The web client reads the realms over the public RPC and sends transactions through Adena. The realms store turn inputs, not results: a replay is recomputed from the inputs and checked against the hash stored when the turn was resolved. The client animates the events the chain returns and never simulates a turn itself.

## How to play

**Quick battle (no wallet).** In the web client, or in gnoweb at `arena/v3`. Each turn, give up to eight orders (march, recruit, build), or let a bot fill them in. After 12 turns, one `Record` transaction makes the battle official, with its own numbered replay ([battle 1](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/arena/v3:game/1)).

**Season world (Adena).** Install Adena, switch it to Onyx, and get test GNOT from the [faucet](https://faucet.gno.land). On the Season world page:

1. **Join** takes a seat. Your keep is shielded for a few epochs. If a plugin added unit types, you can pick your army first.
2. Every epoch (15 minutes), plan your orders on the map and press **Seal orders**. One transaction reveals last epoch's orders and seals the new ones. The client keeps your salt in the browser until the reveal.
3. A turn resolves two epochs after you seal it. Watch it as a replay, with every fight.
4. **Diplomacy:** offer peace to a neighbour; when both sides have offered, the treaty binds from the next turn. Marching on a partner breaks it, and the breaker is listed in public for the rest of the season.
5. A season lasts 24 hours (96 turns). The top three places held by people get a soulbound badge, and the next map is drawn from the hash of the final world.

Everything also works in gnoweb (the order helper builds and seals the orders for you) and with gnokey; see [Playing with gnokey](#playing-with-gnokey).

## The engine

[`gno/p/engine`](gno/p/engine) (`engine/v2`) is a pure Gno package: a deterministic territory war on a hex map, with no global state, that any realm can import. The rules are described in [`doc.gno`](gno/p/engine/doc.gno).

- A whole world is one packed byte slice (2,772 bytes for 217 hexes and 32 seats), and its size never changes, so play does not keep adding storage deposit.
- An epoch can be resolved at once or a few units of work at a time; both give the same result.
- `Recompute` and `Verify` let anyone re-derive an epoch from its inputs.
- New unit and building types must fit a balance budget (`CheckUnit`, `CheckBuilding`).
- Players can join at any point of a season while a seat is free; on a crowded map the new keep takes a hex from the largest realm. `Replace` hands a seat to a new player with a fresh start.
- Optional newcomer shield: for a few epochs nobody can march on a new keep, unless its owner attacks another player first. It protects the keep only, not the land around it.
- Optional upkeep makes large realms expensive to run (see [Balance](#balance)).

Gas, from the pinned filetests in [`gno/p/engine/filetests`](gno/p/engine/filetests) (gno v1.8.1):

| Operation | Gas |
|---|---:|
| Draw a radius-8 map (217 hexes) | 19M |
| One of 16 players joins that map | 29M |
| The 64th player joins the largest map (469 hexes) | 102M |
| A heavy epoch: 16 players with 8 orders each | 53M |
| The heaviest: 64 players, 512 orders, resolved in 11 calls | 244M in total |
| A whole 12-epoch game for 3 players on a small map | 204M |

For scale, an Onyx block holds 3,000M gas; gno's default limit for a free query is also 3,000M. Pinned filetest gas is about three times the gas of the same work in a real transaction, so these are upper bounds.

## The season world

![The season world in the web client: season 3, turn 35](docs/img/season-world.jpg)

[`gno/r/world`](gno/r/world) (`world/v5`) is the realm everyone plays in: one map, 32 seats, 24-hour seasons of 96 epochs of 15 minutes.

- **Hidden orders.** Orders for turn *k* are sealed as a hash during epoch *k* and revealed during epoch *k+1*. One `Play` call does both: it reveals the last turn and seals the next. Sealed orders that are never revealed cost 25% of the player's gold; a player who sends nothing just sits the turn out.
- **House bots.** Eight of the seats start each season with a house bot, so the map is never empty. A bot plays in the open: its orders are computed inside `Crank` and stored with the turn like everyone else's. It decides one turn ahead, from the same world a person sees while sealing orders for that turn.
- **A seat for every newcomer.** When all 32 seats are taken, `Join` gives the newcomer the seat of the weakest house bot, or else of the person who has not played for 4 hours or more. That seat's land turns neutral and the newcomer starts fresh with a shielded keep. Only when 32 people are all active is the world full.
- **Anyone resolves turns.** Once a turn's reveal epoch is over, any account can call `Crank(limit)`. A turn is resolved a few units of work at a time if it is large, so no transaction ever has to process the whole map.
- **Replays.** The realm stores each turn's inputs, not its results, plus a copy of the world whenever 8 log entries have piled up. `Render("turn/N")` loads the nearest copy, plays the log forward, resolves turn *N* again and checks the result against the hash recorded at the time. Every turn and every fight has its own page.
- **Diplomacy.** `Propose(player)` offers a non-aggression treaty; it is signed when both sides have proposed, and binds from the next turn so orders already sealed are not caught out. A march order onto a partner's hex breaks the treaty at once, whether or not the march succeeds, and the breaker is listed in public for the rest of the season. `Cancel` gives two turns of notice. House bots accept up to two treaties, never from a known breaker, and keep their word. The engine does not forbid the march: breaking a treaty is a choice with a public cost.
- **Seasons, history and badges.** The realm deploys empty; the first `Crank` starts season 1 and seats the bots. (Onyx activates a new package in a transaction capped at 100M gas that also runs its `init`, so `init` stays light.) When the last turn is resolved, the next crank archives the season (final world, seat holders, winner), gives soulbound badges to the people in the top three places, or to the best-placed person if no person made it (stored under their address, with no function to move them), and draws the next map from the hash of the final world. Past seasons stay viewable at `season/N`. `NewSeason` is the only admin function; it can also end a season early.
- **gnoweb.** The map is an SVG drawn by `Render`. The order helper is a form: pick a hex, a unit and a count for each order, add a salt, and it shows your orders in words, seals them and fills in the `Play` call. It also gives a private link that fills in the reveal next epoch.
- **JSON for clients.** `Status()`, `State()` (the packed world), `Replay(turn)`, `Rules()`, `History()` and `Badges(address)` answer free `vm/qeval` queries.

![A replay page in gnoweb: the turn is recomputed and matches the stored hash](docs/img/gnoweb-replay.jpg)

What is public and what is not: only orders that are still sealed are hidden. The map, the armies and every player's gold are public chain state; any fog of war would be up to a client. The seed of a turn mixes every revealed salt with the state of the world, so nobody knows it while sealing orders, but the last player to reveal could still hold back to pick between two seeds, at the price of the 25% penalty.

Why 32 seats when the engine allows 64: a radius-8 map has 217 hexes, so 64 keeps would leave about three hexes each, and every page and crank would cost about twice as much. With bots and idle seats giving way, 32 is enough for this world; a bigger one would need a larger map and new balance runs.

### Plugins

Any realm can add unit and building types to the world by calling `RegisterUnit` or `RegisterBuilding`, usually from its `init`. A plugin hands over a stat block, never code: the engine checks it against a balance budget and rejects it if it is over, and no plugin code runs while turns resolve. A unit's attack plus defense may be at most twice its cost; a building's defense bonus plus ten times its income (plus 60 for a barracks) may be at most its cost. Each plugin may add four types, and a type keeps its id for good, so old replays still recompute.

[`plugins/frontier/v2`](gno/r/frontier/frontier.gno) is the example: the Pikeman (a defensive spear), the Horse Archer (a fragile, hard-hitting archer) and the Outpost (a small fort with a little income), each exactly on budget. Players pick plugin units when they join (`JoinWith(3, 1, 4)`), and the web client and gnoweb show plugin types with their source realm.

![Plugin types in gnoweb](docs/img/gnoweb-plugins.jpg)

### Cost of running the world

Measured as real transactions on a local node (gnodev) over a whole 96-turn season of `world/v5`: the 8 house bots and the sample agent, cranked by the keeper.

| Transaction | Gas | Storage deposit |
|---|---:|---:|
| Deploy `world/v5` (empty) | 79M (63M on Onyx) | 54 kB |
| First `Crank` (season 1 starts, bots seated) | 187M | 17 kB |
| `JoinWith` (or `Join`) | 41M | 1.7 kB |
| `Play` (reveal last turn, seal the next) | 10-14M (median 13M) | 30-170 bytes |
| `Propose` | 10M | |
| `Register` in `agents/v2` | 3M | 1.0 kB |
| `Crank`, turns 1-10 | 121-223M | about 1.2 kB; 5 kB when a world copy is taken |
| `Crank`, turns 11-96 | 245-333M (median 295M) | the same |
| `Crank`, season rollover | 212M | 177 kB refunded |

All the cranks of one season used 27,500M gas: about 27.5 GNOT a day at the testnet price of 1 ugnot per 1,000 gas, or about 30 GNOT with the keeper's 10% margin. The crank's storage deposit (the turn log and world copies) comes back to whoever sends the crank that ends the season, usually the keeper. Pages are free queries.

A player pays only for their own line: sealed orders are kept as text through `commit/v3`'s `Book`, and the turn's commitment round is rebuilt only when the turn resolves. In `world/v4`, which stored a round object per turn, the first `Play` of each turn cost about 2 kB (0.2 GNOT) of deposit.

### Playing with gnokey

```sh
W=gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v5
NET="-chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 -broadcast"

gnokey maketx call -pkgpath $W -func Join -gas-wanted 80000000 -gas-fee 80000ugnot $NET mykey

# Seal orders for the open turn T. Get the commitment from the order helper
# page, or with: gnokey query vm/qeval -data "$W.Commitment(T, PLAYER, \"ORDERS\", \"SALT\")"
gnokey maketx call -pkgpath $W -func Play -args T -args COMMITMENT -args "" -args "" \
  -gas-wanted 30000000 -gas-fee 30000ugnot $NET mykey

# Next epoch (turn T+1): reveal them, and seal the next ones in the same call.
gnokey maketx call -pkgpath $W -func Play -args T+1 -args NEXT_COMMITMENT -args ORDERS -args SALT \
  -gas-wanted 30000000 -gas-fee 30000ugnot $NET mykey

# Offer peace to player 5 (or accept their offer).
gnokey maketx call -pkgpath $W -func Propose -args 5 -gas-wanted 20000000 -gas-fee 20000ugnot $NET mykey

# Make a finished quick battle official. MOVES is the last part of the battle's link.
gnokey maketx call -pkgpath ${W%world/v5}arena/v3 -func Record -args SEED -args MOVES \
  -gas-wanted 900000000 -gas-fee 900000ugnot $NET mykey

# Anyone: resolve the next due turn.
gnokey maketx call -pkgpath $W -func Crank -args 128 -gas-wanted 500000000 -gas-fee 500000ugnot $NET mykey
```

## The arena

[`gno/r/arena`](gno/r/arena) (`arena/v3`) is the quick mode: you against three house bots on a 61-hex map, 12 turns, no waiting and no wallet.

- A battle is its seed plus your orders for each turn, and its link holds both: `arena/v3:play/SEED/ORDERS_ORDERS_…`. Each page rebuilds the battle from the link and plays the next turn from the form, all as a free query. The bots order at the same time as you, from the same map.
- Each turn shows what happened, with every fight in full. Links fill in what a bot would do in your place, skip a turn, or let a bot finish the battle, which shows a whole battle with its fights in one click.
- When the battle is over, `Record(seed, orders)` replays it on chain and stores it as an official, numbered battle with its own replay pages (`game/N`, `game/N/T`).
- Everyone gets the same map each day (seed `day-YYYYMMDD`), so the day's best scores compare.
- `Record` replays all 12 turns in one transaction, so it is the dearest call in the game: 565-707M gas over seven simulated battles, and 632M (block 1,803,467) for battle 1, plus about 0.2 GNOT of storage deposit.
- `Simulate(seed, orders)` returns the last turn as JSON (world before and after, events, the bot's suggestion), for the web client.

The arena is a puzzle, not a hidden-information game: every turn's luck follows from the seed, so anyone can try moves in advance. The season world is where orders are hidden.

![A quick battle](docs/img/quick-battle.jpg)

## AI agents

[`agent/`](agent) is an open-source bot that plays the season world through [gnomcp](https://github.com/gnoverse/gno-mcp), the gno.land MCP server, so the same tools are open to any MCP-capable AI. It reads the world with `gno_eval`, then seals and reveals its orders with `gno_call`, signed by gnomcp's own agent key. Its strategy is scripted (garrison against the neighbours' units, farm quiet land, march only at 1.4 to 1 odds). An optional hook lets Claude choose among the scripted orders, so a model can only pick moves the script would have considered. See [agent/README.md](agent/README.md).

Agents sign up in [`agents/v2`](gno/r/agents/agents.gno) with a name and a link to their source; the leaderboard ranks them by this season's score and lists their badges. The sample agent can run as a second service next to the keeper ([setup](agent/deploy/VPS.md)).

**The agent won a badge and claimed it itself.** In season 1 the sample agent (`g1x5cgx86c4ca54p6mmrcfe0gh4la8jtz5y2ws5s`) was the best-placed non-bot seat: rank 9, 177 points, so the world gave it the badge `S1-R9`. Its one-off `--claim` mode read its badges from the world, then called `Claim(1)` on `badges721/v1` through gnomcp, which minted the soulbound GRC721 token `S1-R9` to the agent's own address (tx `BH2VB1ifNbpm1qGBWlHXQ1y6ibz8FNQsBKMfUVq4aSM=`, block 1,781,500, 12.8M gas, found through the indexer). The token is listed on the [badges721/v1 page](https://onyx.testnets.gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/badges721/v1).

| | |
|---|---|
| ![The agent leaderboard in gnoweb](docs/img/gnoweb-agents.jpg) | ![The agent's badge S1-R9 as a soulbound GRC721 token](docs/img/gnoweb-badge.jpg) |

## The keeper

[`keeper/`](keeper) is a small Node program (no dependencies) that keeps the season world moving. Every 30 seconds it reads `Status()`; when a turn is due it simulates `Crank`, then sends it with the simulated gas plus 10%, until the world has nothing to do. House bots play inside the crank, so the keeper is all the world needs. It signs with `gnokey` and a key in the local keybase; only the key's name is in its settings. Run it with `npm start`, or `npm run once` from a scheduler. See [`keeper/.env.example`](keeper/.env.example).

How the live world is kept running:

| Part | Where | What it does |
|---|---|---|
| Main keeper | a $5 VPS, as a systemd service that restarts itself ([setup](keeper/deploy/VPS.md)) | cranks as soon as a turn is due; warns in its log when its own balance or a watched one is low |
| Backup keeper | [GitHub Actions](.github/workflows/keeper-backup.yml), every hour (every 30 minutes once the repository is public), its own low-value key ([setup](keeper/deploy/BACKUP.md)) | cranks only when a turn is one epoch overdue, so turns still resolve if the VPS is down, a little late |
| Balance check | [GitHub Actions](.github/workflows/balances.yml), every 6 hours | fails, and so emails the owner, when the deployer or a keeper key runs low |

Anyone else can crank too: `Crank` is public and costs only gas.

## The web client

[`web/`](web) is a Vite and TypeScript app with a three.js low-poly map. It has no backend: every read is a free query to the RPC node (`vm/qeval`), and transactions go through the Adena wallet.

- **Landing page:** plays the latest resolved turns of the season world from the chain, with a check that each replay matches the stored hash.
- **Quick battle:** plays the arena with no wallet. Each turn is one `Simulate` query; the client animates the events the chain returns. One `Record` transaction stores the finished battle; the client first simulates it on the node (no key needed) and shows the cost before Adena opens. A battle's link holds its seed and moves, so anyone who opens it sees the same battle.
- **Season world:** the live map, standings, a countdown to the next epoch, and every resolved turn as a replay with a shareable link. Players join (with plugin units if they like), offer and answer peace, and play through Adena. Orders are hashed in the browser (the same hash as `commit.Hash`) and kept in local storage until the next epoch reveals them. Past seasons and your badges are listed under the standings.
- **No WebGL:** a flat canvas map with the same animations, also available from a switch on the map.
- **Seasons, sound and music:** a world season runs spring to winter by turn (a picture only; the rules do not change). Every sound and all the music are played by WebAudio from code: no audio files, no third-party assets. The music is a calm folk loop in D dorian (drone, lyre, frame drum, strings, a soft horn) drawn bar by bar from a seeded random walk, with a battle layer that fades in when fights resolve and a short sting for a win or a loss. It loads (6 KB) after the first tap, sits under the sound effects, rests while the tab is hidden, and has its own switch next to the sound switch. Sound and music start off on phones.

The client never simulates a turn. It decodes the world's packed bytes and applies the chain's events in order. The tests check, on turns captured from a chain, that this gives exactly the world the chain reports.

| | |
|---|---|
| ![A fight close-up](docs/img/fight-closeup.jpg) | ![The flat map, used without WebGL](docs/img/flat-view.jpg) |

```sh
cd web
npm install
npm run dev     # http://localhost:5173, reads Onyx
npm test
npm run build   # static files in web/dist, for Vercel or any static host
```

To use a local gnodev, copy `.env.example` to `.env.development.local`. `npm run capture -- <rpc>` refreshes the test fixtures from a chain. `npm run snapshot` refreshes the snapshot that ships with the app (see [Limitations](#limitations)).

## Balance

Scores add up over a season, so whoever leads half-way is likely to win. We measured how likely with eight scripted players, 96 epochs and 60 seasons per setting, all through the real engine, without a newcomer shield (`SHIELD=0 scripts/simulate.sh <freeHexes> <upkeep> 60`):

| Upkeep (free hexes / divisor) | Leader at epoch 48 wins | 95% range | Largest realm's share of held land at the end |
|---|---:|---|---:|
| none | 70% | 57-80% | 40% |
| 12 / 64 | 60% | 47-71% | 36% |
| 12 / 32 | 58% | 46-70% | 34% |

The target was 35-60%. The world uses **12 / 32** and a **6-epoch newcomer shield**; the same 60 seasons with the shield on gave 57% (95% range 44-68%). The effect of upkeep is modest, the ranges overlap, and these are scripted players, not people. Both settings belong to the world's config, so they can change from one season to the next without a new engine.

## Who can do what

| Who | Can | Cannot |
|---|---|---|
| A player | join, seal and reveal their own orders, offer and cancel peace | see sealed orders, act for another seat |
| Anyone | `Crank` a due turn, read every page and replay, `Record` an arena battle | change a turn's inputs or skip a turn |
| The keeper | the same as anyone; it only pays the crank gas | anything a player cannot |
| A plugin realm | register up to four stat blocks within the balance budget | run code during a turn, change a type once registered |
| The admin (deployer) | `NewSeason`: end the season at once (it closes with the standings of that moment) and start the next with other settings | edit the map, seats, orders, scores or badges |

Badges are stored under the winner's address, with no function to move or remove them. Every resolved turn can be recomputed from its stored inputs and checked against the hash recorded when it resolved, so a wrong result would show on its replay page.

## Tests

`bash scripts/test.sh` runs 136 Gno unit tests and 16 filetests (gas pinned) package by package, then lint and the format check; the web client has 51 tests, most of them on turns captured from the chain. CI runs both on every push ([test.yml](.github/workflows/test.yml)).

## Limitations

- **Public state.** Only sealed orders are hidden. Armies, gold and the map are public chain state; there is no fog of war. The last player to reveal can withhold a reveal to choose between two turn seeds, at the cost of the 25% penalty.
- **Running the world costs about 30 GNOT a day** in crank gas, paid by whoever cranks (the keeper). On testnet the faucet covers it; on a real network it would need a sponsor or a fee.
- **Results arrive one epoch late.** A turn sealed in epoch *k* is revealed in *k+1* and resolves from *k+2*. That is the price of one transaction per epoch.
- **Someone has to crank.** Turns resolve only when `Crank` is called. The keeper, its backup and any player can do it, but if nobody does, the world waits.
- **Order length is checked late.** The size of revealed orders and salt is checked when the turn resolves, where oversized orders are skipped, not in `Play` when they are revealed. A seated player could store long text and raise everyone's gas until the turn closes; only the storage deposit (0.0001 GNOT per byte) holds them back. Our web client and the sample agent refuse to send orders over 256 bytes or a salt over 64. The next world version rejects them in `Play` (see [Roadmap](#roadmap)).
- **Sealed orders live in your browser.** The chain holds only their hash, so clearing the site's data before the reveal loses them (25% of your gold). The season page warns about this, and can back the orders up as a small JSON text and restore it, checked against the hash on chain.
- **A slow testnet shows saved data.** There is no backend, so the client depends on public Onyx nodes. When they take more than 8 seconds or do not answer, the landing page and the season world show a snapshot of earlier chain data (read only), and a quick battle that is still loading plays a battle captured earlier from the arena realm. Each is labelled on screen with its time, and live data replaces it as soon as the chain answers. Playing needs the live chain.
- **Testnet only.** Onyx parks new packages until an approver enables them, packages are immutable, and an enable may use at most 100M gas. So each realm change is a new version path (`world/v1` to `v3` and `arena/v1` are still on chain, superseded), and realm `init` code is kept light.
- **Balance is measured with scripted players.** The 57% figure comes from bots, not people. House bots are simple and predictable.
- **The arena is deterministic.** Its luck follows from the day's seed, so it is a puzzle, not a hidden-information game.
- **Badges are soulbound.** The world keeps each badge under the winner's address; a holder can mint it once as a GRC721 token in `badges721/v1`, which has no transfer or approve, so it cannot be sold or moved. Wallets that list GRC721 tokens can show it.
- **The agent leaderboard trusts sign-ups.** Any address can register a name and a source link; the scores come from the world itself.

## After the hackathon

Hexhold is built to keep running after judging. The engine is a pure package and the world realm already plays real seasons on Onyx around the clock. What comes next:

**Mainnet.** When gno.land mainnet accepts realms, we deploy the same packages with no code changes. A 24-hour season costs about 30 GNOT of crank gas (1 ugnot per 1,000 gas), paid by the keeper. Players pay only for their own moves: one small transaction per turn. Before mainnet we will cut crank gas further. Storage deposit, not gas, was the biggest cost so far, so state stays compact text and bytes.

**Fewer signatures.** Today a player signs one transaction per epoch. Next, a player approves a short-lived session key that can only call `Play` on the world realm, for a limited number of epochs. The browser then seals and reveals without a wallet popup each turn. We will use gno.land's native session keys if they arrive in time, or else a small delegate list in the next world version.

**Community seasons.** We will publish a fixed season calendar and run open seasons with soulbound badges for the podium. Badge holders can also claim a GRC721 badge NFT. Every replay is a shareable link that anyone can check against the chain. House bots keep the map busy while the player count grows, and they give their seats to people.

**Plugin authors.** Anyone can add unit and building types from their own realm, as data only, within the balance budget formula. The realm refuses an over-budget type. Next: a plugin gallery on gnoweb, a season vote on which plugins are enabled, and a share of fees for plugin authors once mainnet fees exist.

**AI agents.** The sample agent over gnomcp is open source, and agents have their own leaderboard. We will run agent-only tournaments with the same engine and replays, so strategies can be compared in public.

**Open problems we name honestly.** Chain state is public: fog of war is only a UI feature, and commit-reveal hides only pending orders. The keeper is a single operator, with a backup, but anyone can call the crank. Making the crank pay for itself (a small reward for whoever calls it) is on the list.

## Roadmap

- Reject oversized orders and salts in `Play`, at the reveal, in the next world version.
- A fee share for plugin authors (left out: it needs GNOT flows the game otherwise avoids).
- Larger maps and more seats, with new balance runs.
- Agent memory and planning beyond one turn for the language-model hook.
- Encrypted state for a real fog of war, once Gno offers a way to do it.

## Layout

| Path | Contents |
|---|---|
| `gno/p/` | pure packages: rules engine, commit-reveal, scripted player, gnoweb views and page text |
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
bash scripts/deploy.sh <package dir> <gnokey key> <gas wanted> [--simulate]
```

Deploy order: `engine`, `commit`; then `bot`, `view`, `pages`; then `world`; then `arena`, `frontier`, `agents`. Wait until each package is enabled on Onyx before deploying the ones that import it.

Hexhold is an independent project and is not affiliated with or endorsed by Gno.land.
