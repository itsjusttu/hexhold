# Hexhold: working agreement and handoff

Gnome Tavern hackathon entry (Gno.land, DoraHacks). Hard deadline **2026-12-18 01:00 UTC**. Submit on the evening of Dec 17 (UTC+7).

## How we work
- You are the builder. The user is the reviewer, works solo, and is not a strong English speaker: write short, simple reports.
- Work in phases. At the end of each phase STOP, report (done, live, broken) and wait for an OK. Report daily progress against the feature list.
- The user holds all keys. Print exact gnokey/deploy commands for the user to run. Never ask for a mnemonic or private key, never read `~/.gno`, never commit secrets.
- Clean, idiomatic code. No filler or generated-looking boilerplate. Original work only.
- If something in this spec is wrong or not feasible on Gno, say so before building.
- Deploy to testnet at least once a day from the first realm onward.

## Hackathon rules
- Judging: technical 40, user appeal 20, creativity 20, docs and demo 20.
- Disqualifiers: no live testnet deployment, no public repo, no real Gno component, mockups only, copied or mass-generated code.
- The name must not start with "Gno" or imply official branding. The repo is private for now and must be public before submission.
- Demo video: screen recording with English captions, no voice.

## Concept
A free-to-play territory strategy world on a hex map shared by all players. Season = 7 days (see open items). Epoch = configurable, default about 15 minutes, much shorter in quick mode. Players claim tiles, build, recruit and send armies. A deterministic engine resolves combat. No GNOT stakes or escrow.

## Features, in build order (cut from the bottom only with the user's approval)
1. Engine (`p/`): deterministic world and combat rules, no global state, importable by any realm, exhaustive tests, Verify/Recompute.
2. Commit-reveal orders: one tx per epoch reveals the previous and commits the next. No reveal = orders void plus penalty. Docs say honestly that chain state is public, fog of war is UI only, and only pending orders are hidden.
3. Gas safety: never resolve the whole map in one tx. Per-battle or paginated crank callable by anyone. Measure and report gas.
4. Replays: every epoch and battle has an ID; gnoweb shows steps with state diffs; shareable link.
5. Quick mode (critical): small arena against house bots, instant response, same engine and replay. A judge sees a battle result within 2 minutes of landing.
6. Live world: Node/TS keeper cranks 24/7 plus house-bot players; history exists before judging. Keeper key only in local env.
7. 3D client: Vite, TypeScript, three.js, low-poly hex map, replay animation, Adena, direct RPC reads (no backend DB), 2D fallback without WebGL, landing page auto-plays a real on-chain replay.
8. gnoweb: everything viewable and playable through Render (SVG/markdown map, tx links).
9. Diplomacy: in-realm non-aggression treaties; breaking one flags the breaker publicly.
10. Seasons: end snapshot, soulbound badge for the winner, next map seeded from the hash of the final state.
11. Plugin market: external realms register unit/building types within a balance budget formula; over-budget is rejected. One example plugin. Fee share only if time remains.
12. AI agents: one open-source sample bot using gnomcp (mcp.gno.dev) and a separate agent leaderboard.

## Phases and schedule (UTC+7)
- P0 research: done Dec 7.
- P1 engine and tests, first Onyx deploy of the engine: Dec 8.
- P2 world realm (commit-reveal, crank, replays, Render), deploy: Dec 9.
- P3 quick mode, keeper, house bots, world live: Dec 10. Keeper hosting is decided by Dec 10.
- P4 3D client, Adena, Vercel: Dec 11-12.
- P5 diplomacy, seasons, plugins, AI bot: Dec 13-14. Final world deploy Dec 14.
- **Feature freeze: Dec 14 end of day.** Unfinished items go to a README Roadmap.
- P6 bugs, README (architecture diagram, realm paths, how to play, limitations), 2-minute demo storyboard, DoraHacks description, self-review: Dec 15-17.

## Architecture (proposed in P0)
- `gno/p/<ns>/hexhold/engine`: axial hex, map from seed, orders, combat, Simulate/Recompute/Verify, packed byte state.
- `gno/p/<ns>/hexhold/commit`: hash(epoch|player|orders|salt).
- `gno/r/<ns>/hexhold/world`: seasons, commits, paginated crank, replays, diplomacy, plugin registry, badges, Render and JSON API.
- `gno/r/<ns>/hexhold/arena`: quick mode.
- `gno/r/<ns>/hexhold/plugins/<name>`: example plugin.
- Replays are recomputed from stored inputs, not stored. Resources accrue lazily. The client animates the chain's event log and never re-simulates.

