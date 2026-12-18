#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TEST="$ROOT/examples/web/web-check.test.tsx"
trap 'rm -f "$TEST"' EXIT
cp "$ROOT/scripts/web-check.tsx" "$TEST"
cd "$ROOT/examples/web"
nsh test --target web web-check.test.tsx
