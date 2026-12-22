/**
 * Route detection for a saved profile on a host no adapter lists.
 *
 * The docs promise that a self-hosted Danbooru (or any fork) works by typing its
 * base URL. Host-based `matchRoute` refuses those hosts, so the saved profile is
 * used as the authority and the standard paths are read directly.
 */
import { describe, expect, it } from 'vitest';
import { registerBuiltinAdapters } from '../../src/adapters/index.js';
import { detectRoute, genericRouteFor } from '../../src/core/registry.js';
import { createServerConfig } from '../../src/core/servers.js';

registerBuiltinAdapters();

const selfHosted = createServerConfig({ siteType: 'danbooru', baseUrl: 'https://booru.example.org', label: 'mine' });

describe('genericRouteFor', () => {
  it('reads post and listing paths', () => {
    expect(genericRouteFor(new URL('https://x/posts/12'), 'danbooru')).toMatchObject({ kind: 'post', postId: '12' });
    expect(genericRouteFor(new URL('https://x/post/12'), 'moebooru')).toMatchObject({ kind: 'post', postId: '12' });
    expect(genericRouteFor(new URL('https://x/view/12'), 'philomena')).toMatchObject({ kind: 'post', postId: '12' });
    expect(genericRouteFor(new URL('https://x/posts?tags=cat'), 'danbooru')).toMatchObject({ kind: 'search', tags: 'cat' });
    expect(genericRouteFor(new URL('https://x/index.php?page=post&s=view&id=9'), 'gelbooru')).toMatchObject({ kind: 'post', postId: '9' });
    expect(genericRouteFor(new URL('https://x/'), 'danbooru')).toMatchObject({ kind: 'index' });
    expect(genericRouteFor(new URL('https://x/tags/cat'), 'danbooru')).toBeNull();
  });
});

describe('detectRoute with a saved self-hosted profile', () => {
  it('recognises a post page on the custom host', () => {
    expect(detectRoute('https://booru.example.org/posts/5', [selfHosted])).toMatchObject({
      kind: 'post',
      postId: '5',
      siteType: 'danbooru',
      serverId: selfHosted.id,
    });
  });

  it('recognises a listing page on the custom host', () => {
    expect(detectRoute('https://booru.example.org/posts?tags=cat', [selfHosted])).toMatchObject({
      kind: 'search',
      tags: 'cat',
      serverId: selfHosted.id,
    });
  });

  it('still returns null for a host nobody knows', () => {
    expect(detectRoute('https://unknown.example/posts/5', [selfHosted])).toBeNull();
  });
});
