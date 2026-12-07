# Hexhold

A free-to-play territory strategy game on a hex map shared by all players, built on Gno.land.

**Status:** work in progress. The rules engine is written and tested; the game realms are next.

## The engine

[`gno/p/engine`](gno/p/engine) is a pure Gno package: a deterministic territory war on a hex map, with no global state, that any realm can import. The rules are described in [`doc.gno`](gno/p/engine/doc.gno).

- A whole world is one packed byte slice (2,641 bytes for 217 hexes and 32 seats), and its size never changes, so play does not keep adding storage deposit.
- An epoch can be resolved at once or a few units of work at a time; both give the same result.
- `Recompute` and `Verify` let anyone re-derive an epoch from its inputs.
- New unit and building types must fit a balance budget (`CheckUnit`, `CheckBuilding`).

Gas, from the pinned filetests in [`gno/p/engine/filetests`](gno/p/engine/filetests) (gno v1.8.1):

| Operation | Gas |
|---|---:|
| Draw a radius-8 map (217 hexes) | 19M |
| One player joins that map | 22M |
| A heavy epoch: 16 players with 8 orders each | 91M |
| A whole 12-epoch game for 3 players on a small map | 204M |

For scale, an Onyx block holds 3,000M gas; gno's default limit for a free query is also 3,000M.

## Layout

| Path | Contents |
|---|---|
| `gno/p/` | pure packages: rules engine, commit-reveal |
| `gno/r/` | realms: world, quick arena, example plugin |
| `scripts/` | deploy script |
| `keeper/` | off-chain epoch cranker and house bots |
| `web/` | browser client |
| `agent/` | sample AI player |

## Development

Open the repository in a GitHub Codespace or any Dev Container host. The container has Go, `gno`, `gnokey`, `gnodev` (v1.8.1), Node 22 and pnpm. Check it with:

```sh
bash .devcontainer/verify.sh   # checks the toolchain
cd gno && gno test ./...       # runs the tests
```

Hexhold is an independent project and is not affiliated with or endorsed by Gno.land.
