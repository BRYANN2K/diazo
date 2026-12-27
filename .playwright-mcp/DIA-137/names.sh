#!/bin/sh
# Every name that the files taken out gave, looked for in the whole project (tracked files that exist).
for name in \
  NoteColumns noteColumns use-note-camera useNoteCamera NoteCamera NoteCameraSource FrameNoteCounts NoteCountList noteCountWords \
  noteCounts NoteCounts NoteKind countNotes useNoteCounts layoutNotes frameSpan NotePlace PlacedMark NoteFrame ColumnNote NoteLayoutInput \
  NOTE_WIDTH NOTE_EDGE NOTE_GAP NOTE_RISE NOTE_BESIDE NOTE_HEIGHT NOTE_SLACK \
  noKeep noIdea countFix countKeep countIdea countDrawing \
  on-review \
  data-note-column data-mark-note data-note-count data-frame-note-counts ReviewNotes.stories 'Editor/Review notes'
do
  found=$(git ls-files | while read -r f; do [ -f "$f" ] && printf '%s\0' "$f"; done | xargs -0 grep -lwF -- "$name" 2>/dev/null | tr '\n' ' ')
  if [ -z "$found" ]; then echo "ok  $name: nowhere"; else echo "NO  $name: $found"; bad=1; fi
done
exit ${bad:-0}
