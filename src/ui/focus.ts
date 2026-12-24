/**
 * Focus retention for a view that is re-rendered by swapping DOM subtrees.
 *
 * The panel and the options page rebuild their hosts on every state change -
 * including one keystroke and the 1.2 s queue poll. Rebuilding replaces the
 * `<input>` that has focus, so a user could type exactly one character before the
 * field was gone. The fix is small and local: remember which control had focus
 * (id or name, plus the caret position) and put it back after the swap.
 *
 * Nothing is restored when the user has moved focus somewhere else in the
 * meantime, so clicking into another field is never overridden.
 */

export interface FocusSnapshot {
  /** `id` of the focused control, when it has one. */
  id: string | null;
  /** `name` of the focused control, when it has no id. */
  name: string | null;
  /** Index among the controls that share that id/name (usually 0). */
  index: number;
  /** Position among all focusable controls - identity for inputs with neither id nor name. */
  position: number;
  tagName: string;
  /**
   * What the user had actually typed.
   *
   * Settings are sanitised (whitespace collapsed, `-` normalised) on every
   * keystroke, so a re-render used to replace `gore ` with `gore` and the next
   * key landed as `gore-blood`. The focused field keeps the raw text until the
   * user leaves it.
   */
  value: string | null;
  /** Caret selection, for text inputs. */
  start: number | null;
  end: number | null;
}

const TEXTUAL = new Set(['text', 'search', 'url', 'email', 'tel', 'number', 'password', '']);

type Focusable = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function focusables(container: HTMLElement): Focusable[] {
  return Array.from(container.querySelectorAll<Focusable>('input, textarea, select')).filter(
    (element) => !element.hasAttribute('disabled') && element.type !== 'hidden',
  );
}

function matchesOwnIdentity(element: Focusable, id: string | null, name: string | null): boolean {
  if (id) return element.id === id;
  if (name) return element.getAttribute('name') === name;
  return false;
}

/** Remember the focused control inside `container`, or null when there is none. */
export function captureFocus(container: HTMLElement): FocusSnapshot | null {
  const active = globalThis.document?.activeElement as Focusable | null;
  if (!active || !container.contains(active)) return null;
  if (!['input', 'textarea', 'select'].includes(active.tagName.toLowerCase())) return null;
  const id = active.id || null;
  const name = id ? null : active.getAttribute('name');
  const all = focusables(container);
  const peers = id || name ? all.filter((element) => matchesOwnIdentity(element, id, name)) : [];
  const index = peers.indexOf(active);
  const position = all.indexOf(active);
  if (position < 0) return null;
  const selection = typeof (active as HTMLInputElement).selectionStart === 'number' ? (active as HTMLInputElement) : null;
  return {
    id,
    name,
    index: index < 0 ? 0 : index,
    position,
    tagName: active.tagName.toLowerCase(),
    value: active.tagName.toLowerCase() === 'select' ? null : active.value,
    start: selection?.selectionStart ?? null,
    end: selection?.selectionEnd ?? null,
  };
}

/** Put focus (and the caret) back after the re-render, if it is still free. */
export function restoreFocus(container: HTMLElement, snapshot: FocusSnapshot | null): void {
  if (!snapshot) return;
  const all = focusables(container);
  const named = snapshot.id || snapshot.name ? all.filter((element) => matchesOwnIdentity(element, snapshot.id, snapshot.name)) : [];
  const positional = all[snapshot.position];
  const target =
    named[snapshot.index] ??
    named[0] ??
    (positional && positional.tagName.toLowerCase() === snapshot.tagName ? positional : undefined);
  if (!target) return;
  const active = globalThis.document?.activeElement as HTMLElement | null;
  const userMovedOn = !!active && active !== target && container.contains(active) && active !== globalThis.document.body;
  if (userMovedOn) return;
  target.focus({ preventScroll: true });
  // Keep the raw text the user is typing, not the sanitised copy the view was
  // rebuilt from (it would drop trailing spaces and re-shape tokens mid-word).
  const isTextual = target.tagName.toLowerCase() === 'textarea' || (target.tagName.toLowerCase() === 'input' && TEXTUAL.has((target as HTMLInputElement).type));
  if (snapshot.value !== null && isTextual && target.value !== snapshot.value) {
    target.value = snapshot.value;
  }
  if (snapshot.start !== null && typeof (target as HTMLInputElement).setSelectionRange === 'function') {
    try {
      (target as HTMLInputElement).setSelectionRange(snapshot.start, snapshot.end ?? snapshot.start);
    } catch {
      /* some input types (number, email) refuse a selection range */
    }
  }
}

/** Run a render function with the focused control (and caret) preserved. */
export function withFocus(container: HTMLElement, render: () => void): void {
  const snapshot = captureFocus(container);
  try {
    render();
  } finally {
    restoreFocus(container, snapshot);
  }
}
