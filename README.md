# Hexhold

A free-to-play territory strategy game on a hex map shared by all players, built on Gno.land.

**Status:** work in progress. The rules engine is written and tested; the game realms are next. Nothing is playable yet.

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
