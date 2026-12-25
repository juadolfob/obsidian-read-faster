import { test } from "node:test";
import assert from "node:assert/strict";
import { backSentence, firstWordBelow, forwardSentence, lineBoxes, lineEndIndex, partOfLine, sameLine, scrollTarget, sentenceEnd, sentenceStart, unitEnd, wordRect } from "../src/units.ts";
import { describeRun, objectWord, tokenizeRun } from "../src/words.ts";
import type { WordInfo } from "../src/words.ts";
import type { Rect } from "../src/units.ts";

const text = "One two three. Four five, six seven eight nine ten eleven. Twelve";
const words = describeRun(tokenizeRun([text]), "paragraph");
const opts = { count: 2, maxPhrase: 4, maxLine: 0, lineEnd: (i: number) => i };

test("sentence start and end", () => {
  assert.equal(sentenceStart(words, 0), 0);
  assert.equal(sentenceStart(words, 2), 0);
  assert.equal(sentenceStart(words, 4), 3);
  assert.equal(sentenceStart(words, 9), 3);
  assert.equal(sentenceEnd(words, 3), 10);
  assert.equal(sentenceEnd(words, 11), 11);
  assert.equal(sentenceStart(words, 99), 11);
});

test("back one sentence: replay the current one, or go to the one before", () => {
  assert.equal(backSentence(words, 9), 3); // far into it: replay
  assert.equal(backSentence(words, 3), 0); // at the start: the one before
  assert.equal(backSentence(words, 4), 0); // just after the start: the one before
  assert.equal(backSentence(words, 1), 0);
  assert.equal(backSentence(words, 0), 0);
  assert.equal(backSentence([], 0), 0);
});

test("forward one sentence", () => {
  assert.equal(forwardSentence(words, 0), 3);
  assert.equal(forwardSentence(words, 5), 11);
  assert.equal(forwardSentence(words, 11), 11);
});

test("units: words, phrase, sentence", () => {
  assert.equal(unitEnd(words, 0, "words", { ...opts, count: 1 }), 0);
  assert.equal(unitEnd(words, 0, "words", { ...opts, count: 3 }), 2);
  assert.equal(unitEnd(words, 0, "words", { ...opts, count: 9 }), 2); // never more than 3
  assert.equal(unitEnd(words, 3, "phrase", opts), 4); // stops at the comma
  assert.equal(unitEnd(words, 5, "phrase", opts), 8); // or at the longest phrase
  assert.equal(unitEnd(words, 3, "sentence", opts), 10);
  assert.equal(unitEnd(words, 11, "sentence", opts), 11);
});

test("units: words mode does not cross into the next paragraph or onto a picture", () => {
  const two = [...describeRun(tokenizeRun(["a b"]), "paragraph"), ...describeRun(tokenizeRun(["c d"]), "paragraph")];
  assert.equal(unitEnd(two, 1, "words", { ...opts, count: 3 }), 1);
  const pic = [...describeRun(tokenizeRun(["a"]), "paragraph"), objectWord(), ...describeRun(tokenizeRun(["b"]), "paragraph")];
  assert.equal(unitEnd(pic, 0, "words", { ...opts, count: 3 }), 0);
  assert.equal(unitEnd(pic, 1, "line", { ...opts, lineEnd: () => 2 }), 1);
});

const box = (left: number, top: number, w = 40, h = 20): Rect => ({ left, top, right: left + w, bottom: top + h });

test("same line: shared height decides, not exact tops", () => {
  assert.equal(sameLine(box(0, 100), box(50, 102, 40, 18)), true);
  assert.equal(sameLine(box(0, 100), box(50, 125)), false);
  assert.equal(sameLine(box(0, 100), box(50, 112)), false); // under half shared
  assert.equal(sameLine(box(0, 100, 40, 0), box(50, 100)), false);
});

test("line end: stops at the first word on the next line and at a new block", () => {
  const w = describeRun(tokenizeRun(["a b c d e f"]), "paragraph");
  const rects = [box(0, 0), box(50, 0), box(100, 0), box(0, 30), box(50, 30), box(100, 30)];
  assert.equal(lineEndIndex(w, 0, (k) => rects[k]), 2);
  assert.equal(lineEndIndex(w, 1, (k) => rects[k]), 2);
  assert.equal(lineEndIndex(w, 3, (k) => rects[k]), 5);
  const split = [...describeRun(tokenizeRun(["a b"]), "heading"), ...describeRun(tokenizeRun(["c d"]), "paragraph")];
  const r2 = [box(0, 0), box(50, 0), box(100, 0), box(150, 0)]; // same visual line, different blocks
  assert.equal(lineEndIndex(split, 0, (k) => r2[k]), 1);
});

