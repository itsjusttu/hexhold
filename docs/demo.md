# Demo video: storyboard

The final cut is live: <https://youtu.be/Y9BEP-mKrq0> (2:00, English captions, no voice). This page is the plan it was cut from.

Length 2:00. Screen recording only, no voice, English captions burned in. The
captions are also in [captions.srt](demo/captions.srt), timed to this
storyboard, for an editor that imports SRT.

## Before recording

- Browser at 1920×1080, zoom 100%, no other tabs, bookmarks bar hidden.
- Adena on Onyx, with a few GNOT, already joined to the season world (join at
  least one epoch before recording, so the seat has land and a sealed turn).
- Record after about 00:30 UTC on Dec 11, when season 1 has ended and rolled over:
  then the world has a full season of replays, a past season in History and
  badges on `agents/v2`.
- One epoch before recording, press **Offer peace** to a neighbouring house
  bot. Bots answer in the next crank, so the pact panel shows a signed treaty.
  (The sample agent also offers peace on its own, so the Diplomacy section
  should already list a treaty.)
- The sample agent has played at least a few turns, so `agents/v2` lists it.
- Tabs ready, in order: the web client, a gnoweb turn page
  (`world/v5:turn/N`), `world/v5:plugins`, `agents/v2`, and a terminal with
  `journalctl -u hexhold-agent -f`.
- Record each scene on its own and cut them together; waiting for blocks is cut out.

## Scenes

| Time | Screen | Action | Caption |
|---|---|---|---|
| 0:00-0:08 | Web client, landing page | Let the replay play | Hexhold: a territory war on one shared hex map, built on Gno.land. / This is a real turn, read live from the Onyx testnet. |
| 0:08-0:24 | Quick battle | Click Quick battle. Give two orders (a march and a recruit). End turn. Fights animate. | Quick battle: you against three house bots. No wallet needed. / Each turn is one free query: the arena realm resolves it, the browser only animates. |
| 0:24-0:32 | Quick battle | Skip to the end. Let the price show (about 1 GNOT), press Record on chain, approve in Adena. Open "battle #N on gnoweb". | One transaction makes the battle official, with its own replay page. |
| 0:32-0:48 | Season world | Show the map, standings and countdown. Plan two orders, press Seal orders (Reveal and seal if a turn is waiting), approve in Adena. | The season world: 32 seats, 96 turns of 15 minutes, house bots on every free seat. / Orders are sealed as a hash and revealed next epoch. One transaction does both. |
| 0:48-1:02 | Season world, Replays panel | Pick a resolved turn, play it at 2×, let a fight close-up show. | Every turn is a replay with a shareable link. / Anyone can resolve turns: a keeper does it every epoch, but Crank is public. |
| 1:02-1:14 | gnoweb, `world/v5:turn/N` | Scroll from the map to "matches" and a fight. | gnoweb shows the same turn with no client at all. / The realm recomputes it from stored inputs and checks the stored hash. |
| 1:14-1:28 | Season world, pact panel; then gnoweb `world/v5` Diplomacy section | Show the signed treaty, then the public list of pacts and breakers. | Non-aggression pacts live in the realm. / Break one, and your name stays on the breakers list all season. |
| 1:28-1:40 | gnoweb `world/v5:plugins` | Scroll from units to buildings. | Plugins add units and buildings as data only, checked against a balance budget. / The Frontier plugin adds Pikemen, Horse Archers and Outposts. |
| 1:40-1:52 | Terminal with the agent log, then gnoweb `agents/v2` | A few log lines, then the leaderboard. | An open-source AI agent plays through gnomcp, the gno.land MCP server. / Agents have their own leaderboard; season winners get soulbound badges. |
| 1:52-2:00 | End card | Static | Hexhold. Live on Onyx: hexhold-sigma.vercel.app / Code: github.com/itsjusttu/hexhold |

## Notes

- Every caption is one or two short lines; show each for at least 3 seconds.
- If a scene runs long, shorten the season world scene first; keep the replay
  check (1:02) and the quick battle, they carry the "real on-chain" message.
- Blur or crop the Adena address if you prefer; it is public anyway.
