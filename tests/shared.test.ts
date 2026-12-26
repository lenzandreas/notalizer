import { expect, it } from 'vitest'
import { isAudio } from '../src/io/files'
import { linkIn } from '../src/ui/shared'

it('finds the YouTube link in what other apps share', () => {
  expect(linkIn('Watch "A song" https://youtu.be/abcdefghijk?si=x1')).toBe('https://youtu.be/abcdefghijk?si=x1')
  expect(linkIn('https://www.youtube.com/watch?v=abcdefghijk&feature=share')).toBeDefined()
  expect(linkIn('https://example.com/abcdefghijk hello')).toBeUndefined()
})
it('screen recordings are songs, scores are not', () => {
  expect(isAudio(new File([''], 'screen-2026.mp4'))).toBe(true)
  expect(isAudio(new File([''], 'x.mov', { type: 'video/quicktime' }))).toBe(true)
  expect(isAudio(new File([''], 'x.mid', { type: 'audio/midi' }))).toBe(false)
  expect(isAudio(new File([''], 'x.musicxml'))).toBe(false)
})
