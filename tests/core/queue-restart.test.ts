/**
 * Queue persistence and cancellation.
 *
 * Two reported symptoms are covered here:
 *  - after a service-worker restart the persisted rows were invisible
 *    (`queue/list` answered from an empty array until something else touched the
 *    queue), and
 *  - a row cancelled mid-download ended up marked `done`.
 */
import { describe, expect, it } from 'vitest';
import { registerBuiltinAdapters } from '../../src/adapters/index.js';
import { BooruClient } from '../../src/core/client.js';
import { DownloadHistoryStore, SearchHistoryStore } from '../../src/core/history.js';
import { MirrorLinkStore } from '../../src/core/link-store.js';
import { DownloadQueue } from '../../src/core/queue.js';
import { TaskStore } from '../../src/core/task-store.js';
import { createRouter } from '../../src/core/router.js';
import { ServerStore } from '../../src/core/servers.js';
import { SettingsStore } from '../../src/core/settings.js';
import { MemoryStorageArea } from '../../src/core/storage.js';
import { ValidationService } from '../../src/core/validation.js';
import type { Downloader, DownloadOutcome, DownloadRequest } from '../../src/core/downloads.js';
import { HttpClient } from '../../src/shared/http.js';

registerBuiltinAdapters();

/** A downloader whose calls stay in flight until the test releases them. */
class GatedDownloader implements Downloader {
  private gate: Promise<void> = Promise.resolve();
  private release = () => {};
  readonly started: string[] = [];

  hold(): void {
    this.gate = new Promise<void>((resolve) => {
      this.release = resolve;
    });
  }

  letGo(): void {
    this.release();
  }

  async download(request: DownloadRequest): Promise<DownloadOutcome> {
    this.started.push(request.url);
    await this.gate;
    return { downloadId: 1, viaFallback: false, bytes: 12 };
  }

  async start(): Promise<DownloadOutcome> {
    return this.download({ url: 'https://example.com/x', filename: 'x' } as DownloadRequest);
  }
}

function graph(downloader: Downloader = new GatedDownloader(), area = new MemoryStorageArea()) {
  const settings = new SettingsStore(area);
  const servers = new ServerStore(area);
  const http = new HttpClient({ fetchImpl: async () => new Response('[]', { status: 200 }), maxRetries: 1, sleepImpl: async () => undefined });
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
  return { area, settings, servers, queue, links, history, router };
}

describe('queue state survives a restart', () => {
  it('a brand-new queue answers queue/list with the persisted rows', async () => {
    const first = graph();
    await first.queue.enqueueLinks([
      { url: 'https://mega.nz/file/a#key', label: 'A' },
      { url: 'https://pixeldrain.com/u/b', label: 'B' },
    ]);

    // Simulate a worker restart: a fresh graph on the same storage.
    const second = graph(new GatedDownloader(), first.area);
    const listed = (await second.router({ type: 'queue/list' })) as { ok: boolean; data?: { items: unknown[]; summary: { pending: number } } };
    expect(listed.ok).toBe(true);
    expect(listed.data?.items).toHaveLength(2);
    expect(listed.data?.summary.pending).toBe(2);
  });
});

describe('cancelling a running row', () => {
  it('keeps the row cancelled instead of flipping it to done', async () => {
    const downloader = new GatedDownloader();
    const { queue, router } = graph(downloader);
    await queue.enqueueLinks([{ url: 'https://mega.nz/file/slow', label: 'slow' }]);
    const row = queue.list()[0]!;

    downloader.hold();
    const running = queue.run();
    // Wait until the worker has picked the row up.
    for (let attempt = 0; attempt < 50 && queue.summary().running === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await router({ type: 'queue/cancel', payload: { itemId: row.id } });
    downloader.letGo();
    await running;

    const after = queue.list()[0]!;
    expect(after.status).toBe('canceled');
    expect(after.filename).toBeNull();
  });
});
