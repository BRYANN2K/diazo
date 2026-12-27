set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4554
export DEMO_WEB_PORT=4454

demarrer() {
  set -a
export DEMO_API_PORT=4554 DEMO_WEB_PORT=4454
bunx tsx scripts/seed-demo.ts > /tmp/demo.log 2>&1 &
for i in $(seq 1 90); do grep -q 'demo ready' /tmp/demo.log && break; sleep 2; done; tail -1 /tmp/demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-in-the-running-app.sh <<'FIN_DU_MORCEAU'
export DEMO_WEB_PORT=4454   # and CHROME_PATH, as in section 1
bunx tsx .playwright-mcp/DIA-154/check.mts
bunx tsx .playwright-mcp/DIA-154/doors.mts   # the last part of this page, saved the same way
FIN_DU_MORCEAU
echo "######## 3. In the running app"
demarrer
( time timeout 1200 bash trial/1-in-the-running-app.sh ) 2>&1 | tee trial-out/1-in-the-running-app.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-in-the-running-app.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
