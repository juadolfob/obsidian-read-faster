# Read Faster for Obsidian

A highlight moves over the text at the speed you choose, and your eyes follow it. The page stays as it is: headings,
pictures, tables and formatting all stay in place, and nothing is flashed word by word.

## Using it

Open a note and click the gauge icon in the left bar, or run **Read Faster: Start, play or pause**. The note switches to
reading view and the controls appear at the bottom.

| | |
|---|---|
| Play or pause | Space, the play button, or click the highlight |
| Back or forward one sentence | Left and right arrow keys, or the buttons beside play |
| Jump somewhere | Click any word |
| Speed | `+` and `-`, or the slider (words per minute) |
| What the highlight covers | The drop-down that says Line: 1 to 3 words, a phrase, a line or a sentence. Lines of more than 12 words are taken in parts |
| Stop | Esc, or the x |

It waits a little longer at commas, full stops, paragraphs and headings, and rests on pictures and equations. The settings
have a gentle start, the height the highlight rests at, and more.

## Books

With [EPUB File Reader](https://github.com/juadolfob/obsidian-epub-reader) (0.3.0 or later) installed, the gauge button
is also in the bar under the page. The highlight turns the pages and goes on to the next chapter by itself. If you turn a page
or jump elsewhere, it goes on from there, and it pauses when you open a footnote or a link.

## On a phone

The controls are bigger, and the screen stays awake while the highlight moves.

## Privacy

Everything happens on your device. The plugin makes no network requests, does not change your notes, and saves only its
own settings.

## Install

- From Obsidian: Settings, Community plugins, Browse, search for "Read Faster" (once it is listed).
- By hand: download `main.js`, `manifest.json` and `styles.css` from the latest release into
  `<your vault>/.obsidian/plugins/read-faster/`, then enable the plugin.

## Develop

```
npm install
npm run dev -- --vault "path/to/vault"   # rebuilds and copies into the vault on every change
npm test                                 # unit tests for words, timing and highlighting
npm run typecheck
```

`src/session.ts` runs the highlight; `src/surface.ts` holds what differs between a note and a book.

Release: add an entry to `CHANGELOG.md`, bump `version` in `manifest.json` and `package.json`, add it to `versions.json`,
commit, then push a tag equal to the version. The workflow builds and creates the GitHub release.

## Licence

MIT