test("line boxes: one per line, with the full width", () => {
  const out = lineBoxes([box(10, 0), box(60, 1), box(0, 30), box(50, 30)]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { left: 10, top: 0, right: 100, bottom: 21 });
  assert.deepEqual(out[1], { left: 0, top: 30, right: 90, bottom: 50 });
  assert.deepEqual(lineBoxes([]), []);
});

test("scroll target keeps the highlight at a steady height and stays inside the page", () => {
  assert.equal(scrollTarget(1000, 800, 0.35, 5000), 720);
  assert.equal(scrollTarget(100, 800, 0.35, 5000), 0);
  assert.equal(scrollTarget(9000, 800, 0.35, 5000), 5000);
  assert.equal(scrollTarget(1000, 800, 7, 5000), 200); // anchor is clamped to 1
  assert.equal(scrollTarget(1000, 800, 0.35, -5), 0);
});

test("first word below a line", () => {
  const bottoms = [20, 20, 20, 50, 50, 80];
  assert.equal(firstWordBelow(6, (k) => bottoms[k], 0), 0);
  assert.equal(firstWordBelow(6, (k) => bottoms[k], 20), 3);
  assert.equal(firstWordBelow(6, (k) => bottoms[k], 60), 5);
  assert.equal(firstWordBelow(6, (k) => bottoms[k], 999), 5);
  assert.equal(firstWordBelow(0, () => 0, 5), 0);
});

const edges = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

test("wordRect: pieces on one line join, a word broken over two lines counts where it begins", () => {
  assert.deepEqual(wordRect([edges(10, 100, 30, 120), edges(30, 100, 60, 120)]), edges(10, 100, 60, 120));
  assert.deepEqual(wordRect([edges(500, 100, 560, 120), edges(10, 130, 40, 150)]), edges(500, 100, 560, 120));
  assert.deepEqual(wordRect([edges(0, 0, 0, 0), edges(10, 100, 30, 120)]), edges(10, 100, 30, 120));
  // broken over two columns: the end of the word is at the top of the next page
  assert.deepEqual(wordRect([edges(300, 900, 360, 920), edges(700, 20, 730, 40)]), edges(300, 900, 360, 920));
});

test("a big first letter does not swallow the lines beside it", () => {
  // "It was ..." with a three-line I; then line 2 and line 3 start to the right of it
  assert.deepEqual(wordRect([edges(0, 100, 30, 170), edges(32, 102, 50, 122)]), edges(0, 102, 50, 122));
  // a one-letter word, "A": the drop cap is a word of its own
  const rects = [edges(0, 100, 30, 170), edges(40, 102, 90, 122), edges(95, 102, 140, 122), edges(40, 127, 90, 147), edges(0, 180, 60, 200)];
  const words = rects.map((_, i) => ({ text: "w", len: 1, kind: "word", block: "paragraph", blockStart: i === 0, blockEnd: false, sentenceEnd: false, clauseEnd: false })) as unknown as WordInfo[];
  assert.equal(lineEndIndex(words, 0, (k) => rects[k]), 2);
  assert.equal(lineEndIndex(words, 3, (k) => rects[k]), 3);
  assert.deepEqual(lineBoxes(rects.slice(0, 3)), [edges(0, 102, 140, 122)]);
});

test("a long line is taken in even parts, and a comma near the cut is preferred", () => {
  const plain = (n: number, commas: number[] = []) => Array.from({ length: n }, (_, i) => ({ clauseEnd: commas.includes(i) })) as unknown as WordInfo[];
  const parts = (words: WordInfo[], max: number) => {
    const out: number[] = [];
    for (let i = 0; i < words.length; ) { const e = partOfLine(words, i, words.length - 1, max); out.push(e - i + 1); i = e + 1; }
    return out;
  };
  assert.deepEqual(parts(plain(12), 12), [12]);
  assert.deepEqual(parts(plain(18), 12), [9, 9]);
  assert.deepEqual(parts(plain(25), 12), [9, 8, 8]);
  assert.deepEqual(parts(plain(18), 0), [18]);
  assert.deepEqual(parts(plain(18, [10]), 12), [11, 7]);   // the comma after word 11
  assert.deepEqual(parts(plain(18, [3]), 12), [9, 9]);     // too far from the middle to matter
  for (let n = 1; n < 60; n++) for (const max of [5, 8, 12]) {
    const p = parts(plain(n, [4, 9, 17, 30]), max);
    assert.equal(p.reduce((a, b) => a + b, 0), n);
    assert.ok(Math.max(...p) <= max, `${n} ${max}: ${p}`);
  }
});
