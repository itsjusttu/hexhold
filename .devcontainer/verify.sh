#!/usr/bin/env bash
# Checks that the toolchain works: versions, a gno test and a gnodev node.
set -euo pipefail

go version
node --version
pnpm --version
claude --version
gno version
gnokey version
command -v gnodev

work=$(mktemp -d)
trap 'kill "${node_pid:-}" 2>/dev/null || true; rm -rf "$work"' EXIT

mkdir "$work/smoke"
cd "$work/smoke"
cat > gnomod.toml <<'EOF'
module = "gno.land/p/demo/smoke"
gno = "0.9"
EOF
cat > smoke.gno <<'EOF'
package smoke

func Add(a, b int) int { return a + b }
EOF
cat > smoke_test.gno <<'EOF'
package smoke

import "testing"

func TestAdd(t *testing.T) {
	if Add(2, 3) != 5 {
		t.Fatal("bad sum")
	}
}
EOF
gno test -v .

cd "$work"
gnodev >gnodev.log 2>&1 &
node_pid=$!
for _ in $(seq 60); do
  if curl -fs http://127.0.0.1:26657/status >/dev/null; then
    echo "toolchain OK"
    exit 0
  fi
  sleep 2
done
echo "gnodev did not start:" >&2
cat gnodev.log >&2
exit 1
