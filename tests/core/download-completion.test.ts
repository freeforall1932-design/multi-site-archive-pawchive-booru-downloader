/**
 * Download completion.
 *
 * `chrome.downloads.download()` resolves when the transfer starts, so the queue
 * used to mark a row `done` before a byte arrived. That made a Mega landing page,
 * a 404 error page and an interrupted file all look like saved posts - and the
 * false success went into the history the listing skips by. These tests pin the
 * follow-up: `whenComplete()` reads `onChanged`, and the queue turns a bad ending
 * into a failed row.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  ChromeDownloader,
  RecordingDownloader,
  type ChromeDownloadsApi,
  type DownloadCompletion,
  type Downloader,
  type DownloadItemLike,
  type DownloadOutcome,
  type DownloadRequest,
} from '../../src/core/downloads.js';
import type { MirrorLink } from '../../src/shared/types.js';
import { DownloadQueue } from '../../src/core/queue.js';
import { MirrorLinkStore } from '../../src/core/link-store.js';
import { DownloadHistoryStore, SearchHistoryStore } from '../../src/core/history.js';
import { TaskStore } from '../../src/core/task-store.js';
import { ServerStore } from '../../src/core/servers.js';
import { SettingsStore } from '../../src/core/settings.js';
import { MemoryStorageArea } from '../../src/core/storage.js';
import { BooruClient } from '../../src/core/client.js';
import { ValidationService } from '../../src/core/validation.js';
import { HttpClient } from '../../src/shared/http.js';
import { registerBuiltinAdapters } from '../../src/adapters/index.js';
import { createRouter } from '../../src/core/router.js';
import { e621Server } from '../helpers.js';
import { mirrorLinkId } from '../../src/core/links.js';

registerBuiltinAdapters();

type Listener = (delta: { id: number; state?: { current?: string }; error?: { current?: string } }) => void;

/** A stand-in for `chrome.downloads` that the test drives by hand. */
class FakeDownloads implements ChromeDownloadsApi {
  readonly listeners = new Set<Listener>();
  items = new Map<number, DownloadItemLike>();
  nextId = 1;

  readonly onChanged = {
    addListener: (listener: Listener) => {
      this.listeners.add(listener);
    },
    removeListener: (listener: Listener) => {
      this.listeners.delete(listener);
    },
  };

  async download(): Promise<number> {
    const id = this.nextId++;
    this.items.set(id, { id, state: 'in_progress' });
    queueMicrotask(() => this.items.set(id, { ...this.items.get(id)!, state: 'in_progress' }));
    return id;
  }

  async search(query: { id?: number }): Promise<DownloadItemLike[]> {
    const item = query.id === undefined ? undefined : this.items.get(query.id);
    return item ? [item] : [];
  }

  /** Finish a download and notify listeners, like Chrome does. */
  finish(id: number, patch: Partial<DownloadItemLike>): void {
    this.items.set(id, { ...this.items.get(id)!, state: 'complete', ...patch });
    for (const listener of [...this.listeners]) listener({ id, state: { current: 'complete' } });
  }

  interrupt(id: number, error: string): void {
    this.items.set(id, { ...this.items.get(id)!, state: 'interrupted', error });
    for (const listener of [...this.listeners]) listener({ id, error: { current: error } });
  }
}

function chromeDownloader(downloads: FakeDownloads): ChromeDownloader {
  return new ChromeDownloader({
    downloads,
    createObjectUrl: (blob) => `blob:fake/${String(blob.size)}`,
    revokeObjectUrl: () => undefined,
  });
}

const started: DownloadOutcome = { downloadId: 1, viaFallback: false, bytes: null };

