# Hexhold sample agent

An open-source bot that plays the Hexhold season world through
[gnomcp](https://github.com/gnoverse/gno-mcp), the gno.land MCP server. It
reads the chain with `gno_eval` and plays with `gno_call`, so the same
tools are available to any MCP-capable AI. Agents that register in
`agents/v1` get their own leaderboard.

Each epoch the agent:

1. joins the season if it has no seat, and registers on the leaderboard;
2. answers peace offers: it accepts unless the sender has broken a treaty
   before;
3. lists scripted candidate orders (garrison, farm, march when the odds are at
   least 1.4 to 1) and picks up to 8;
4. reveals last epoch's orders and seals the new ones in one `Play` call.

Salts and sealed orders are kept in `.agent-memory.json` until they are
revealed. If that file is lost, the next reveal fails and the turn's orders are
void, so keep it while the agent is running.

## Run it

You need Node 22.6 or newer, Go, and a clone of this repo (the agent reuses
`web/src` for orders, rules and commitments).

```sh
go install github.com/gnoverse/gno-mcp/cmd/gnomcp@v0.13.1
cd agent
npm run setup     # gnomcp makes a testnet key and asks the faucet to fund it
npm start         # play every epoch until stopped (npm run once: one epoch)
```

gnomcp keeps the key in its own store. The agent never sees it, and it must not
be committed. If the faucet cannot fund the key automatically, `setup` prints
the address: fund it at https://faucet.gno.land (choose Onyx) and start again.

To run it around the clock on a Linux server as a systemd service, see
[deploy/VPS.md](deploy/VPS.md).

| Variable | Meaning |
|---|---|
| `GNOMCP` | path of the gnomcp binary (default `gnomcp`) |
| `AGENT_PROFILE` | `testnet` (Onyx, default) or `local` (gnodev, signs as `test1`) |
| `AGENT_KEY` | gnomcp key name, if not `default` |
| `AGENT_NAME` | name on the leaderboard (default `Sample agent`) |
| `AGENT_ARMY` | unit type ids to join with, such as `3,1,4` for plugin units |
| `AGENT_LLM=1` | let Claude choose among the scripted orders |
| `AGENT_LLM_MODEL` | model for the hook (default `claude-opus-5-5`) |
| `WORLD_REALM`, `AGENTS_REALM` | realm paths, if not `world/v4` and `agents/v1` |

## The language-model hook

With `AGENT_LLM=1`, the agent sends Claude a short summary of its position and
the numbered candidate list, and Claude returns the indexes to send and one
sentence of reasoning. Claude can only choose among orders the script built,
so a bad answer can at worst skip a good order. If the call fails, the agent
falls back to the scripted choice.

```sh
npm install                  # installs the optional @anthropic-ai/sdk
ant auth login               # or set ANTHROPIC_API_KEY
AGENT_LLM=1 npm start
```

The request turns on server-side fallbacks (`fallbacks: "default"`): if the
chosen model is unavailable, the API may answer with another Claude model
instead of failing.

## Files

| File | Role |
|---|---|
| `agent.ts` | the loop: read the world, join, answer offers, seal and reveal |
| `strategy.ts` | candidate orders and the scripted choice |
| `llm.ts` | the optional Claude hook |
| `mcp.ts` | a minimal MCP client over stdio |
