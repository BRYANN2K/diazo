#!/bin/bash
# Throwaway. The demo, the page between, then the app. For a Mac of GitHub only: it writes the app's own settings.
set -u
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "only on a runner of GitHub"; exit 1; }
export OUT="$PWD/trial-out" DEMO_API_PORT=4410 DEMO_WEB_PORT=4310 PROXY_PORT=4390
mkdir -p "$OUT"
sw_vers; node --version; system_profiler SPDisplaysDataType | grep -i resolution
node_modules/.bin/tsx scripts/seed-demo.ts > "$OUT/demo.log" 2>&1 &
for _ in $(seq 1 150); do grep -q 'demo ready' "$OUT/demo.log" && break; sleep 1; done
grep 'demo ready' "$OUT/demo.log" || { tail -40 "$OUT/demo.log"; exit 1; }
node trial/proxy.mjs > "$OUT/proxy.log" 2>&1 &
for _ in $(seq 1 30); do grep -q 'proxy ready' "$OUT/proxy.log" && break; sleep 1; done
cat "$OUT/proxy.log"; grep -q 'proxy ready' "$OUT/proxy.log" || exit 1
mkdir -p "$HOME/Library/Application Support/dev.bryann2k.diazo"
printf '{"url":"http://localhost:4390"}' > "$HOME/Library/Application Support/dev.bryann2k.diazo/server.json"
# the app is stopped by force between two steps: macOS must not ask about its windows at the next start
defaults write dev.bryann2k.diazo ApplePersistenceIgnoreState -bool YES
node trial/play.mjs; code=$?
echo "--- what the app wrote"; tail -n 15 "$OUT"/app-*.log
exit $code
