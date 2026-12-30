/**
 * One press, two presses, or a key held down. VS Code tells an extension only that the shortcut fired:
 * a held key fires it again and again, first after 0.2-0.5 s and then every few hundredths of a second.
 */

/** A second press within this time of the first makes a double press. */
export const TWICE_MS = 400;
/** How long to look for a third press, which means the key is held. */
const HELD_MS = 100;
/** The first press is acted on in full after this time without a second one. */
const ALONE_MS = 300;

export interface TapActions {
  /** At once, on a first press. */
  first(): void;
  /** No second press came. */
  alone(): void;
  twice(): void;
}

export class Taps {
  private last = -Infinity;
  private count = 0;
  private lone: ReturnType<typeof setTimeout> | undefined;
  private second: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly on: TapActions, private readonly now: () => number = Date.now) {}

  press(): void {
    const t = this.now(), gap = t - this.last;
    this.last = t;
    if (gap > TWICE_MS) {
      this.clear();
      this.count = 1;
      this.lone = setTimeout(() => this.alone(), ALONE_MS);
      this.on.first();
      return;
    }
    this.count++;
    if (this.count === 2) {
      clearTimeout(this.lone); // `lone` stays set when it had not run yet
      this.second = setTimeout(() => {
        this.lone = this.second = undefined;
        this.on.twice();
      }, HELD_MS);
    } else if (this.second) {
      clearTimeout(this.second); // held: it stays the one press it was
      this.second = undefined;
      if (this.lone) this.alone();
    }
  }

  private alone(): void {
    this.lone = undefined;
    this.on.alone();
  }

  clear(): void {
    clearTimeout(this.lone);
    clearTimeout(this.second);
    this.lone = this.second = undefined;
    this.count = 0;
  }
}
