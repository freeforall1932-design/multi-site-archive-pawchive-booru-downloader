/**
 * Error words in a *successful* body.
 *
 * The DAPI forks answer a credential problem with HTTP 200 and a message, so the
 * body has to be read. But healthy payloads also contain words like "banned"
 * (Danbooru's `"is_banned": false` on every post) or "slow down" (ordinary
 * description text), and treating those as failures made whole listings
 * unreadable. Status words are therefore only honoured on failed responses.
 */
import { describe, expect, it } from 'vitest';
import { classifyStatus, detectAuthWordsInBody } from '../../src/adapters/base.js';
import { e621Adapter } from '../../src/adapters/e621.js';
import { derpibooruAdapter } from '../../src/adapters/philomena.js';
import { registerBuiltinAdapters } from '../../src/adapters/index.js';
import { createAdapterContext } from '../../src/core/registry.js';
import { createServerConfig } from '../../src/core/servers.js';
import { DEFAULT_SETTINGS } from '../../src/shared/types.js';
import { httpSnapshot } from '../helpers.js';

registerBuiltinAdapters();

const ctxFor = (adapter: { siteType: string; defaults: { baseUrl: string } }) =>
  createAdapterContext(
    adapter as never,
    createServerConfig({ siteType: adapter.siteType, baseUrl: adapter.defaults.baseUrl, label: 't' }),
    DEFAULT_SETTINGS,
  );

describe('detectAuthWordsInBody', () => {
  it('ignores status words in a 2xx body', () => {
    expect(detectAuthWordsInBody('{"is_banned": false}', 200)).toBeNull();
    expect(detectAuthWordsInBody('please slow down and read the rules', 200)).toBeNull();
    expect(detectAuthWordsInBody('tags: banned from equestria daily', 200)).toBeNull();
  });

  it('still reports status words when the request actually failed', () => {
    expect(detectAuthWordsInBody('You are banned', 403)).toMatchObject({ kind: 'blocked' });
    expect(detectAuthWordsInBody('slow down', 429)).toMatchObject({ kind: 'rate-limited' });
  });

  it('reads credential complaints even with HTTP 200 (DAPI behaviour)', () => {
    expect(detectAuthWordsInBody('Missing authentication', 200)).toBeNull(); // not one of the known strings
    expect(detectAuthWordsInBody('Invalid API key', 200)).toMatchObject({ kind: 'auth-failure' });
    expect(detectAuthWordsInBody('User not found', 200)).toMatchObject({ kind: 'auth-failure' });
  });

  it('leaves ordinary HTTP classification alone', () => {
    expect(classifyStatus(httpSnapshot({}, 200), 'x')).toBeNull();
    expect(classifyStatus(httpSnapshot({}, 401), 'x')).toMatchObject({ kind: 'auth-failure' });
  });
});

describe('adapters keep working when descriptions talk about bans', () => {
  it('e621 lists a post whose description says "slow down"', () => {
    const ctx = ctxFor(e621Adapter);
    const post = {
      id: 1,
      rating: 's',
      description: 'please slow down, banned users will be reported',
      files: { meta: { ext: 'jpg', md5: 'm', size: 1 }, original: { url: 'https://static1.e621.net/a.jpg', width: 1, height: 1 } },
      tags: ['solo'],
    };
    const result = e621Adapter.parseSearchResponse(httpSnapshot([post]), { page: 1 }, ctx);
    expect(result.posts).toHaveLength(1);
  });

  it('Derpibooru lists a post tagged "banned from equestria daily"', () => {
    const ctx = ctxFor(derpibooruAdapter);
    const image = {
      id: 3903231,
      file_name: 'x.jpg',
      view_url: 'https://derpicdn.net/img/view/1.jpg',
      representable: {},
      tags: ['banned from equestria daily', 'safe'],
      tag_ids: {},
      uploaded_at: '2020-01-01',
    };
    const result = derpibooruAdapter.parseSearchResponse(httpSnapshot({ images: [image], total: 1 }), { page: 1 }, ctx);
    expect(result.posts).toHaveLength(1);
  });
});
