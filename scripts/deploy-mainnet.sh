#!/usr/bin/env bash
# Deploys every Hexhold package to gno.land mainnet (gnoland-1), in dependency
# order, from the same key that deployed them on Onyx. Packages that are already
# live are skipped, so the script can be run again after a failure.
#
#   bash scripts/deploy-mainnet.sh [key name]      (default: hexhold-deployer)
#
# It asks for the key password once and hands it to gnokey on stdin; nothing is
# written to disk. Each package waits until the approver has enabled it before
# the next one goes up, because later packages import earlier ones.
set -euo pipefail
cd "$(dirname "$0")/.."

key=${1:-hexhold-deployer}
remote=https://rpc.gno.land:443
chain=gnoland-1

# dir  gas-wanted
packages=(
  "gno/p/engine 100000000"
  "gno/p/commit 40000000"
  "gno/p/bot 40000000"
  "gno/p/view 50000000"
  "gno/p/pages 60000000"
  "gno/r/arena 60000000"
  "gno/r/world 100000000"
  "gno/r/frontier 30000000"
  "gno/r/agents 30000000"
  "gno/r/badges721 40000000"
)

status() {
  gnokey query vm/qpkgmeta_json -data "$1" -remote "$remote" 2>/dev/null |
    grep -o '"status":"[a-z]*"' | head -1 | cut -d'"' -f4
}

addr=$(gnokey list | grep -E "^[0-9]+\. $key " | grep -o 'g1[a-z0-9]*' | head -1)
echo "key $key = $addr"
gnokey query "bank/balances/$addr" -remote "$remote" | sed -n 's/^data: /mainnet balance: /p'

read -rsp "Password for $key: " pw
echo

for entry in "${packages[@]}"; do
  read -r dir gas <<<"$entry"
  path=$(sed -nE 's/^module = "(.*)"/\1/p' "$dir/gnomod.toml")
  st=$(status "$path")
  if [ "$st" = live ]; then
    echo "live    $path"
    continue
  fi
  if [ "$st" != inert ]; then
    stage=$(mktemp -d)
    cp "$dir/gnomod.toml" "$stage/"
    for f in "$dir"/*.gno; do
      case $f in *_test.gno | *_filetest.gno) ;; *) cp "$f" "$stage/" ;; esac
    done
    echo "deploy  $path (gas $gas)"
    printf '%s\n' "$pw" | gnokey maketx addpkg \
      -pkgpath "$path" -pkgdir "$stage" \
      -gas-wanted "$gas" -gas-fee "$((gas * 12 / 10000))ugnot" -max-deposit 20000000ugnot \
      -broadcast -chainid "$chain" -remote "$remote" \
      -insecure-password-stdin "$key"
    rm -rf "$stage"
  fi
  echo -n "waiting for the approver to enable it"
  for _ in $(seq 1 90); do
    [ "$(status "$path")" = live ] && break
    echo -n .
    sleep 10
  done
  echo
  if [ "$(status "$path")" != live ]; then
    echo "still not live after 15 minutes: $path"
    gnokey query vm/qpkgmeta_json -data "$path" -remote "$remote"
    exit 1
  fi
  echo "live    $path"
done

echo
echo "All packages are live on mainnet:"
echo "  https://gno.land/r/$addr/hexhold/arena/v3"
echo "  https://gno.land/r/$addr/hexhold/world/v5"
