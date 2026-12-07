// Summarises simulated seasons: is the winner decided early, and how far ahead
// of everyone else do they end?
import { readFileSync } from 'node:fs';

const games = process.argv.slice(2).map((file) => {
  const text = readFileSync(file, 'utf8').split('// Output:')[1];
  const checkpoints = new Map(
    [...text.matchAll(/at (\d+) crown (\d+) :(.*)/g)].map(([, epoch, , rest]) => {
      const players = rest.trim().split(' ').map((p) => p.split('/').map(Number));
      return [+epoch, { tiles: players.map((p) => p[0]), score: players.map((p) => p[1]) }];
    }),
  );
  const [, winner, changes] = text.match(/end leader (\d+) changes (\d+)/).map(Number);
  return { checkpoints, winner, changes };
});

const sum = (a) => a.reduce((x, y) => x + y, 0);
const mean = (f) => sum(games.map(f)) / games.length;
const pct = (x) => `${Math.round(100 * x)}%`;
const leaderAt = (game, epoch) => {
  const { score } = game.checkpoints.get(epoch);
  return 1 + score.indexOf(Math.max(...score));
};
const wonAfterLeading = (epoch) => games.filter((g) => leaderAt(g, epoch) === g.winner).length;
// The 95% range of a share measured over this many games (Wilson interval).
const range = (wins) => {
  const n = games.length;
  const z = 1.96;
  const p = wins / n;
  const mid = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return `${pct(mid - half)}-${pct(mid + half)}`;
};
const share = (epoch, key) =>
  mean((g) => Math.max(...g.checkpoints.get(epoch)[key]) / sum(g.checkpoints.get(epoch)[key]));
const runnerUp = mean((g) => {
  const [first, second] = [...g.checkpoints.get(96).score].sort((a, b) => b - a);
  return second / first;
});

const line = (label, value) => console.log(`${label.padEnd(44)}${value}`);
line('seasons', games.length);
for (const epoch of [24, 48, 72]) {
  const wins = wonAfterLeading(epoch);
  line(`leader at epoch ${epoch} wins`, `${pct(wins / games.length)} (${wins}; 95% range ${range(wins)})`);
}
line('largest realm at the end, share of held land', pct(share(96, 'tiles')));
line('winner, share of all score', pct(share(96, 'score')));
line('second place score / winner score', pct(runnerUp));
line('lead changes per season after epoch 8', mean((g) => g.changes).toFixed(1));
