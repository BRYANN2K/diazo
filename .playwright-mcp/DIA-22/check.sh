#!/usr/bin/env bash
# Throwaway. Prints ok or NO for each line.
TIMES=${TIMES:-2}; WORKERS=${WORKERS:-2}; LOGS=$(mktemp -d); bad=0
say() { if [ "$1" = yes ]; then echo "ok  $2"; else echo "NO  $2"; bad=1; fi; }
clean() { sed 's/\x1b\[[0-9;]*m//g' "$1"; }
last() { clean "$1" | grep -E '^ *Tests ' | sed 's/  */ /g'; }
play() { # <log> <files> <names> <how many times slower>
  FILES=$2 TIMES=$TIMES DOOP_TEST_CPU_THROTTLE=$4 node_modules/.bin/vitest run --config .playwright-mcp/DIA-22/repeat.config.ts --maxWorkers="$WORKERS" -t "$3" > "$LOGS/$1" 2>&1
}
green() { # <what> <files> <names> <how many times slower>
  play green "$2" "$3" "${4:-1}" && r=yes || r=no
  clean "$LOGS/green" | grep -qE 'Tests .*[0-9]+ passed' || r=no
  say $r "$1:$(last "$LOGS/green")"
  [ $r = yes ] || clean "$LOGS/green" | grep -E '^ *(FAIL|AssertionError|[A-Za-z]*Error:)' | sort | uniq -c | head -20
}
green elementPanelBrowser tests/elementPanelBrowser.test.ts 'scrubs live in both directions' 4
green drawingGeometryBrowser tests/drawingGeometryBrowser.test.ts 'handles a drag that ends before' 6
green drawingReorderBrowser tests/drawingReorderBrowser.test.ts 'keeps fast layer drags' 6
green drawingShapesBrowser tests/drawingShapesBrowser.test.ts 'bolds a picked text' 4
green framePreviewsBrowser tests/framePreviewsBrowser.test.ts 'zooming back out asks for nothing' 4
green frameEdgeBrowser tests/frameEdgeBrowser.test.ts 'is one dashed pixel' 2
green 'findSnapshot, syncCss, textSelection' tests/findSnapshotBrowser.test.ts,tests/syncCssBrowser.test.ts,tests/textSelectionBrowser.test.ts '.' 10
LIBS=tests/librarySearch.test.ts,tests/libraryScale.test.ts; NAMES='within budget|budgets at 10,000'
green 'the budgets of the libraries' $LIBS "$NAMES"
SLOW_SEARCH=1 play slow $LIBS "$NAMES" 1
over=$(clean "$LOGS/slow" | grep -cE '^AssertionError: login: expected [0-9.]+ to be less than 15')
[ "$over" = $((2 * TIMES)) ] && r=yes || r=no
say $r "a search ten times slower is refused: $over times of $((2 * TIMES))"
green 'the ten listeners' tests/usageCapture.test.ts,tests/anthropicTurn.test.ts,tests/appleSignIn.test.ts,tests/linearAgent.test.ts,tests/desktopConnect.test.ts,tests/slackAgent.test.ts,tests/linearMcp.test.ts,tests/linearIntegration.test.ts,tests/slackIntegration.test.ts,tests/oidcAccountLinking.test.ts '.'
[ $bad = 0 ] && echo 'all right' || echo 'something is wrong'
exit $bad
