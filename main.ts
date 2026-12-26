import { ItemView, MarkdownView, Notice, Platform, Plugin, PluginSettingTab, Setting } from "obsidian";
import type { App, SettingDefinitionItem } from "obsidian";
import { portOf } from "./src/port.ts";
import { PaceSession } from "./src/session.ts";
import type { Host } from "./src/session.ts";
import { cleanSettings, DEFAULT_SETTINGS } from "./src/settings.ts";
import type { PaceSettings } from "./src/settings.ts";
import { BookSurface, NoteSurface } from "./src/surface.ts";
import type { Surface } from "./src/surface.ts";
import { MODES } from "./src/units.ts";
import type { Mode } from "./src/units.ts";

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export default class ReadFasterPlugin extends Plugin implements Host {
  settings: PaceSettings = DEFAULT_SETTINGS;
  session: PaceSession | null = null;
  private saveTimer = 0;
  private bookButtons = new Map<ItemView, () => void>();

  async onload() {
    this.settings = cleanSettings(await this.loadData());

    this.addCommand({ id: "pace-note", name: "Start, play or pause", callback: () => void this.pace() });
    this.addCommand({ id: "stop", name: "Stop pacing", callback: () => this.stop() });
    this.addCommand({ id: "faster", name: "Pace faster (+20 wpm)", callback: () => this.session?.setWpm(this.settings.wpm + 20) });
    this.addCommand({ id: "slower", name: "Pace slower (-20 wpm)", callback: () => this.session?.setWpm(this.settings.wpm - 20) });
    this.addCommand({
      id: "check",
      name: "Check that the plugin is running",
      callback: () => new Notice(`Read Faster is running on ${Platform.isMobile ? "mobile" : "desktop"}.`),
    });

    this.addRibbonIcon("gauge", "Read Faster: start, play or pause", () => void this.pace());
    // The menu of a note or a book ("..." on a phone).
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        const note = file.path.endsWith(".md"), book = !note && !!portOf(this.app.workspace.getActiveViewOfType(ItemView));
        if ((note || book) && this.app.workspace.getActiveFile()?.path === file.path) {
          // In a book: next to the reader's own options, at the top.
          menu.addItem((i) => i.setSection(book ? "title" : "pane").setTitle("Read faster").setIcon("gauge").onClick(() => void this.pace()));
        }
      }),
    );
    // End the session when the note or book goes away, or the note leaves reading mode.
    const check = () => {
      this.checkSession();
      this.addBookButtons();
    };
    this.app.workspace.onLayoutReady(check);
    this.registerEvent(this.app.workspace.on("layout-change", check));
    this.registerEvent(this.app.workspace.on("file-open", check));
    this.registerEvent(this.app.workspace.on("active-leaf-change", check));
    this.addSettingTab(new PaceSettingTab(this.app, this));
  }

  onunload() {
    this.stop();
    for (const remove of this.bookButtons.values()) remove();
    this.bookButtons.clear();
  }

  /** Books opened in EPUB File Reader get a button in the reader's own bar. */
  private addBookButtons() {
    const open = new Set<unknown>();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      open.add(view);
      const port = view instanceof ItemView && !this.bookButtons.has(view) ? portOf(view) : null;
      if (port) this.bookButtons.set(view as ItemView, port.addButton("gauge", "Read faster", () => void this.pace(view as ItemView)));
    });
    for (const view of this.bookButtons.keys()) if (!open.has(view)) this.bookButtons.delete(view);
  }

  save() {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.saveData(this.settings), 600);
  }

  /** Opening a settings tab is not in Obsidian's documented API, though many plugins do it: without it, say where to look. */
  openSettings() {
    const setting = (this.app as App & { setting?: { open(): void; openTabById(id: string): void } }).setting;
    if (!setting) {
      new Notice("Settings, community plugins, Read Faster.");
      return;
    }
    setting.open();
    setting.openTabById(this.manifest.id);
  }

  ended(session: PaceSession) {
    if (this.session === session) this.session = null;
  }

  stop() {
    const s = this.session;
    this.session = null;
    s?.destroy();
  }

  private checkSession() {
    const s = this.session;
    if (!s) return;
    if (s.surface.gone) this.stop();
    else if (!s.surface.view.containerEl.isShown()) s.pause();   // behind another tab
  }

  async pace(on?: ItemView) {
    const active = on ?? this.app.workspace.getActiveViewOfType(ItemView);
    if (active && this.session?.surface.view === active) {
      this.session.toggle();
      return;
    }
    const port = portOf(active);
    if (active && port) {
      this.stop();
      if (!port.doc) new Notice("Read Faster: this book has no page it can pace yet.");
      else this.start(new BookSurface(active, port));
      return;
    }
    let view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || !view.file) {
      new Notice("Open a note or a book first, then start pacing.");
      return;
    }
    this.stop();
    if (view.getMode() !== "preview") {
      const state = view.leaf.getViewState();
      await view.leaf.setViewState({ ...state, state: { ...state.state, mode: "preview" } });
      view = this.app.workspace.getActiveViewOfType(MarkdownView) ?? view;
    }
    const scroller = await this.waitForPage(view);
    if (!scroller) {
      new Notice("Read Faster: the note did not finish drawing. Try again.");
      return;
    }
    this.start(new NoteSurface(view, scroller));
  }

  private start(surface: Surface) {
    const session = new PaceSession(surface, this);
    if (!session.wordCount && !surface.isBook) {   // a book may open on its cover: the words come in the next chapter
      session.destroy();
      new Notice("Read Faster: nothing to read in this note.");
      return;
    }
    this.session = session;
  }

  private async waitForPage(view: MarkdownView): Promise<HTMLElement | null> {
    for (let i = 0; i < 30; i++) {
      const el = view.contentEl.querySelector<HTMLElement>(".markdown-preview-view");
      if (el && el.querySelector(".markdown-preview-sizer")?.textContent?.trim()) {
        await sleep(120); // let the first sections settle
        return el;
      }
      await sleep(100);
    }
    return null;
  }
}

