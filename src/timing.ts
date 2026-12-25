// Pure timing: how long the highlight stays on each word, from words per minute.
import type { WordInfo } from "./words.ts";

export interface Timing {
  wpm: number;
  /** Extra time, in "words": a pause of 1 lasts as long as one ordinary word. */
  commaPause: number;
  sentencePause: number;
  paragraphPause: number;
  headingPause: number;
  itemPause: number;
  /** Words longer than this many letters get a little extra time. */
  longWordFrom: number;
  longWordStep: number;
  longWordMax: number;
  numberBonus: number;
  /** A picture, equation or diagram: fixed seconds, not tied to the speed. */
  objectMs: number;
  /** Ramp-up: the first words after a start go slower. 0 words = off. */
  rampWords: number;
  rampStart: number;
}

export const DEFAULT_TIMING: Timing = {
  wpm: 300,
  commaPause: 0.5,
  sentencePause: 1.2,
  paragraphPause: 1.6,
  headingPause: 2.2,
  itemPause: 0.9,
  longWordFrom: 7,
  longWordStep: 0.07,
  longWordMax: 0.6,
  numberBonus: 0.25,
  objectMs: 2500,
  rampWords: 0,
  rampStart: 0.5,
};

export const MIN_WPM = 60;
export const MAX_WPM = 1500;

export function clampWpm(wpm: number): number {
  if (!Number.isFinite(wpm)) return DEFAULT_TIMING.wpm;
  return Math.min(MAX_WPM, Math.max(MIN_WPM, Math.round(wpm)));
}

/** How many ordinary words of time this word takes, without the pause after it. */
export function wordWeight(w: WordInfo, t: Timing): number {
  let weight = 1;
  if (w.len > t.longWordFrom) weight += Math.min(t.longWordMax, (w.len - t.longWordFrom) * t.longWordStep);
  if (w.kind === "number") weight += t.numberBonus;
  return weight;
}

/** The pause after a word, in ordinary words. The biggest applies; they do not add up. */
export function pauseAfter(w: WordInfo, t: Timing): number {
  let pause = 0;
  if (w.sentenceEnd) pause = t.sentencePause;
  else if (w.clauseEnd) pause = t.commaPause;
  if (w.blockEnd) {
    const block = w.block === "heading" ? t.headingPause : w.block === "item" || w.block === "cell" ? t.itemPause : t.paragraphPause;
    pause = Math.max(pause, block);
  }
  return pause;
}

/** Speed fraction after `since` words of a ramp-up (rampStart at the first word, 1 once the ramp is done). */
export function rampSpeed(since: number, t: Timing): number {
  if (t.rampWords <= 0) return 1;
  const k = Math.min(1, Math.max(0, since / t.rampWords));
  return t.rampStart + (1 - t.rampStart) * k;
}

/** Milliseconds the highlight stays on one word (with its pause). `since` counts words since the last start, for the ramp-up. */
export function wordMs(w: WordInfo, t: Timing, since = Infinity): number {
  if (w.kind === "object") return t.objectMs;
  const base = 60000 / clampWpm(t.wpm);
  return ((wordWeight(w, t) + pauseAfter(w, t)) * base) / rampSpeed(since, t);
}

/** Milliseconds for words first..last (inclusive). */
export function rangeMs(words: WordInfo[], first: number, last: number, t: Timing, since = Infinity): number {
  let ms = 0;
  for (let i = first; i <= last && i < words.length; i++) ms += wordMs(words[i], t, since === Infinity ? since : since + (i - first));
  return ms;
}

/** Minutes left to read from word `from` to the end at the current speed. */
export function minutesLeft(words: WordInfo[], from: number, t: Timing): number {
  return rangeMs(words, Math.max(0, from), words.length - 1, t) / 60000;
}
