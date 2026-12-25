// Pure grouping: which words the highlight covers, and how to step by sentence.
import type { WordInfo } from "./words.ts";

export type Mode = "line" | "words" | "phrase" | "sentence";
export const MODES: Mode[] = ["line", "words", "phrase", "sentence"];

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface UnitOptions {
  /** How many words, in "words" mode (1 to 3). */
  count: number;
  /** A phrase never runs longer than this. */
  maxPhrase: number;
  /** Last word of the line that word `i` starts (inclusive). */
  lineEnd: (i: number) => number;
  /** A line with more words than this is taken in even parts. 0: never. */
  maxLine: number;
}

/** First word of the sentence that contains word `i`. */
export function sentenceStart(words: WordInfo[], i: number): number {
  let k = Math.min(Math.max(i, 0), words.length - 1);
  while (k > 0 && !words[k - 1].sentenceEnd) k--;
  return Math.max(k, 0);
}

/** Last word of the sentence that contains word `i`. */
export function sentenceEnd(words: WordInfo[], i: number): number {
  let k = Math.max(i, 0);
  while (k < words.length - 1 && !words[k].sentenceEnd) k++;
  return Math.min(k, words.length - 1);
}

/** Where "back one sentence" goes. Past the first couple of words it replays this sentence; at the start it goes to the one before. */
export function backSentence(words: WordInfo[], i: number): number {
  if (!words.length) return 0;
  const s = sentenceStart(words, i);
  if (i - s > 2 || s === 0) return s;
  return sentenceStart(words, s - 1);
}

/** Where "forward one sentence" goes: the start of the next sentence, or the last word. */
export function forwardSentence(words: WordInfo[], i: number): number {
  if (!words.length) return 0;
  return Math.min(sentenceEnd(words, i) + 1, words.length - 1);
}

/**
 * Where to stop in a line that is too long to take in at once. The rest of the line is shared out evenly (18 words with a
 * limit of 12 become 9 and 9, not 12 and 6), and a comma close to the cut is a better place than the cut itself.
 */
export function partOfLine(words: WordInfo[], i: number, end: number, max: number): number {
  const count = end - i + 1;
  if (max <= 0 || count <= max) return end;
  const cut = i + Math.ceil(count / Math.ceil(count / max)) - 1;
  for (const k of [cut, cut - 1, cut + 1, cut - 2, cut + 2]) {
    if (k > i && k < end && k - i < max && words[k].clauseEnd) return k;
  }
  return cut;
}

/** Last word (inclusive) of the unit that starts at word `i`. */
export function unitEnd(words: WordInfo[], i: number, mode: Mode, o: UnitOptions): number {
  const last = words.length - 1;
  if (i >= last) return Math.max(last, 0);
  if (words[i].kind === "object") return i;
  switch (mode) {
    case "sentence":
      return sentenceEnd(words, i);
    case "phrase": {
      let k = i;
      const limit = Math.min(last, i + Math.max(1, o.maxPhrase) - 1);
      while (k < limit && !words[k].clauseEnd) k++;
      return k;
    }
    case "words": {
      let k = i;
      const limit = Math.min(last, i + Math.max(1, Math.min(3, o.count)) - 1);
      while (k < limit && !words[k].blockEnd && words[k + 1].kind !== "object") k++;
      return k;
    }
    case "line":
    default: {
      const end = o.lineEnd(i);
      return partOfLine(words, i, Math.min(Math.max(end, i), last), o.maxLine);
    }
  }
}

/** Do two word rectangles sit on the same line of text? They share more than half of the shorter height. */
export function sameLine(a: Rect, b: Rect): boolean {
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  const shorter = Math.min(a.bottom - a.top, b.bottom - b.top);
  return shorter > 0 && overlap > shorter * 0.5;
}

/** A big first letter (a drop cap) is as tall as two or three lines: the line it begins is the one the next word is on. */
function dropCap(first: Rect, next: Rect): boolean {
  return first.bottom - first.top > 2 * (next.bottom - next.top) && next.bottom > next.top;
}

const join = (a: Rect, b: Rect): Rect => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) });
const beside = (cap: Rect, line: Rect): Rect => ({ left: Math.min(cap.left, line.left), top: line.top, right: Math.max(cap.right, line.right), bottom: line.bottom });

/**
 * One rectangle for a word from the pieces it is drawn in. A word broken over two lines (or pages) counts where it
 * begins; a big first letter does not make its word taller than the line.
 */
export function wordRect(pieces: Rect[]): Rect {
  const drawn = pieces.filter((p) => p.right > p.left && p.bottom > p.top);
  if (!drawn.length) return pieces[0] ?? { left: 0, top: 0, right: 0, bottom: 0 };
  let word = drawn[0];
  for (const p of drawn.slice(1)) {
    if (!sameLine(word, p) || p.right < word.left - 1) continue;
    word = word === drawn[0] && dropCap(word, p) ? beside(word, p) : join(word, p);
  }
  return word;
}

/** Last word of the line that word `i` starts: it stops at a new block, a picture, or the first word on a lower line. */
export function lineEndIndex(words: WordInfo[], i: number, rectOf: (k: number) => Rect): number {
  const last = words.length - 1;
  if (i >= last || words[i].kind === "object") return i;
  let k = i;
  let band = rectOf(i);
  while (k < last) {
    const next = words[k + 1];
    if (next.blockStart || next.kind === "object") break;
    const r = rectOf(k + 1);
    if (!sameLine(band, r)) break;
    band = k === i && dropCap(band, r) ? beside(band, r) : join(band, r);
    k++;
  }
  return k;
}

/** Join word rectangles into one rectangle per line, in order. */
export function lineBoxes(rects: Rect[]): Rect[] {
  const out: Rect[] = [];
  let band: Rect | null = null;
  let count = 0;
  for (const r of rects) {
    if (band && sameLine(band, r)) {
      band = count === 1 && dropCap(band, r) ? beside(band, r) : join(band, r);
      count++;
      out[out.length - 1] = band;
    } else {
      band = { ...r };
      count = 1;
      out.push(band);
    }
  }
  return out;
}

/** The scroll position that puts `top` at `anchor` (0 to 1) of the view height, kept inside the page. */
export function scrollTarget(top: number, viewHeight: number, anchor: number, maxScroll: number): number {
  const target = top - viewHeight * Math.min(1, Math.max(0, anchor));
  return Math.min(Math.max(0, maxScroll), Math.max(0, Math.round(target)));
}

/** Index of the first word whose bottom is below `y` (words are in reading order, so tops only grow). Binary search. */
export function firstWordBelow(count: number, bottomOf: (k: number) => number, y: number): number {
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bottomOf(mid) > y) hi = mid;
    else lo = mid + 1;
  }
  return Math.min(lo, Math.max(0, count - 1));
}
