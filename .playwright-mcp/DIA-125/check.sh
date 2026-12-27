#!/usr/bin/env bash
# Throwaway. TIMES=50 by default; prints ok or NO for each line of "Done when".
TIMES=${TIMES:-50}; WORKERS=${WORKERS:-2}; HERE=.playwright-mcp/DIA-125; LOGS=$(mktemp -d); bad=0
say() { if [ "$1" = yes ]; then echo "ok  $2"; else echo "NO  $2"; bad=1; fi; }
# the browsers that puppeteer started and that are still open: one line each, tabs and helpers left out
open_browsers() { ps -A -ww -o pid=,args= | grep -- '--user-data-dir=[^ ]*puppeteer_dev' | grep -v -- ' --type=' | grep -v grep | awk '{print $1}' | sort; }
last() { sed 's/\x1b\[[0-9;]*m//g' "$1" | grep -E '^ *Tests ' | sed 's/  */ /g'; }

open_browsers > "$LOGS/before"
node_modules/.bin/vitest run --config $HERE/repeat.config.ts --maxWorkers=1 --reporter=verbose tests/harness.test.ts > "$LOGS/rig" 2>&1
for name in 'is waited for by a server that starts again on it' 'is not free when it is taken on 127.0.0.1 alone' 'leaves no browser open' 'takes the browser it had open with it'; do
  sed 's/\x1b\[[0-9;]*m//g' "$LOGS/rig" | grep -qE "✓ .*$name" && r=yes || r=no
  say $r "the rig: $name"
done
FILE=tests/runPipeline.test.ts node_modules/.bin/vitest run --config $HERE/repeat.config.ts --maxWorkers=1 > "$LOGS/crash" 2>&1 && r=yes || r=no
say $r "a file that kills its servers passes:$(last "$LOGS/crash")"
sleep 5
open_browsers > "$LOGS/after"
left=$(comm -13 "$LOGS/before" "$LOGS/after" | wc -l | tr -d ' ')
[ "$left" = 0 ] && r=yes || r=no
say $r "browsers it left open: $left"
for file in libraryTools libraryDuplicates librarySnapshot; do
  FILE=tests/$file.test.ts node_modules/.bin/vitest run --config $HERE/repeat.config.ts --maxWorkers=1 > "$LOGS/$file" 2>&1 && r=yes || r=no
  say $r "$file passes:$(last "$LOGS/$file")"
done
sleep 5
open_browsers > "$LOGS/after-libraries"
left=$(comm -13 "$LOGS/after" "$LOGS/after-libraries" | wc -l | tr -d ' ')
[ "$left" = 0 ] && r=yes || r=no
say $r "browsers the library files left open: $left"

fifty() { # <file> [-t name]
  local log="$LOGS/$(basename "$1")"
  FILE=$1 TIMES=$TIMES node_modules/.bin/vitest run --config $HERE/repeat.config.ts --maxWorkers=$WORKERS "${@:2}" > "$log" 2>&1 && r=yes || r=no
  say $r "$1, $TIMES times:$(last "$log")"
  [ $r = yes ] || sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -E '^ *(FAIL|AssertionError|Error:)' | sort | uniq -c | head -20
}
fifty tests/anthropicTurn.test.ts
fifty tests/githubApp.test.ts -t 'keeps the repos off the URL'
fifty tests/runReviewHttp.test.ts
fifty tests/librariesHttp.test.ts
[ $bad = 0 ] && echo 'all right' || echo 'something is wrong'
exit $bad
