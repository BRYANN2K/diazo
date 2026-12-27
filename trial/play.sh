#!/usr/bin/env bash
# This folder is trial/ at the root of the repository; from there: bash trial/play.sh. The table also goes to $OUT/result.md.
# before/ holds the test files as they are on fix/newest-run-state (85307d35); after is what is in tests/.
HERE=$(cd "$(dirname "$0")" && pwd); OUT=${OUT:-trial-out}; mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd)
ALL='usageCapture anthropicTurn linearAgent desktopConnect slackAgent linearMcp linearIntegration slackIntegration oidcAccountLinking appleSignIn'
# these call "localhost", which a Mac reads as ::1 first
LOCAL='linearAgent desktopConnect slackAgent linearMcp linearIntegration slackIntegration oidcAccountLinking appleSignIn'
clean() { rm -f tests/strangerBefore4-*.test.ts tests/strangerBefore6-*.test.ts; }
trap clean EXIT
for n in $ALL; do cp "$HERE/before/$n.test.ts" "tests/strangerBefore4-$n.test.ts"; done
for n in $LOCAL; do cp "$HERE/before/$n.test.ts" "tests/strangerBefore6-$n.test.ts"; done
rm -f "$OUT"/run.* "$OUT"/*.stranger "$OUT/result.md"
echo "$(uname -sm), node $(node -v), localhost is $(node -e "require('dns').lookup('localhost',{all:true},(e,a)=>process.stdout.write(a.map(x=>x.address).join(', ')))")"
# three projects of one run (config.ts): before with 127.0.0.1, before with ::1, after with both
ALL=$ALL OUT=$OUT NODE_OPTIONS="--import file://$HERE/stranger.mjs" node_modules/.bin/vitest run --config trial/config.ts \
  --maxWorkers="${WORKERS:-3}" --reporter=json --outputFile="$OUT/run.json" > "$OUT/run.log" 2>&1
node "$HERE/table.mjs" "$OUT" "$ALL" "$LOCAL"; code=$?
[ -f "$OUT/run.json" ] || tail -30 "$OUT/run.log"
echo "$SECONDS s"
exit $code
