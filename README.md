# Hexhold

A free-to-play territory strategy game on a hex map shared by all players, built on Gno.land.

**Status:** work in progress. Nothing is deployed yet.

## Layout

| Path | Contents |
|---|---|
| `gno/p/` | pure packages: rules engine, commit-reveal |
| `gno/r/` | realms: world, quick arena, example plugin |
| `keeper/` | off-chain epoch cranker and house bots |
| `web/` | browser client |
| `agent/` | sample AI player |

## Development

Open the repository in a GitHub Codespace or any Dev Container host. The container has Go, `gno`, `gnokey`, `gnodev` (v1.8.1), Node 22 and pnpm. Check it with:

```sh
bash .devcontainer/verify.sh
```

Hexhold is an independent project and is not affiliated with or endorsed by Gno.land.
