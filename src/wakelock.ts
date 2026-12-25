// Keeps the screen on while the highlight moves. Not every phone or browser has it: then nothing happens.
interface Sentinel {
  release(): Promise<void>;
}
interface WakeLockApi {
  request(type: "screen"): Promise<Sentinel>;
}

export class ScreenAwake {
  private sentinel: Sentinel | null = null;
  private wanted = false;
  private onVisible = () => {
    // The system lets go of the lock when the page is hidden. Take it back when we return.
    if (this.wanted && document.visibilityState === "visible" && !this.sentinel) void this.acquire();
  };

  get supported(): boolean {
    return "wakeLock" in navigator;
  }

  get active(): boolean {
    return this.sentinel !== null;
  }

  async hold(): Promise<void> {
    if (!this.supported) return;
    this.wanted = true;
    document.addEventListener("visibilitychange", this.onVisible);
    await this.acquire();
  }

  release(): void {
    this.wanted = false;
    document.removeEventListener("visibilitychange", this.onVisible);
    const s = this.sentinel;
    this.sentinel = null;
    if (s) s.release().catch(() => {});
  }

  private async acquire(): Promise<void> {
    try {
      const api = (navigator as unknown as { wakeLock: WakeLockApi }).wakeLock;
      const s = await api.request("screen");
      if (!this.wanted) {
        s.release().catch(() => {});
        return;
      }
      this.sentinel = s;
      (s as unknown as EventTarget).addEventListener?.("release", () => {
        if (this.sentinel === s) this.sentinel = null;
      });
    } catch {
      // Refused (battery saver, no permission): pacing still works, the screen may just dim.
    }
  }
}