## Decisions (confirmed by the user, 2026-12-07)
1. One tx per epoch: reveal the previous orders and commit the next. Results arrive one epoch late.
2. Judges play without a wallet through `Simulate` over `vm/qeval`; one tx makes the replay official.
3. Season length is configurable; the hackathon world uses 24-hour seasons.
4. Plugins are data only (stat blocks); plugin code never runs during resolution.

## P0 review notes from the user
- Browser CORS for `vm/qeval` and `vm/qrender` on the public Onyx RPC: **checked 2026-12-07 in headless Chrome from a foreign origin, works** (`access-control-allow-origin: *`). No proxy needed.
- Start the `web/` three.js skeleton with mock data on Dec 9-10, in parallel with P2/P3.
- Final world deploy no later than Dec 14.
- AI agent: scripted gnomcp agent first, with an optional LLM hook.

## Accounts
- Deployer address: `g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj` (the key is `hexhold-deployer` in the user's Codespace). Funded with 300 GNOT on 2026-12-07.
- Package paths: `gno.land/{p,r}/<deployer>/hexhold/<name>/vN`.

## Status
- P1 done (2026-12-07): `gno/p/engine`, tests, gas filetests. `engine/v1` is **live on Onyx** (deployed by the user 2026-12-08, height 1697739, tx `/43y/8mtnOIK/zB7/2dvz/vSD9tvl2dMjqB6bUErzkw=`, 68.8M gas). It is immutable: engine changes need `engine/v2`.
- Also written during the review: `gno/p/commit` (commit-reveal; only a broken commitment is penalised) and `gno/p/bot` (scripted player, for house bots and the simulator).
- First world settings, chosen by the user: `Config{FreeHexes: 12, Upkeep: 32, Shield: 6}`. With them the epoch-48 leader won 57% of 60 scripted seasons.
- Income and the newcomer shield count from the world's epoch, which is the last resolved turn. The world realm does not catch the world up before a join; the keeper keeps it within two epochs of the clock.
- Balance target from the user: the mid-season leader wins about 35-60% of games, mildest setting that gets there, at least 30 seeds per setting.
- P2 written (2026-12-08): `gno/r/world` (`world/v1`). Turn k is sealed in epoch k, revealed in k+1, due for `Crank` from epoch k+2. The log stores turn inputs, joins and respawns; a checkpoint is taken before a turn once 8 entries pile up. Season rollover happens in `Crank`; `NewSeason` is admin-only. Tested end to end on gnodev. Deploy order: `commit/v1`, wait until live, then `world/v1`. `bot/v1` is not needed until house bots.
- `world/v1` and `commit/v1` are live on Onyx (2026-12-08) but superseded: the P2 review asked for seats that house bots give up, so v2 paths were needed.
- P3 written (2026-12-08), not yet deployed: `engine/v2` (adds `Replace`), `commit/v2` (engine-free, `Outcome`, `Drop`), `view/v1` (shared map, event text, order form), `world/v2` (8 house bots in the crank, seat yielding, idle seats after 16 epochs, friendlier order helper, empty seasons not archived), `arena/v1` (quick mode), `keeper/` (Node, signs with gnokey, simulates before sending). Deploy order: engine/v2 and commit/v2; then bot/v1 and view/v1; then world/v2 and arena/v1.
- User decisions 2026-12-08: 15-minute epochs (the user tops up from the faucet; warn below 100 GNOT on the deployer); seats go idle after 4 hours, not epochs; main keeper on a ~$5 VPS as a systemd service (`keeper/deploy/`), backup keeper in GitHub Actions with its own low-value key and one epoch of grace (secret `BACKUP_KEEPER_MNEMONIC`), hourly while the repo is private, every 30 minutes once it is public, balance check every 6 hours (variable `KEEPER_WATCH`). After the deploy, check a real replay page on Onyx gnoweb.
- P3 deploy (2026-12-08): engine/v2, commit/v2, bot/v1, view/v1, arena/v1 are live on Onyx. world/v2 stays inert (its `init` built season 1: 245M, over the gpao ceiling). world/v3, approved by the user, deploys empty (65.7M on gnodev) and the first `Crank` starts season 1 (189M). arena/v1 still links to world/v2 in its Render; fix it in the next arena version. P5 needs one more world version; final world deploy by Dec 14. Every realm `init` stays under ~80M.
- P4 started 2026-12-08 (`web/`): landing (live world replays, arena fallback), quick battle, season world with Adena play, 3D and flat views, tests on captured chain data. Adena `DoContract` takes `gasWanted` and `gasFee` (ugnot) as numbers. Vite also reads `.env.local` in production builds: local gnodev settings go in `.env.development.local`.
- world/v3 live on Onyx 2026-12-08 (deploy 52.6M gas; first Crank 188.5M, season 1 began 02:34 UTC). Replay pages verified ("matches"). P4 visual polish a-g done the same day: GPU sea with shallows and foam, unit stacks baked to one mesh per band, faction-tinted land and keep banners, fly-in and fight close-ups, arrows/shake/flag swaps, distinct unit models, game-style panels. Headless screenshots need the Onyx dev server (`npx vite --mode onyx`): local gnodev times out on arena Simulate.
- Live services (user, 2026-12-09): VPS keeper (systemd), keeper key `g1etpkxk850wvgkfzpvxlh5d50urvtaakmq68pak` funded 50 GNOT; web client on Vercel at https://hexhold-sigma.vercel.app. Backup keeper secret `BACKUP_KEEPER_MNEMONIC` is set and its workflows are green (user, 2026-12-10): no reminder needed.
- P5 approved 2026-12-09 as one world version, `world/v4`, in this order: smarter house bots (fewer skipped orders), diplomacy, season badges and history, data-only plugins with an example plugin, scripted gnomcp agent. Commit and push after each finished item.
- P5 progress (2026-12-09): bots, diplomacy, badges/history, plugins (example `plugins/frontier/v1`) done in `world/v4`. Deploy gas follows source bytes, comments included (~1.6M gas per KB): page text lives in `pages/v1` so `world/v4` stays at 79.8M on gnodev (102.8M before the split). Do not grow the world realm; new page text goes into `pages`. Deploy order for v4: bot/v2 and pages/v1, then world/v4, then frontier/v1 and arena/v2.
- P5 done 2026-12-09 (agent: `agent/` over gnomcp, `agents/v1` leaderboard). Live on Onyx the same day, Onyx gas: bot/v2 16.7M, pages/v1 29.0M, world/v4 63.7M, plugins/frontier/v1 4.7M, arena/v2 28.2M, agents/v1 8.2M. Web and keeper defaults now point to world/v4 and arena/v2; the user moved the VPS keeper to v4. world/v4 is the final world unless a bug forces v5.
- P6 started 2026-12-09. Keeper now watches its own key (`KEEPER_MIN_GNOT`, default 20, address from `gnokey list`) and logs full gnokey errors. Agent runs as a second systemd service (`agent/deploy/VPS.md`), backup-keeper steps in `keeper/deploy/BACKUP.md`. README rewritten; demo storyboard in `docs/demo.md` (+ `docs/demo/captions.srt`), DoraHacks text in `docs/dorahacks.md`. Still to do: fresh screenshots once the live season has turns, pacts and agents (season-world, gnoweb replay, agents board).
- world/v5 approved 2026-12-09 as the FINAL world version (after it only web, keeper and docs change). It stores sealed orders as text through `commit/v3`'s `Book` (a stored Round cost the first player of each turn ~2 kB of deposit). gnodev, full 96-turn season: world deploy 79.4M, commit/v3 15.9M, Play 13.2M gas and 30-166 bytes (was 2.0-2.4 kB), crank median 295M, 27.5B gas per season. New paths: commit/v3, world/v5, plugins/frontier/v2, arena/v3, agents/v2. Deploy target: Dec 11 at the latest.
- Client redesign stages a-d merged to main 2026-12-10 (Vercel live). User decisions 2026-12-10: `badges721/v1` is soulbound (no transfer or approve), built right away; "After the hackathon" is in the README and DoraHacks text.
- badges721/v1 live on Onyx 2026-12-10 (block 1752498, 8.6M gas; gnodev 25.2M). Deploy tx hashes for every package are in the README, found through the Onyx indexer: filter `getTransactions` by `messages.typeUrl = "add_package"` and a block range, then match creator and path in the result (its MsgAddPackage filter is ignored).
- Visual direction (user, 2026-12-10): realistic, atmospheric map in the style of big Nordic strategy games, still "the war table of the Gnome Tavern"; look and feel only, never copied art or names. 7 steps in order: realm borders, realistic terrain, lighting, living map, seasons as visuals, tactile sound, minimal UI. Branch `client-visuals`; stop for review after each 1-2 steps. Steps 1-2 done 2026-12-10 (`web/src/render/three/terrain.ts`).
- Slow-testnet fallback and Record pricing live 2026-12-12: `chain/snapshot.ts` (saved or built-in snapshot, tagged; `npm run snapshot` refreshes it, do it again about Dec 17), `chain/simulate.ts` (unsigned `.app/simulate`, so the cost of a call is known before Adena opens). `Record` needs 565-707M gas. Battle 1 on `arena/v3` is the recorded "tavern" battle (tx `M8b2Of2mFW9VZsXQtImWM40NjHOuUPsuLA+X1e3MWQ4=`, block 1803467); the fallback and the README GIF show it, so keep its seed and moves.
- Mainnet (gnoland-1, 2026-12-18): engine/v2, bot/v2, commit/v3 live. view/v1 was parked: mainnet does not enable methods declared on a func type (or on a type over another package's type) in `/p/` packages, and it does not enable recover() inside a loop. view is now `view/v2` (plain `ownerName` function), and pages/world/arena import it, so their mainnet code differs from the same paths on Onyx (which import view/v1). Deploy with `scripts/deploy-mainnet.sh`.
- If a badges721/v2 is ever needed for another reason: its page title should drop the "$" ("Hexhold Badges (HXB)" reads less like a fungible token). Not worth a redeploy alone (user, 2026-12-10). Keep the repo source equal to the deployed v1 until then.
- Pinned filetest gas is about 3 times what the same work costs as a real transaction (arena auto page: 730M in a filetest, 255M on gnodev). Storage deposit, not gas, was the big cost of a crank: store realm data as text or bytes, not as slices of structs.

## Gno and gnoweb gotchas (found while building)
- `testing.SetRealm` applies to the frame that calls it: set the caller in the same function that does `Fn(cross(cur), ...)`.
- `gno test` on Windows cannot download packages from the chain (path bug), so tests here import only local packages and the stdlib.
- A realm filetest needs `// PKGPATH:` on line 1, and `// Gas:` already present before `-update-golden-tests` pins gas.
- gnodev makes a block only when a transaction arrives, so its clock stands still between transactions. Onyx makes blocks every few seconds.
- gnoweb shows every markdown image on its own line, drops a `<gno-form>` without inputs, and passes `?query` on to `Render`. Base64 costs ~3,800 gas per byte in Gno: keep SVGs small.
- `<gno-form path="a/b">` sends its fields to `realm:a/b?fields`; the path may hold `:` and `;`. A `<gno-select>` shows its options by value and its label is built from the field name, so use words for both.
- A realm `init` that calls another realm must be `func init(cur realm)` and pass `cross(cur)`; with a bare `cross`, gno fails the whole package with `invalid memory address`. Gno's `sort` has no `Slice`.
- An unused variable or a stray statement can make gno report `runtime error: invalid memory address` for the whole package instead of a compile error. Heredocs in this shell turn `\n` inside Python strings into newlines: edit Go strings with the Edit tool.

## Chain facts (checked 2026-12-07, re-check if something disagrees)
- Onyx testnet: chain ID `onyx-1`, RPC `https://rpc.onyx.testnets.gno.land:443`, gnoweb `https://onyx.testnets.gno.land`, faucet `https://faucet.gno.land` (choose Onyx).
- Gno v1.8.1 (Onyx runs v1.8.1-rc.1, same code).
- Gas price 1 ugnot per 1000 gas, block max gas 3B, block time about 3.5 s.
- Storage deposit 100 ugnot per byte: keep state compact.
- Onyx code submission policy is `inert`: addpkg parks a package until an approver enables it (poll `vm/qpkgmeta_json`). The approver is the gpao bot (`contribs/gpao`): it pays a flat 0.1 GNOT fee per enable, so an enable may ask for at most 100M gas, and it asks for the simulated gas plus 20%. The enable runs the package's `init` and is charged to it, so keep deploy gas (as on gnodev) under about 80M; a realm's `init` must stay light. world/v2 (245M, because `init` built the first season) is stuck for this reason; the same code without that `init` work costs 64.7M. Packages are immutable, so each redeploy needs a new path. Leave test files out of uploads to save gas.
- A new Adena account needs one outgoing tx before fee estimation works. Adena's default fee is below the Onyx minimum, so the client sets gas and fee.

## Toolchain
The user's Codespace holds the keys and runs deploys (WSL does not work on the user's PC; do not try to fix it). A builder session on the Windows PC can use a portable Go and gno v1.8.1 built in a temp folder; CI (`.github/workflows/test.yml`) is the Linux check. `bash .devcontainer/verify.sh` checks the tools. `GNOHOME` is `~/.gno`.

Run tests with `bash scripts/test.sh`: it tests one package per process, because the pinned gas filetests change if another package has already loaded the engine. They also change with any edit to engine sources, comments included: re-pin with `gno test -update-golden-tests .` inside the package.

## Reference projects in this hackathon
github.com/AlgofootPrint/Kifora, github.com/ariefdarmawant/torchbeat, github.com/0xNana/Altair. Learn from them; never copy their code.
