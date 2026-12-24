/**
 * Base-URL validation.
 *
 * A base URL that parses when it is typed but not later (`https:/e621.net`,
 * `http://my nas:45869`, a port above 65535) used to be saved and then threw
 * inside `new URL()` on the next start, leaving the panel on "Loading…" with no
 * tabs. Saving now refuses the value with an explanation, and the obvious typos
 * are repaired instead.
 */
import { describe, expect, it } from 'vitest';
import { registerBuiltinAdapters } from '../../src/adapters/index.js';
import { ServerStore, assertUsableBaseUrl } from '../../src/core/servers.js';
import { MemoryStorageArea } from '../../src/core/storage.js';
import { normalizeBaseUrl } from '../../src/shared/util.js';
import { BooruError } from '../../src/shared/errors.js';

registerBuiltinAdapters();

const store = () => new ServerStore(new MemoryStorageArea());

describe('saving a server profile', () => {
  it.each([
    ['https://', 'no host'],
    ['http://my nas:45869', 'a space in the host'],
    ['https://e621.net:99999', 'a port out of range'],
    ['e621 .net', 'a space in the host'],
  ])('rejects %s (%s)', async (baseUrl) => {
    await expect(store().save({ siteType: 'hydrus', baseUrl, label: 'x' })).rejects.toMatchObject({
      kind: 'incomplete-config',
    });
  });

  it('repairs the typos that have an obvious meaning', async () => {
    const hydrus = await store().save({ siteType: 'hydrus', baseUrl: '127.0.0.1:45869', label: 'local' });
    expect(hydrus.baseUrl).toBe('http://127.0.0.1:45869');

    const e621 = await store().save({ siteType: 'e621', baseUrl: 'https:/e621.net', label: 'e' });
    expect(e621.baseUrl).toBe('https://e621.net');

    const danbooru = await store().save({ siteType: 'danbooru', baseUrl: 'booru.example.org', label: 'self-hosted' });
    expect(danbooru.baseUrl).toBe('https://booru.example.org');
  });

  it('strips a pasted API path down to the site root', async () => {
    expect(normalizeBaseUrl('https://e621.net/posts.json')).toBe('https://e621.net');
    expect(normalizeBaseUrl('https://gelbooru.com/index.php?page=post')).toBe('https://gelbooru.com');
  });

  it('refuses a non-http scheme in the helper', () => {
    expect(() => assertUsableBaseUrl('ftp://example.com')).toThrow(BooruError);
    expect(() => assertUsableBaseUrl('https://booru.example.org')).not.toThrow();
  });
});
