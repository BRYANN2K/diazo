/**
 * What a button writes for a person as their answer in a thread. The agents read it as it is
 * here, a screen shows it in the language of its reader (src/lib/failureWords.ts), and Memory
 * does not keep it: it says nothing by itself.
 */

/** "Do it another way", in the menu of a black pin. */
export const ANOTHER_WAY = 'Do it another way.'

/** "Two others", under the two ideas of an agent. */
export const TWO_OTHERS = 'Two others, please.'

const OF_BUTTONS: ReadonlySet<string> = new Set([ANOTHER_WAY, TWO_OTHERS])

export const isOfButton = (text: string): boolean => OF_BUTTONS.has(text.trim())
