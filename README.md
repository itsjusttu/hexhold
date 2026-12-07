# Hexhold

A free-to-play territory strategy game on a hex map shared by all players, built on Gno.land.

**Status:** work in progress. The rules engine is live on the Onyx testnet. The season world realm is written and tested; house bots, the quick arena and the web client come next.

## The engine

[`gno/p/engine`](gno/p/engine) is a pure Gno package: a deterministic territory war on a hex map, with no global state, that any realm can import. The rules are described in [`doc.gno`](gno/p/engine/doc.gno).

- A whole world is one packed byte slice (2,772 bytes for 217 hexes and 32 seats), and its size never changes, so play does not keep adding storage deposit.
- An epoch can be resolved at once or a few units of work at a time; both give the same result.
- `Recompute` and `Verify` let anyone re-derive an epoch from its inputs.
- New unit and building types must fit a balance budget (`CheckUnit`, `CheckBuilding`).
- Players can join at any point of a season while a seat is free; on a crowded map the new keep takes a hex from the largest realm.
- Optional newcomer shield: for a few epochs nobody can march on a new keep, unless its owner attacks another player first. It protects the keep only, not the land around it.
- Optional upkeep makes large realms expensive to run (see [Balance](#balance)).

Two more pure packages go with it: [`gno/p/commit`](gno/p/commit) (commit-reveal for hidden orders) and [`gno/p/bot`](gno/p/bot) (a scripted player).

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

[`gno/r/world`](gno/r/world) is the realm everyone plays in: one map, 32 seats, 24-hour seasons of 96 epochs of 15 minutes.

- **Hidden orders.** Orders for turn *k* are sealed as a hash during epoch *k* and revealed during epoch *k+1*. One `Play` call does both: it reveals the last turn and seals the next. Sealed orders that are never revealed cost 25% of the player's gold; a player who sends nothing just sits the turn out.
- **Anyone resolves turns.** Once a turn's reveal epoch is over, any account can call `Crank(limit)`. A turn is resolved a few units of work at a time if it is large, so no transaction ever has to process the whole map.
- **Replays.** The realm stores each turn's inputs, not its results, plus a copy of the world before a turn whenever 8 joins or turns have piled up. `Render("turn/N")` loads the nearest copy, plays the log forward, resolves turn *N* again and checks the result against the hash recorded at the time. Every turn and every fight has its own page.
- **Seasons.** When the last turn is resolved, the next crank archives the season (winner, final hash) and draws the next map from the hash of the final world.
- **gnoweb.** The map is an SVG drawn by `Render`. An order helper page turns orders and a salt into a commitment and a ready `Play` form.
- **JSON for clients.** `Status()`, `State()` (the packed world) and `Replay(turn)` answer free `vm/qeval` queries.

What is public and what is not: only orders that are still sealed are hidden. The map, the armies and every player's gold are public chain state; any fog of war would be up to a client. The seed of a turn mixes every revealed salt with the state of the world, so nobody knows it while sealing orders, but the last player to reveal could still hold back to pick between two seeds, at the price of the 25% penalty.

Gas of the realm, from the pinned filetests in [`gno/r/world/filetests`](gno/r/world/filetests), with all 32 seats taken by scripted players:

| Operation | Gas |
|---|---:|
| `Crank`: resolve a whole turn of 32 players in one call | 145M |
| `Render("")`: the main page with its map | 123M |
| `Render("turn/1")`: replay page of that turn | 392M |

And as real transactions on a local node (gnodev, one player):

| Transaction | Gas | Storage |
|---|---:|---:|
| Deploy `commit/v1` | 13M | 4.5 kB |
| Deploy `world/v1` | 84M | 66 kB |
| `Join` | 22M | 1.5 kB |
| `Play`, sealing orders | 7M | 2.4 kB |
| `Play`, revealing them | 8M | 0.1 kB |
| `Crank`, one player's turn | 11M | 0.9 kB |
| `Crank`, nothing due | 5M | 0 |

### Playing with gnokey

```sh
W=gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v1
NET="-chainid onyx-1 -remote https://rpc.onyx.testnets.gno.land:443 -broadcast"

gnokey maketx call -pkgpath $W -func Join -gas-wanted 50000000 -gas-fee 60000ugnot $NET mykey

# Seal orders for the open turn T. Get the commitment from the order helper
# page, or with: gnokey query vm/qeval -data "$W.Commitment(T, PLAYER, \"ORDERS\", \"SALT\")"
gnokey maketx call -pkgpath $W -func Play -args T -args COMMITMENT -args "" -args "" \
  -gas-wanted 30000000 -gas-fee 40000ugnot $NET mykey

# Next epoch (turn T+1): reveal them, and seal the next ones in the same call.
gnokey maketx call -pkgpath $W -func Play -args T+1 -args NEXT_COMMITMENT -args ORDERS -args SALT \
  -gas-wanted 30000000 -gas-fee 40000ugnot $NET mykey

# Anyone: resolve the next due turn.
gnokey maketx call -pkgpath $W -func Crank -args 64 -gas-wanted 300000000 -gas-fee 360000ugnot $NET mykey
```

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
| `gno/p/` | pure packages: rules engine, commit-reveal, scripted player |
| `gno/r/` | realms: world, quick arena, example plugin |
| `scripts/` | tests, deploy script, season simulator |
| `keeper/` | off-chain epoch cranker and house bots |
| `web/` | browser client |
| `agent/` | sample AI player |

## Development

Open the repository in a GitHub Codespace or any Dev Container host. The container has Go, `gno`, `gnokey`, `gnodev` (v1.8.1), Node 22 and pnpm. Check it with:

```sh
bash .devcontainer/verify.sh   # checks the toolchain
bash scripts/test.sh           # tests, lint, format check
```

Hexhold is an independent project and is not affiliated with or endorsed by Gno.land.
