import { test } from "node:test";
import assert from "node:assert/strict";
import { describeRun, endsSentence, tokenizeRun, wordAtOffset } from "../src/words.ts";

test("tokenize: words across pieces stay whole", () => {
  const t = tokenizeRun(["Hello ", "bo", "ld", " world"]);
  assert.deepEqual(t.map((x) => x.text), ["Hello", "bold", "world"]);
  assert.deepEqual([t[1].startSeg, t[1].startOff, t[1].endSeg, t[1].endOff], [1, 0, 2, 2]);
  assert.deepEqual([t[2].startSeg, t[2].startOff, t[2].endSeg, t[2].endOff], [3, 1, 3, 6]);
});

test("tokenize: spaces, newlines, no-break spaces and bare symbols", () => {
  assert.deepEqual(tokenizeRun(["a\n b\u00a0c  — d | e"]).map((x) => x.text), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(tokenizeRun(["", "  "]), []);
  assert.deepEqual(tokenizeRun([]), []);
});

test("tokenize: a word ending at the end of a piece", () => {
  const t = tokenizeRun(["one two"]);
  assert.deepEqual([t[1].startOff, t[1].endOff], [4, 7]);
});

test("sentences: full stops, abbreviations, initials, quotes", () => {
  assert.equal(endsSentence("end.", "The"), true);
  assert.equal(endsSentence("really?", "no"), true);
  assert.equal(endsSentence("Dr.", "Smith"), false);
  assert.equal(endsSentence("J.", "K."), false);
  assert.equal(endsSentence("e.g.", "this"), false);
  assert.equal(endsSentence("done.\"", "Next"), true);
  assert.equal(endsSentence("done.)", "Next"), true);
  assert.equal(endsSentence("approx.", "five"), false);
  assert.equal(endsSentence("3.14", "is"), false);
  assert.equal(endsSentence("word", "Next"), false);
  assert.equal(endsSentence("end.", undefined), true);
  assert.equal(endsSentence("end.", "\"Quoted"), true);
});

test("describe: block edges, kinds and clauses", () => {
  const words = describeRun(tokenizeRun(["Hello, world. In 2024 it grew by 3.5% overall"]), "paragraph");
  assert.equal(words.length, 9);
  assert.equal(words[0].blockStart, true);
  assert.equal(words[0].clauseEnd, true);
  assert.equal(words[0].sentenceEnd, false);
  assert.equal(words[1].sentenceEnd, true);
  assert.equal(words[3].kind, "number");
  assert.equal(words[7].kind, "number");
  assert.equal(words[8].blockEnd, true);
  assert.equal(words[8].sentenceEnd, true);
  assert.equal(words[2].len, 2);
});

test("describe: a heading without a full stop still ends its sentence", () => {
  const words = describeRun(tokenizeRun(["Chapter One"]), "heading");
  assert.equal(words[1].sentenceEnd, true);
  assert.equal(words[1].block, "heading");
});

test("wordAtOffset: exact, between words, edges", () => {
  const p = [
    { word: 4, start: 0, end: 5 },
    { word: 5, start: 6, end: 11 },
    { word: 6, start: 14, end: 20 },
  ];
  assert.equal(wordAtOffset(p, 0), 4);
  assert.equal(wordAtOffset(p, 3), 4);
  assert.equal(wordAtOffset(p, 5), 4);
  assert.equal(wordAtOffset(p, 6), 5);
  assert.equal(wordAtOffset(p, 12), 5);
  assert.equal(wordAtOffset(p, 13), 6);
  assert.equal(wordAtOffset(p, 99), 6);
  assert.equal(wordAtOffset([], 3), -1);
});
