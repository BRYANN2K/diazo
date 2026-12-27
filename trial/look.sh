#!/bin/bash
# The demo of this commit, then the same three moments of the editor in the two themes.
set -e
mkdir -p trial-out
bun install --frozen-lockfile > /dev/null
CHROME_PATH="$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)"
export CHROME_PATH DEMO_API_PORT=4600 DEMO_WEB_PORT=4500
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/demo.log 2>&1 &
for i in $(seq 1 90); do grep -q 'demo ready' /tmp/demo.log && break; sleep 2; done
tail -1 /tmp/demo.log
cp trial/look.mts scripts/look-trial.mts
node_modules/.bin/tsx scripts/look-trial.mts