interface Row {
  name: string;
  desc?: string;
  draw(setting: Setting): void;
}

class PaceSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: ReadFasterPlugin) {
    super(app, plugin);
  }

  private rows(): Row[] {
    const s = this.plugin.settings;
    const changed = () => {
      this.plugin.save();
      this.plugin.session?.refresh();
    };
    const slider = (min: number, max: number, step: number, get: () => number, set: (v: number) => void) => (row: Setting) => {
      row.addSlider((sl) => sl.setLimits(min, max, step).setValue(get()).onChange((v) => { set(v); changed(); }));
    };
    const toggle = (get: () => boolean, set: (v: boolean) => void) => (row: Setting) => {
      row.addToggle((t) => t.setValue(get()).onChange((v) => { set(v); changed(); }));
    };
    return [
      { name: "Speed", desc: "Words per minute.", draw: slider(100, 1000, 10, () => s.wpm, (v) => { s.wpm = v; }) },
      {
        name: "Highlight covers",
        desc: "A whole line at a time, a few words, a phrase or a sentence.",
        draw: (row) => {
          row.addDropdown((d) => {
            for (const m of MODES) d.addOption(m, m[0].toUpperCase() + m.slice(1));
            d.setValue(s.mode).onChange((v) => { s.mode = v as Mode; changed(); });
          });
        },
      },
      { name: "Words at a time", desc: "When the highlight covers words: 1 to 3.", draw: slider(1, 3, 1, () => s.wordCount, (v) => { s.wordCount = v; }) },
      { name: "Most words of a line at once", desc: "When the highlight covers a line: a longer line is taken in even parts. 0 means no limit.", draw: slider(0, 24, 1, () => s.maxLine, (v) => { s.maxLine = v; }) },
      { name: "Ramp up", desc: "Start each run slower and reach full speed over about 24 words.", draw: toggle(() => s.rampUp, (v) => { s.rampUp = v; }) },
      { name: "Resting height", desc: "Where the highlight stays on the screen while the text scrolls. 0 is the top, 100 the bottom.", draw: slider(10, 80, 5, () => Math.round(s.anchor * 100), (v) => { s.anchor = v / 100; }) },
      { name: "Stop on pictures and equations", desc: "The highlight rests on each one for a few seconds.", draw: toggle(() => s.stopOnObjects, (v) => { s.stopOnObjects = v; }) },
      { name: "Seconds on a picture", draw: slider(0.5, 10, 0.5, () => s.objectSeconds, (v) => { s.objectSeconds = v; }) },
      { name: "Keep the screen awake", desc: "While the highlight is moving. Needs a phone or browser that supports it.", draw: toggle(() => s.wakeLock, (v) => { s.wakeLock = v; }) },
    ];
  }

  // Obsidian 1.13 and later: the settings also show up in the settings search.
  getSettingDefinitions(): SettingDefinitionItem[] {
    return this.rows().map((r) => ({ name: r.name, desc: r.desc, render: (setting: Setting) => r.draw(setting) }));
  }

  // Older Obsidian draws the tab this way instead.
  display() {
    this.containerEl.empty();
    for (const r of this.rows()) {
      const row = new Setting(this.containerEl).setName(r.name);
      if (r.desc) row.setDesc(r.desc);
      r.draw(row);
    }
  }
}
