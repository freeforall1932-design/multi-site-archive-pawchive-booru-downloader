/**
 * Privileged message policy.
 *
 * A content script runs beside untrusted page code, so Chrome's messaging guide
 * says to treat whatever it sends as crafted by an attacker. Exporting profiles
 * *with* secrets and clearing credentials are therefore limited to the
 * extension's own pages (`src/background/service-worker.ts`).
 */
import { describe, expect, it } from 'vitest';
import { isTrustedSender, needsTrustedSender, type UiRequest } from '../../src/core/messages.js';

const ORIGIN = 'chrome-extension://abcdefghijklmnop/';

describe('needsTrustedSender', () => {
  it('guards secret exports, secret imports and credential wiping', () => {
    expect(needsTrustedSender({ type: 'servers/export', payload: { includeSecrets: true } } satisfies UiRequest)).toBe(true);
    expect(needsTrustedSender({ type: 'servers/import', payload: { json: '{}', includeSecrets: true } } satisfies UiRequest)).toBe(true);
    expect(needsTrustedSender({ type: 'servers/clearCredentials', payload: { id: 'srv' } } satisfies UiRequest)).toBe(true);
  });

  it('leaves ordinary browsing alone', () => {
    expect(needsTrustedSender({ type: 'servers/export', payload: { includeSecrets: false } } satisfies UiRequest)).toBe(false);
    expect(needsTrustedSender({ type: 'browse/search', payload: { serverId: null, spec: { tags: 'cat' } } } as UiRequest)).toBe(false);
    expect(needsTrustedSender({ type: 'queue/list' })).toBe(false);
  });
});

describe('isTrustedSender', () => {
  it('accepts the panel and options pages', () => {
    expect(isTrustedSender({ id: 'abc', url: `${ORIGIN}panel/panel.html` }, ORIGIN, 'abc')).toBe(true);
  });

  it('refuses a content script running on a web page', () => {
    expect(isTrustedSender({ id: 'abc', url: 'https://e621.net/posts/1' }, ORIGIN, 'abc')).toBe(false);
  });

  it('refuses another extension and a sender without a URL', () => {
    expect(isTrustedSender({ id: 'other', url: 'chrome-extension://other/x.html' }, ORIGIN, 'abc')).toBe(false);
    expect(isTrustedSender({}, ORIGIN, 'abc')).toBe(false);
  });

  it('treats an in-process call (no sender) as trusted', () => {
    expect(isTrustedSender(undefined, ORIGIN, 'abc')).toBe(true);
  });
});