describe('ChromeDownloader.whenComplete', () => {
  it('reports a download that already finished before the listener was attached', async () => {
    const downloads = new FakeDownloads();
    downloads.items.set(1, { id: 1, state: 'complete', filename: '/downloads/booru/1.jpg', bytesReceived: 2048, mime: 'image/jpeg' });
    const completion = await chromeDownloader(downloads).whenComplete(started);
    expect(completion).toEqual({ state: 'complete', filename: '/downloads/booru/1.jpg', bytes: 2048, mime: 'image/jpeg' });
  });

  it('waits for onChanged instead of assuming the transfer finished at request time', async () => {
    const downloads = new FakeDownloads();
    const downloader = chromeDownloader(downloads);
    const id = await downloads.download();
    const pending = downloader.whenComplete({ downloadId: id, viaFallback: false, bytes: null });
    downloads.finish(id, { bytesReceived: 4096, mime: 'video/mp4' });
    const completion = await pending;
    expect(completion.state).toBe('complete');
    expect(completion.state === 'complete' && completion.bytes).toBe(4096);
    // The listener must be removed: a leaked listener would fire on every later
    // download in the same worker.
    expect(downloads.listeners.size).toBe(0);
  });

  it('fails the row when the browser interrupted the transfer', async () => {
    const downloads = new FakeDownloads();
    const downloader = chromeDownloader(downloads);
    const id = await downloads.download();
    const pending = downloader.whenComplete({ downloadId: id, viaFallback: false, bytes: null });
    downloads.interrupt(id, 'SERVER_FORBIDDEN');
    const completion = await pending;
    expect(completion.state).toBe('failed');
    if (completion.state !== 'failed') throw new Error('expected a failure');
    expect(completion.kind).toBe('blocked');
    expect(completion.error).toContain('SERVER_FORBIDDEN');
  });

  it('treats a saved web page as a failed download, not a saved file', async () => {
    const downloads = new FakeDownloads();
    const downloader = chromeDownloader(downloads);
    const id = await downloads.download();
    const pending = downloader.whenComplete({ downloadId: id, viaFallback: false, bytes: null });
    downloads.finish(id, { bytesReceived: 900, mime: 'text/html; charset=utf-8' });
    const completion = await pending;
    expect(completion.state).toBe('failed');
    if (completion.state !== 'failed') throw new Error('expected a failure');
    expect(completion.kind).toBe('parse-failure');
    expect(completion.error).toMatch(/web page/i);
    expect(completion.hint).toMatch(/real file/i);
  });

  it('does not call a slow transfer a failure', async () => {
    const downloads = new FakeDownloads();
    const downloader = chromeDownloader(downloads);
    const id = await downloads.download();
    const completion = await downloader.whenComplete({ downloadId: id, viaFallback: false, bytes: null }, { timeoutMs: 100 });
    expect(completion.state).toBe('unverified');
    expect(downloads.listeners.size).toBe(0);
  });

  it('answers "unverified" where no downloads API exists (browser preview)', async () => {
    const downloader = new ChromeDownloader({});
    await expect(downloader.whenComplete(started)).resolves.toMatchObject({ state: 'unverified' });
  });
});

function blankLink(): MirrorLink {
  const now = new Date().toISOString();
  return {
    id: 'blank',
    url: 'https://example.com/x',
    host: 'example.com',
    provider: 'example.com',
    serverId: null,
    siteType: null,
    postId: null,
    postTitle: null,
    postUrl: null,
    creator: null,
    addedAt: now,
    status: 'new',
    attempts: 0,
    error: null,
    filename: null,
    bytes: null,
    updatedAt: now,
  };
}

/** A downloader whose outcome is a scripted completion. */
class ScriptedDownloader implements Downloader {
  readonly requests: DownloadRequest[] = [];
  constructor(private readonly completion: DownloadCompletion) {}
  async download(request: DownloadRequest): Promise<DownloadOutcome> {
    this.requests.push(request);
    return { downloadId: 7, viaFallback: false, bytes: 12 };
  }
  async whenComplete(): Promise<DownloadCompletion> {
    return this.completion;
  }
}

function linkQueue(downloader: Downloader, area = new MemoryStorageArea()) {
  const settings = new SettingsStore(area);
  const servers = new ServerStore(area);
  const http = new HttpClient({
    fetchImpl: async () => new Response('[]', { status: 200 }),
    maxRetries: 1,
    sleepImpl: async () => undefined,
  });
  const client = new BooruClient({ servers, settings, http, validation: new ValidationService(http) });
  const history = new DownloadHistoryStore(area);
  const links = new MirrorLinkStore(area);
  const tasks = new TaskStore(area);
  const queue = new DownloadQueue({ storage: area, client, servers, settings, downloader, history, links, tasks });
  const router = createRouter({
    client,
    queue,
    servers,
    settings,
    downloader,
    storage: area,
    history,
    searches: new SearchHistoryStore(area),
    links,
    tasks,
    environment: 'extension',
    version: 'test',
  });
  return { area, settings, servers, queue, links, history, router, client };
}

