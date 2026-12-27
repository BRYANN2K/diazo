#!/usr/bin/env bash
# Throwaway. TIMES=8 by default: 8 times the three tests, before and after.
TIMES=${TIMES:-8}; WORKERS=${WORKERS:-6}; LOGS=$(mktemp -d); busy=()
CORES=$(getconf _NPROCESSORS_ONLN); BUSY=${BUSY:-$((2 * CORES))}
clean() { sed 's/\x1b\[[0-9;]*m//g' "$1"; }
finish() { for pid in "${busy[@]}"; do kill "$pid"; wait "$pid"; done 2>/dev/null; rm -f tests/oldDrawingPage.ts tests/oldDrags.test.ts; }
trap finish EXIT
git show 70569dab:tests/drawingPage.ts > tests/oldDrawingPage.ts
git show 70569dab:tests/drawingReorderBrowser.test.ts | sed "s#'./drawingPage'#'./oldDrawingPage'#" > tests/oldDrags.test.ts
for ((i = 0; i < BUSY; i++)); do node -e 'setTimeout(() => process.exit(), 600000); (function spin() { const end = Date.now() + 50; while (Date.now() < end); setImmediate(spin) })()' & busy+=($!); done
play() { # <before or after> <file>
  FILES=$2 TIMES=$TIMES DOOP_TEST_CPU_THROTTLE=6 node_modules/.bin/vitest run --config .playwright-mcp/DIA-22/repeat.config.ts --maxWorkers="$WORKERS" -t 'keeps fast layer drags' > "$LOGS/$1" 2>&1; code=$?
  echo "$1:$(clean "$LOGS/$1" | grep -E '^ *Tests ' | sed 's/  */ /g')"
  clean "$LOGS/$1" | grep -E '^[A-Za-z]*Error: ' | sort | uniq -c
  return $code
}
play before tests/oldDrags.test.ts
play after tests/drawingReorderBrowser.test.ts && echo 'ok  after' || { echo 'NO  after'; exit 1; }
