set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4496
export DEMO_WEB_PORT=4396

demarrer() {
  set -a
export DEMO_API_PORT=4496 DEMO_WEB_PORT=4396
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia156-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia156-demo.log && break; sleep 2; done; tail -1 /tmp/dia156-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-essai.sh <<'FIN_DU_MORCEAU'
node_modules/.bin/tsx .playwright-mcp/DIA-156/skippy-temps.mts
FIN_DU_MORCEAU
echo "######## 9. Essai"
demarrer
( time timeout 1200 bash trial/1-essai.sh ) 2>&1 | tee trial-out/1-essai.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-essai.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
