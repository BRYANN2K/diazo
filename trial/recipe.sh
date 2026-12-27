set +e
mkdir -p trial-out/pictures
bun install --frozen-lockfile
export CHROME_PATH="$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)"
"$CHROME_PATH" --version
DEMO_API_PORT=4491 DEMO_WEB_PORT=4391 node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/demo.log 2>&1 &
for i in $(seq 1 90); do grep -q 'demo ready' /tmp/demo.log && break; sleep 2; done; tail -1 /tmp/demo.log
( time SHOT=trial-out/pictures timeout 1500 node_modules/.bin/tsx trial/look.mts ) 2>&1 | tee trial-out/look.log
echo "code ${PIPESTATUS[0]}" | tee -a trial-out/look.log
