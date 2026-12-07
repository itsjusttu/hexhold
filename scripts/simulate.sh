#!/usr/bin/env bash
# Plays whole seasons with scripted players and reports how often the player
# ahead at mid-season goes on to win. Needs gno and node.
#
#   scripts/simulate.sh <freeHexes> <upkeep> [seasons]
#
# Upkeep 0 plays without the catch-up rule. SHIELD sets the newcomer shield in
# epochs (default 6, 0 for none) and JOBS how many seasons run at once.
set -euo pipefail

usage="usage: simulate.sh <freeHexes> <upkeep> [seasons]"
free=${1:?$usage}
upkeep=${2:?$usage}
seasons=${3:-30}
shield=${SHIELD:-6}
jobs=${JOBS:-4}

root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# gno runs the files of one package one by one, so each job gets its own copy
# of the workspace.
for job in $(seq 0 $((jobs - 1))); do
  cp -r "$root/gno" "$work/$job"
  mkdir -p "$work/$job/p/bot/filetests"
done
for n in $(seq 1 "$seasons"); do
  sed -e "s/@SEED@/s$n/" -e "s/@FREE@/$free/" -e "s/@UPKEEP@/$upkeep/" -e "s/@SHIELD@/$shield/" \
    "$root/scripts/sim/season.gno.tmpl" >"$work/$((n % jobs))/p/bot/filetests/z_sim_s${n}_filetest.gno"
done

pids=()
for job in $(seq 0 $((jobs - 1))); do
  (cd "$work/$job/p/bot" && gno test -update-golden-tests . >"$work/$job.log" 2>&1) &
  pids+=($!)
done
for job in "${!pids[@]}"; do
  wait "${pids[$job]}" || { cat "$work/$job.log" >&2; exit 1; }
done
node "$root/scripts/sim/report.mjs" "$work"/*/p/bot/filetests/z_sim_*_filetest.gno
