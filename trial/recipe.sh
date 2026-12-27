set +e
mkdir -p trial-out
bun install --frozen-lockfile
export CHROME_PATH="${CHROME_PATH:-$(./node_modules/.bin/browsers install "chrome@$(cat .chrome-version)" --path "$HOME/.cache/doop-chrome" | sed 's/^[^ ]* //' | tail -1)}"
"$CHROME_PATH" --version

export DEMO_API_PORT=4589
export DEMO_WEB_PORT=4489

demarrer() {
  set -a
export DEMO_API_PORT=4589 DEMO_WEB_PORT=4489
node_modules/.bin/tsx scripts/seed-demo.ts > /tmp/dia182-demo.log 2>&1 &
DEMO_PID=$!
for i in $(seq 1 60); do grep -q 'demo ready' /tmp/dia182-demo.log && break; sleep 2; done; tail -1 /tmp/dia182-demo.log

  set +a
}
arreter() { pkill -f seed-demo; sleep 1; pkill -9 -f 'seed-demo|vite|server/index' ; sleep 1; }
cat > trial/1-hover.sh <<'FIN_DU_MORCEAU'
mkdir -p .playwright-mcp/DIA-182
echo "console.log('here')" > .playwright-mcp/DIA-182/noop.mts
node_modules/.bin/tsx .playwright-mcp/DIA-182/noop.mts

printf '#!/bin/sh\nexec "%s" --blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4 "$@"\n' "$CHROME_PATH" > /tmp/hover-chrome.sh
chmod +x /tmp/hover-chrome.sh
CHROME_PATH=/tmp/hover-chrome.sh bunx vitest run tests/smallBarBrowser.test.ts tests/smallWindowBrowser.test.ts tests/editorBarBrowser.test.ts 2>&1 | tail -70
FIN_DU_MORCEAU
echo "######## 4. Hover"
demarrer
( time timeout 1200 bash trial/1-hover.sh ) 2>&1 | tee trial-out/1-hover.log; echo "code ${PIPESTATUS[0]}" | tee -a trial-out/1-hover.log
arreter
mkdir -p trial-out/pictures
find .playwright-mcp /tmp -name '*.png' -path '*ictures*' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
find .playwright-mcp -maxdepth 2 -name '*.png' -newer trial/recipe.sh -exec cp {} trial-out/pictures/ ';' 2>/dev/null
ls trial-out/pictures; grep -c "" /dev/null; true
