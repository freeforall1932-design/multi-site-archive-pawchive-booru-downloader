/**
 * e621 changed its post JSON on 2026-11-13: post lists are bare arrays, media
 * lives under `files.{meta,original,preview,sample,video}`, counts under `stats`,
 * and `tags` is a flat list unless `mode=extended` is requested. The legacy shape
 * stays available behind `?v1=true` until roughly May 2027, so both must parse.
 *
 * The fixtures below are trimmed copies of live responses captured 2026-12-22.
 */
import { describe, expect, it } from 'vitest';
import { registerBuiltinAdapters } from '../../src/adapters/index.js';
import { e621Adapter } from '../../src/adapters/e621.js';
import { danbooruAdapter } from '../../src/adapters/danbooru.js';
import { createAdapterContext } from '../../src/core/registry.js';
import { createServerConfig } from '../../src/core/servers.js';
import { DEFAULT_SETTINGS, type ServerConfig } from '../../src/shared/types.js';
import { httpSnapshot } from '../helpers.js';

registerBuiltinAdapters();

function ctxFor(adapter: { siteType: string; defaults: { baseUrl: string } }, overrides: Partial<ServerConfig> = {}) {
  const server = createServerConfig({ siteType: adapter.siteType, baseUrl: adapter.defaults.baseUrl, label: 'test', ...overrides });
  return createAdapterContext(adapter as never, server, DEFAULT_SETTINGS);
}

/** Live shape (2026-12-22), trimmed. `original.url` is null until e621 processes the file. */
const livePost = {
  id: 4341841,
  created_at: '2023-10-09T04:17:41.599-04:00',
  change_seq: 84219821,
  files: {
    meta: { md5: '944a9af1baa4e8519e238e812747a0cd', ext: 'jpg', size: 288485, duration: null, has_sample: true },
    original: { width: 2048, height: 1942, url: 'https://static1.e621.net/data/94/4a/944a9af1baa4e8519e238e812747a0cd.jpg' },
    preview: { width: 270, height: 256, jpg: 'https://static1.e621.net/data/preview/94/4a/x.jpg', webp: null },
    sample: { width: 896, height: 850, jpg: 'https://static1.e621.net/data/sample/94/4a/x.jpg', webp: null },
  },
  uploader_id: 521406,
  stats: { score: { up: 9290, down: -1387, total: 7903 }, fav_count: 4094, is_favorited: false, comment_count: 413 },
  flags: { pending: false, flagged: false, deleted: false },
  has: { parent: false, children: false, active_children: false, notes: false, sample: true },
  relationships: { parent_id: null, children: [] },
  rating: 's',
  sources: ['https://x.com/GoldCanines/status/1661935228573589504'],
  description: 'a description that mentions: please slow down and read the rules',
  tags: ['solo', 'anthro', 'canine', 'digital_media_(artwork)'],
};

const liveVideoPost = {
  ...livePost,
  id: 2976753,
  files: {
    meta: { md5: 'f3590a911a687c67c74fb4665a9635d3', ext: 'webm', size: 216387, duration: 3.953, has_sample: true },
    original: { width: 640, height: 640, url: 'https://static1.e621.net/data/f3/59/x.webm' },
    preview: { width: 256, height: 256, jpg: 'https://static1.e621.net/data/preview/f3/59/x.jpg', webp: null },
    sample: { width: 850, height: 850, jpg: null, webp: null },
    video: { has: true, original: { fps: 30, codec: 'vp9', size: 216387, width: 640, height: 640, url: 'https://static1.e621.net/data/f3/59/x.webm' } },
  },
  has: { parent: false, children: false, active_children: false, notes: false, sample: true },
  rating: 'q',
  tags: ['animated', 'video', '2d_animation'],
};

/** Pre-2026 shape, still served with `?v1=true`. */
const legacyPost = {
  id: 1,
  rating: 's',
  file: { ext: 'jpg', url: 'https://static1.e621.net/x.jpg', md5: 'abc', size: 10, width: 5, height: 5 },
  preview: { url: 'https://static1.e621.net/prev.jpg' },
  sample: { url: 'https://static1.e621.net/sample.jpg', has: true },
  tags: { general: ['solo'], artist: ['someone'] },
  score: { total: 5 },
  sources: [],
  created_at: '2020-01-01',
};

/** `mode=extended` keeps the category map on top of the new shape. */
const extendedPost = { ...livePost, tags: { general: ['solo', 'anthro'], artist: ['goldcanines'], character: ['keeshee'] } };

