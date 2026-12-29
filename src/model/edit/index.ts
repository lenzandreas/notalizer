/** Editing operations, by what they are about. They mutate the score they are given; callers wrap them in immer drafts. */
export { appendMeasures, insertMeasures, deleteMeasures, dropSpans, duplicateMeasures } from './bars'
export * from './clipboard'
export { transposeScore, setKey, addPart, removePart, changeInstrument, rewritten, rewrittenChord, reads } from './parts'
export { partKey, movePitch, setAlter, respell, setPitch, isContinuation, noteFrom, repitch, pitchForLetter, type Move } from './pitches'
export * from './rebar'
export * from './signs'
export { restsFor, tidyMeasure, replaceSpan, cleanTies, mendTies, cloneEvents, type Content } from './voice'
export * from './write'
