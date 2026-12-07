#!/usr/bin/env bash
# Tests, lints and format-checks every Gno package.
#
# Each package is tested in its own process. In one process, a package that an
# earlier one imported is already loaded, which changes the gas that its pinned
# gas filetests measure.
set -euo pipefail

cd "$(dirname "$0")/../gno"
for mod in */*/gnomod.toml; do
  gno test "./$(dirname "$mod")"
done
gno lint ./...
gno fmt -diff ./...