describe('e621 current API format', () => {
  it('reads files, stats and the flat tag list of a live post', () => {
    const post = e621Adapter.normalizePost(livePost, ctxFor(e621Adapter));
    expect(post.fileUrl).toBe('https://static1.e621.net/data/94/4a/944a9af1baa4e8519e238e812747a0cd.jpg');
    expect(post.previewUrl).toContain('/data/preview/');
    expect(post.sampleUrl).toContain('/data/sample/');
    expect(post.ext).toBe('jpg');
    expect(post.md5).toBe('944a9af1baa4e8519e238e812747a0cd');
    expect(post.sizeBytes).toBe(288485);
    expect(post.width).toBe(2048);
    expect(post.height).toBe(1942);
    expect(post.score).toBe(7903);
    expect(post.rating).toBe('safe');
    expect(post.tags).toEqual(['solo', 'anthro', 'canine', 'digital_media_(artwork)']);
    expect(post.isVideo).toBe(false);
    expect(post.description).toContain('slow down');
  });

  it('recognises a video post and keeps its md5', () => {
    const post = e621Adapter.normalizePost(liveVideoPost, ctxFor(e621Adapter));
    expect(post.ext).toBe('webm');
    expect(post.isVideo).toBe(true);
    expect(post.isAnimated).toBe(true);
    expect(post.md5).toBe('f3590a911a687c67c74fb4665a9635d3');
    expect(post.sampleUrl).toBeNull(); // sample.jpg is null in the payload
  });

  it('keeps tag categories when the site answers with them (mode=extended)', () => {
    const post = e621Adapter.normalizePost(extendedPost, ctxFor(e621Adapter));
    expect(post.tags).toEqual(expect.arrayContaining(['solo', 'anthro', 'goldcanines', 'keeshee']));
    expect(post.artistTags).toEqual(['goldcanines']);
    expect(post.characterTags).toEqual(['keeshee']);
  });

  it('still parses the legacy shape', () => {
    const post = e621Adapter.normalizePost(legacyPost, ctxFor(e621Adapter));
    expect(post.fileUrl).toBe('https://static1.e621.net/x.jpg');
    expect(post.ext).toBe('jpg');
    expect(post.md5).toBe('abc');
    expect(post.score).toBe(5);
    expect(post.artistTags).toEqual(['someone']);
  });

  it('parses a bare array listing and a bare post object', () => {
    const ctx = ctxFor(e621Adapter);
    const search = e621Adapter.parseSearchResponse(httpSnapshot([livePost]), { page: 1, limit: 50 }, ctx);
    expect(search.posts).toHaveLength(1);
    expect(search.posts[0]!.fileUrl).not.toBe('');

    const single = e621Adapter.parsePostResponse(httpSnapshot(livePost), '4341841', ctx);
    expect(single.id).toBe('4341841');
    expect(single.fileUrl).not.toBe('');

    // `{ post: {...} }` is still accepted for older self-hosted forks.
    const wrapped = e621Adapter.parsePostResponse(httpSnapshot({ post: livePost }), '4341841', ctx);
    expect(wrapped.id).toBe('4341841');
  });

  it('asks for the extended tag mode so artist columns stay populated', () => {
    const url = new URL(e621Adapter.buildSearchRequest(ctxFor(e621Adapter), { tags: 'solo', limit: 10 }).url);
    expect(url.searchParams.get('mode')).toBe('extended');
  });

  it('leaves a file-less post without inventing a URL', () => {
    const pending = { ...livePost, files: { ...livePost.files, original: { ...livePost.files.original, url: null } } };
    const post = e621Adapter.normalizePost(pending, ctxFor(e621Adapter));
    expect(post.fileUrl).toBe('');
    expect(post.ext).toBe('jpg');
  });
});

describe('Danbooru bodies that merely contain the word "banned"', () => {
  it('lists posts even though every post carries "is_banned": false', () => {
    const ctx = ctxFor(danbooruAdapter);
    const raw = {
      id: 1,
      rating: 's',
      md5: 'd34e',
      file_ext: 'jpg',
      tag_string: 'solo',
      tag_string_general: 'solo',
      is_banned: false,
      is_pending: false,
      is_flagged: false,
      is_deleted: false,
      file_url: 'https://cdn.donmai.us/original/a.jpg',
      preview_file_url: 'https://cdn.donmai.us/preview/a.jpg',
      created_at: '2020-01-01',
      score: 1,
      source: '',
    };
    const result = danbooruAdapter.parseSearchResponse(httpSnapshot([raw]), { page: 1, limit: 50 }, ctx);
    expect(result.posts).toHaveLength(1);
    expect(result.posts[0]!.fileUrl).toBe('https://cdn.donmai.us/original/a.jpg');
  });
});
