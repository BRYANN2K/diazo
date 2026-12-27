import { chordHint, firstChord } from '../../lib/actions/chords'
import { ACTIONS } from '../../lib/actions/registry'
import { useT } from '../../lib/i18n'
import { Tag } from '../ui/tag'

/** The key that asks about what is picked, as this system writes it. */
export function askKey(): string | undefined {
  /* read here, not as the module loads: the list of the actions loads the panels that load this */
  const chord = firstChord(ACTIONS.find(({ id }) => id === 'ask-beside')!.keys)
  return chord ? chordHint(chord) : undefined
}

/** What a button that asks says, in the bar and over what is picked: the word, and its
 *  key on yellow. */
export function AskWords() {
  const t = useT()
  const key = askKey()
  return (
    <>
      {t('editor.ask')}
      {key && (
        <Tag tone="you" aria-hidden>
          {key}
        </Tag>
      )}
    </>
  )
}
