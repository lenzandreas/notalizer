import { expect, it } from 'vitest'
import { caretIn, fieldText, typedIn } from '../src/ui/panels/LyricsPanel'

it('keeps the caret behind the same letters', () => {
  const at = (text: string, now: string) => caretIn(text.replace('|', ''), text.indexOf('|'), now)
  const show = (text: string, now: string) => `${now.slice(0, at(text, now))}|${now.slice(at(text, now))}`
  expect(show('Amaz|ing grace', 'A-ma-zing _ grace')).toBe('A-ma-z|ing _ grace')
  expect(show('Amazing |grace', 'A-ma-zing _ grace')).toBe('A-ma-zing |_ grace')
  expect(show('sound,\n|', 'sound,\n')).toBe('sound,\n|')
  expect(show('sound,|\nThat', '_ sound,\nThat')).toBe('_ sound,|\nThat')
})
it('shows finished lines as the notes have them, and remembers what was typed', () => {
  const shown = fieldText('Amazing grace\nwonder', 'A-ma-zing _ grace\nwon-der', 1)
  expect(shown).toBe('A-ma-zing _ grace\nwonder')
  expect(typedIn(`${shown}ful`, shown, 'Amazing grace\nwonder')).toBe('Amazing grace\nwonderful')
  expect(typedIn('A-ma-zing _ gr\nwonder', shown, 'Amazing grace\nwonder')).toBe('A-ma-zing _ gr\nwonder')
})
