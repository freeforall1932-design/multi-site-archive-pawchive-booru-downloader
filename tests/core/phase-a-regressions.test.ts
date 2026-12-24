/**
 * Phase-A regressions: bounded rescans, batched link collection, comma-syntax
 * queries, imported lists that name their file on the same line, and a bounded
 * Retry-After.
 */
import { describe, expect, it, vi } from 'vitest';
import { createHarness, e621Server, jsonResponse } from '../helpers.js';
import { HttpClient } from '../../src/shared/http.js';
import { MAX_RETRY_AFTER_MS, parseRetryAfter } from '../../src/shared/http.js';
import { composeSearchTags, querySeparatorFor } from '../../src/core/search.js';
import { parseLinkExport } from '../../src/core/links.js';
import type { UiRequest } from '../../src/core/messages.js';

type Harness = ReturnType<typeof createHarness>;

async function ok<T = any>(harness: Harness, request: UiRequest): Promise<T> {
  const response = await harness.router(request);
  if (!response.ok) throw new Error(`expected ok, got ${JSON.stringify(response.error)}`);
  return response.data as T;
}

// ------------------------------------------------------------------ rescanning

describe('rescan keeps inside the service worker’s lifetime', () => {
  it('stops at the time budget and says more posts remain', async () => {
    const harness = createHarness({ settings: { minRequestIntervalMs: 0 } });
    const server = await harness.servers.save(e621Server());
    const begun = await ok<{ task: { task: { id: string } } }>(harness, {
      type: 'tasks/begin',
      payload: { serverId: server.id, query: 'artist:someone' },
    });
    const taskId = begun.task.task.id;

    // Five posts the task has never seen. Every payload read costs 30 s of
    // (mocked) wall clock, so a 1 s budget must end the pass after the first.
    let clock = Date.now();
    const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const posts = Array.from({ length: 5 }, (_, index) => ({
      id: `p${index + 1}`,
      postUrl: `https://e621.net/posts/${index + 1}`,
    }));
    const search = vi
      .spyOn(harness.client, 'search')
      .mockResolvedValue({ posts, hasMore: false, totalCount: 5, page: 1 } as never);
    const getPostPayload = vi.spyOn(harness.client, 'getPostPayload').mockImplementation(async (_server, postId) => {
      clock += 30_000;
      return { source: `https://mega.nz/file/${postId}` } as never;
    });

    try {
      const first = await ok<{ scannedPosts: number; added: number; hasMore: boolean }>(harness, {
        type: 'tasks/rescan',
        payload: { taskId, maxPosts: 200, timeBudgetMs: 1_000 },
      });
      expect(first.scannedPosts).toBe(1);
      expect(first.added).toBe(1);
      expect(first.hasMore).toBe(true);
      expect(getPostPayload).toHaveBeenCalledTimes(1);

      // The next slice picks up where the first stopped instead of re-reading
      // the whole creator.
      getPostPayload.mockImplementation(async (_server, postId) => ({ source: `https://mega.nz/file/${postId}` }) as never);
      const second = await ok<{ scannedPosts: number; added: number; hasMore: boolean }>(harness, {
        type: 'tasks/rescan',
        payload: { taskId, maxPosts: 200, timeBudgetMs: 1_000 },
      });
      expect(second.scannedPosts).toBe(4);
      expect(second.added).toBe(4);
      expect(second.hasMore).toBe(false);
      expect(search).toHaveBeenCalled();
    } finally {
      now.mockRestore();
      search.mockRestore();
      getPostPayload.mockRestore();
    }
  });
});

// ---------------------------------------------------------------- link batches

