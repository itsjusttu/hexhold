#!/usr/bin/env bash
# Uploads one package to a gno chain, without its test files (they cost gas).
# gnokey asks for the key password itself; this script never reads key material.
#
#   scripts/deploy.sh <package dir> <key name> <gas wanted> [--simulate]
#
# Example: scripts/deploy.sh gno/p/engine hexhold-deployer 60000000
#
# Defaults to the Onyx testnet; override with REMOTE and CHAIN_ID.
set -euo pipefail

if [ $# -lt 3 ]; then
  sed -n '2,10p' "$0" >&2
  exit 2
fi
dir=$1 key=$2 gas=$3 mode=${4:-}
remote=${REMOTE:-https://rpc.onyx.testnets.gno.land:443}
chain=${CHAIN_ID:-onyx-1}

pkgpath=$(sed -nE 's/^module = "(.*)"/\1/p' "$dir/gnomod.toml")
[ -n "$pkgpath" ] || { echo "no module line in $dir/gnomod.toml" >&2; exit 1; }

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp "$dir/gnomod.toml" "$stage/"
for f in "$dir"/*.gno; do
  case $f in
    *_test.gno | *_filetest.gno) ;;
    *) cp "$f" "$stage/" ;;
  esac
done

# Gas price is 1 ugnot per 1000 gas; pay 20% over it.
fee=$((gas * 12 / 10000))ugnot
send=(-broadcast)
[ "$mode" = "--simulate" ] && send=(-broadcast -simulate only)

echo "addpkg $pkgpath -> $chain (gas $gas, fee $fee)"
gnokey maketx addpkg \
  -pkgpath "$pkgpath" -pkgdir "$stage" \
  -gas-wanted "$gas" -gas-fee "$fee" -max-deposit 20000000ugnot \
  "${send[@]}" -chainid "$chain" -remote "$remote" \
  "$key"
