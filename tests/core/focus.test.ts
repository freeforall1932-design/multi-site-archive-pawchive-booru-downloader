// @vitest-environment jsdom
/**
 * Focus retention.
 *
 * The panel rebuilds its hosts on every keystroke and on the 1.2 s queue poll.
 * That replaced the focused `<input>`, so typing "cat" left the field after one
 * character. `withFocus` captures the focused control (id/name + caret) and puts
 * it back after the swap - unless the user has moved focus somewhere else.
 */
import { describe, expect, it } from 'vitest';
import { captureFocus, restoreFocus, withFocus } from '../../src/ui/focus.js';

function build(): { host: HTMLElement; tags: HTMLInputElement; other: HTMLInputElement } {
  document.body.replaceChildren();
  const host = document.createElement('div');
  const tags = document.createElement('input');
  tags.id = 'psTagInput';
  tags.type = 'text';
  const other = document.createElement('input');
  other.id = 'psOther';
  other.type = 'text';
  host.append(tags, other);
  document.body.append(host);
  return { host, tags, other };
}

/** The way the panel renders: throw the old nodes away and build new ones. */
function rerender(host: HTMLElement, valueOf: (id: string) => string): void {
  const fresh = document.createElement('div');
  for (const id of ['psTagInput', 'psOther']) {
    const input = document.createElement('input');
    input.id = id;
    input.type = 'text';
    input.value = valueOf(id);
    fresh.append(input);
  }
  host.replaceChildren(...Array.from(fresh.childNodes));
}

describe('withFocus', () => {
  it('keeps focus and caret in the field being typed into', () => {
    const { host, tags } = build();
    tags.focus();
    tags.value = 'c';
    tags.setSelectionRange(1, 1);

    withFocus(host, () => rerender(host, (id) => (id === 'psTagInput' ? 'c' : '')));

    const next = host.querySelector<HTMLInputElement>('#psTagInput')!;
    expect(document.activeElement).toBe(next);
    expect(next.value).toBe('c');
    expect(next.selectionStart).toBe(1);
  });

  it('does nothing when no control has focus', () => {
    const { host } = build();
    expect(captureFocus(host)).toBeNull();
    withFocus(host, () => rerender(host, () => ''));
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps whichever field the user had moved to', () => {
    const { host, other } = build();
    other.focus();
    const snapshot = captureFocus(host)!;

    rerender(host, () => '');
    restoreFocus(host, snapshot);

    expect(document.activeElement).toBe(host.querySelector('#psOther'));
  });

  it('finds an input that has neither id nor name by its position', () => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    const filter = document.createElement('input');
    filter.className = 'search-input';
    host.append(filter);
    document.body.append(host);
    filter.focus();
    filter.value = 'gel';

    withFocus(host, () => {
      const fresh = document.createElement('input');
      fresh.className = 'search-input';
      fresh.value = 'gel';
      host.replaceChildren(fresh);
    });

    expect(document.activeElement).toBe(host.querySelector('.search-input'));
  });

  it('keeps the raw text while the stored value is sanitised', () => {
    const { host, tags } = build();
    tags.focus();
    tags.value = 'gore ';
    tags.setSelectionRange(5, 5);

    // The view is rebuilt from sanitised settings, which drop the trailing space.
    withFocus(host, () => rerender(host, (id) => (id === 'psTagInput' ? 'gore' : '')));

    const next = host.querySelector<HTMLInputElement>('#psTagInput')!;
    expect(next.value).toBe('gore ');
    expect(document.activeElement).toBe(next);
    expect(next.selectionStart).toBe(5);
  });

  it('restores by name when the control has no id', () => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    const first = document.createElement('input');
    first.setAttribute('name', 'baseUrl');
    host.append(first);
    document.body.append(host);
    first.focus();
    first.value = 'https://e621.ne';

    withFocus(host, () => {
      const fresh = document.createElement('input');
      fresh.setAttribute('name', 'baseUrl');
      fresh.value = 'https://e621.net';
      host.replaceChildren(fresh);
    });

    expect(document.activeElement).toBe(host.querySelector('[name="baseUrl"]'));
  });
});