describe('queue rows follow the real download', () => {
  it('marks a link row failed with the browser’s reason instead of done', async () => {
    const downloader = new ScriptedDownloader({
      state: 'failed',
      kind: 'parse-failure',
      error: 'The link answered with a web page (text/html), not a file',
      hint: 'Open the link in a tab and copy the real file address.',
    });
    const { queue, links } = linkQueue(downloader);
    const url = 'https://mega.nz/file/abc#key';
    // A collected link, so the Links tab row must follow the queue row too.
    await links.add([{ ...blankLink(), id: mirrorLinkId(url), url, host: 'mega.nz', provider: 'Mega' }]);
    await queue.enqueueLinks([{ url, label: 'mega folder page' }]);
    await queue.run();

    const row = queue.list()[0]!;
    expect(row.status).toBe('failed');
    expect(row.errorKind).toBe('parse-failure');
    expect(row.error).toMatch(/web page/i);
    const stored = (await links.list())[0]!;
    expect(stored.status).toBe('failed');
    expect(stored.error).toMatch(/web page/i);
  });

  it('takes the byte count from the finished download, not the request', async () => {
    const downloader = new ScriptedDownloader({ state: 'complete', filename: null, bytes: 987_654, mime: 'image/png' });
    const { queue } = linkQueue(downloader);
    await queue.enqueueLinks([{ url: 'https://pixeldrain.com/u/abc', label: 'pixeldrain' }]);
    await queue.run();
    expect(queue.list()[0]?.status).toBe('done');
    expect(queue.list()[0]?.bytes).toBe(987_654);
  });

  it('re-downloading a stored link reuses the bare filename instead of nesting the old path', async () => {
    const downloader = new ScriptedDownloader({ state: 'complete', filename: null, bytes: 1, mime: null });
    const { queue, links } = linkQueue(downloader);
    const url = 'https://mega.nz/file/abc#key';
    await links.add([
      {
        ...blankLink(),
        id: mirrorLinkId(url),
        url,
        host: 'mega.nz',
        provider: 'Mega',
        status: 'failed',
        attempts: 1,
        error: 'previous attempt failed',
        filename: 'mirrors/mega/Old Export - 001.zip',
        bytes: 0,
      },
    ]);
    const stored = (await links.list())[0]!;
    await queue.enqueueLinks([{ url: stored.url, label: 'retry' }]);
    await queue.run();
    expect(downloader.requests).toHaveLength(1);
    const filename = downloader.requests[0]!.filename;
    expect(filename).not.toContain('mirrors_mega');
    expect(filename.endsWith('.zip')).toBe(true);
    expect(filename.split('/').pop()).toBe('Old Export - 001.zip');
  });

  it('leaves a real post out of the history when the transfer failed', async () => {
    const downloader: Downloader & { completion: DownloadCompletion } = Object.assign(
      new RecordingDownloader(),
      { completion: { state: 'failed' as const, kind: 'network-failure' as const, error: 'The browser interrupted the download (NETWORK_FAILED)' } },
    );
    const area = new MemoryStorageArea();
    const settings = new SettingsStore(area);
    const servers = new ServerStore(area);
    const http = new HttpClient({
      fetchImpl: async () => new Response('[]', { status: 200 }),
      maxRetries: 1,
      sleepImpl: async () => undefined,
    });
    const client = new BooruClient({ servers, settings, http, validation: new ValidationService(http) });
    const history = new DownloadHistoryStore(area);
    const links = new MirrorLinkStore(area);
    const queue = new DownloadQueue({
      storage: area,
      client,
      servers,
      settings,
      downloader,
      history,
      links,
      tasks: new TaskStore(area),
    });
    const server = e621Server();
    await servers.save(server);

    await queue.enqueuePosts(server.id, [
      { id: '700001', label: 'post 700001', postUrl: 'https://e621.net/posts/700001', rating: 'safe' },
    ]);
    const spy = vi.spyOn(client, 'getPost').mockResolvedValue({
      id: '700001',
      siteType: 'e621',
      postUrl: 'https://e621.net/posts/700001',
      fileUrl: 'https://static1.e621.net/data/aa/bb/cccc.png',
      previewUrl: null,
      sampleUrl: null,
      isVideo: false,
      rating: 'safe',
      tags: ['canine'],
      artistTags: ['someone'],
      characterTags: [],
      score: 1,
      favorites: 0,
      width: 100,
      height: 100,
      fileExt: 'png',
      md5: null,
      source: null,
      createdAt: null,
    } as never);

    await queue.run();
    expect(spy).toHaveBeenCalled();
    expect(queue.list()[0]?.status).toBe('failed');
    expect(await history.list()).toHaveLength(0);
  });
});
