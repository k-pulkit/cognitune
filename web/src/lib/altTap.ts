/**
 * Alt pressed on its own: a tap (or a short hold) and a double tap. Alt with another key or the mouse is a
 * shortcut (Alt+← goes back), so it is neither.
 */
/** Held this long with nothing else it counts as a tap; shorter would catch a slow Alt+←. */
const HOLD_MS = 600;
const DOUBLE_MS = 400;

type On = { tap?: () => void; double?: () => void };
const listeners = new Set<On>();
let held = false, fired = false, lastTap = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const tell = (what: keyof On) => { for (const l of [...listeners]) l[what]?.(); };
const cancel = () => {
  held = false;
  lastTap = 0;
  clearTimeout(timer);
};
function tap() {
  clearTimeout(timer);
  if (fired) return;
  fired = true;
  const now = Date.now();
  const twice = now - lastTap < DOUBLE_MS;
  lastTap = twice ? 0 : now;
  tell(twice ? "double" : "tap");
}
function down(e: KeyboardEvent) {
  if (e.key !== "Alt" || e.ctrlKey || e.metaKey || e.shiftKey) return cancel();
  e.preventDefault(); // Windows and Linux would move the focus to a menu
  if (e.repeat || held) return;
  held = true;
  fired = false;
  timer = setTimeout(tap, HOLD_MS);
}
function up(e: KeyboardEvent) {
  if (e.key !== "Alt" || !held) return;
  tap();
  held = false;
}

export function onAlt(on: On): () => void {
  if (!listeners.size) {
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("pointerdown", cancel, true);
    window.addEventListener("blur", cancel);
  }
  listeners.add(on);
  return () => {
    listeners.delete(on);
    if (listeners.size) return;
    cancel();
    window.removeEventListener("keydown", down, true);
    window.removeEventListener("keyup", up, true);
    window.removeEventListener("pointerdown", cancel, true);
    window.removeEventListener("blur", cancel);
  };
}