describe('link collection writes once per batch, not once per post', () => {
  it('harvests several posts with a single storage write', async () => {
    const harness = createHarness({ settings: { minRequestIntervalMs: 0 } });
    const server = await harness.servers.save(e621Server());
    vi.spyOn(harness.client, 'getPostPayload').mockImplementation(
      async (_server, postId) => ({ description: `<a href="https://mega.nz/file/${postId}">x</a>` }) as never,
    );

    const batch = await ok<{ added: Array<{ url: string }>; failed: number }>(harness, {
      type: 'links/scanPosts',
      payload: {
        serverId: server.id,
        posts: [
          { id: 'p1', postUrl: 'https://e621.net/posts/1', label: 'one' },
          { id: 'p2', postUrl: 'https://e621.net/posts/2', label: 'two' },
          { id: 'p3', postUrl: 'https://e621.net/posts/3', label: 'three' },
        ],
        creator: 'someone',
      },
    });
    expect(batch.failed).toBe(0);
    expect(batch.added).toHaveLength(3);

    // One post per message wrote the whole link list every time; the batch must
    // not.
    const area = createHarness({ settings: { minRequestIntervalMs: 0 } });
    const other = await area.servers.save(e621Server());
    const setSpy = vi.spyOn(area.area, 'set');
    vi.spyOn(area.client, 'getPostPayload').mockImplementation(
      async (_server, postId) => ({ description: `<a href="https://mega.nz/file/${postId}">x</a>` }) as never,
    );
    for (const id of ['p1', 'p2', 'p3']) {
      await ok(area, {
        type: 'links/scanPost',
        payload: { serverId: other.id, postId: id, postUrl: `https://e621.net/posts/${id}` },
      });
    }
    const perPostWrites = setSpy.mock.calls.length;
    setSpy.mockClear();
    await ok(area, {
      type: 'links/scanPosts',
      payload: {
        serverId: other.id,
        posts: [
          { id: 'q1' },
          { id: 'q2' },
          { id: 'q3' },
        ],
      },
    });
    expect(setSpy.mock.calls.length).toBeLessThan(perPostWrites);
  });
});

// ------------------------------------------------------- comma-syntax queries

describe('comma-syntax sites keep their separators', () => {
  it('knows which site types separate terms with commas', () => {
    expect(querySeparatorFor('derpibooru')).toBe('comma');
    expect(querySeparatorFor('hydrus')).toBe('comma');
    expect(querySeparatorFor('e621')).toBe('space');
    expect(querySeparatorFor(null)).toBe('space');
  });

  it('does not split a comma-syntax tag on its own spaces', () => {
    const composed = composeSearchTags({
      tags: 'safe, twilight sparkle',
      blacklist: 'gore',
      separator: 'comma',
    });
    expect(composed.tags).toBe('safe, twilight sparkle, -gore');
  });

  it('still splits whitespace for space-syntax sites', () => {
    const composed = composeSearchTags({ tags: 'cat solo', blacklist: 'gore' });
    expect(composed.tags).toBe('cat solo -gore');
  });
});

// ----------------------------------------------------------- imported lists

describe('an exported/hand-written list keeps every line', () => {
  it('reads a URL that shares its line with a label', () => {
    const parsed = parseLinkExport(
      [
        '# Post: Wolf - Part 2 — https://e621.net/posts/1',
        'Pack 1: https://mega.nz/file/aaa',
        'Pack 2 - https://mega.nz/file/bbb',
        'https://catbox.moe/x.psd',
      ].join('\n'),
    );
    expect(parsed.links).toHaveLength(3);
    expect(parsed.links).toContain('https://mega.nz/file/aaa');
    expect(parsed.links).toContain('https://mega.nz/file/bbb');
    // The dash in the title is part of the title.
    expect(parsed.contexts.get('https://mega.nz/file/aaa')?.postTitle).toBe('Wolf - Part 2');
  });
});

// ------------------------------------------------------------------ Retry-After

describe('Retry-After cannot park the queue forever', () => {
  it('caps a day-long Retry-After at five minutes', () => {
    expect(parseRetryAfter(new Headers({ 'retry-after': '86400' }))).toBe(MAX_RETRY_AFTER_MS);
    expect(parseRetryAfter(new Headers({ 'retry-after': '30' }))).toBe(30_000);
  });

  it('uses the capped value as the retry delay', async () => {
    const sleeps: number[] = [];
    const http = new HttpClient({
      maxRetries: 2,
      retryBaseDelayMs: 1,
      sleepImpl: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: async () => jsonResponse({ message: 'slow down' }, 429, { 'retry-after': '86400' }),
    });
    const response = await http.request({ url: 'https://e621.net/posts.json' });
    expect(response.status).toBe(429);
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBe(MAX_RETRY_AFTER_MS);
  });

  it('lets the worker change the retry budget at runtime (Settings → Retries)', () => {
    const http = new HttpClient({ maxRetries: 3 });
    expect(http.retries).toBe(3);
    http.setMaxRetries(7);
    expect(http.retries).toBe(7);
    http.setMaxRetries(0);
    expect(http.retries).toBe(1);
  });
});
