import { BooruError } from '../shared/errors.js';
import type { HttpClient } from '../shared/http.js';
import type {
  ExtensionSettings,
  FailureKind,
  QueueItem,
  QueueItemKind,
  QueueSummary,
  Rating,
  ServerConfig,
} from '../shared/types.js';
import { historyKey, type DownloadHistoryStore } from './history.js';
import { createId, deepClone, isValidHttpUrl } from '../shared/util.js';
import { mirrorLinkId } from './links.js';
import type { MirrorLinkStore } from './link-store.js';
import type { TaskStore } from './task-store.js';
import type { BooruClient } from './client.js';
import type { Downloader } from './downloads.js';
import type { DownloadOutcome } from './downloads.js';
import { buildDownloadPath, buildMirrorPath, fileNameOnly } from './naming.js';
import { createAdapterContext, requireAdapter } from './registry.js';
import type { ServerStore } from './servers.js';
import type { SettingsStore } from './settings.js';
import { STORAGE_KEYS, type StorageArea } from './storage.js';

export interface QueueDeps {
  storage: StorageArea;
  client: BooruClient;
  servers: ServerStore;
  settings: SettingsStore;
  downloader: Downloader;
  /** Optional download notebook: written on success, read by "skip downloaded". */
  history?: DownloadHistoryStore;
  /** Optional mirror-link list: keeps a link row's own status in sync. */
  links?: MirrorLinkStore;
  /** Optional task list: closes a task's run record once its files settle. */
  tasks?: TaskStore;
  http?: HttpClient;
  /** Explicit per-server rate spacing override (defaults to adapter + settings). */
  spacingMs?: number;
  now?: () => number;
}

export interface EnqueueInput {
  serverId: string;
  postId: string;
  label?: string;
  postUrl?: string;
  rating?: Rating | null;
  /** `link` rows download `url` directly; omitted means a normal post row. */
  kind?: QueueItemKind;
  /** The mirror URL of a `link` row. */
  url?: string;
}

/**
 * Minimal shape a caller needs to queue a listing result: the queue itself
 * looks up the server, the adapter and the canonical post.
 */
export interface EnqueueCandidate {
  id: string;
  label?: string;
  postUrl?: string;
  rating?: Rating;
}

/** One collected mirror link, as the Links tab hands it to the queue. */
export interface EnqueueLinkInput {
  url: string;
  label?: string;
  /** The post the link was collected from, kept for the row's link-out. */
  postUrl?: string | null;
  serverId?: string | null;
}

/**
 * De-duplication key for a queue row.
 *
 * Post rows are unique per `serverId:postId`; link rows are unique per URL,
 * because the same file is routinely linked from several posts and from several
 * creators' posts.
 */
export function queueItemKey(item: Pick<QueueItem, 'kind' | 'serverId' | 'postId' | 'url'>): string {
  if (item.kind === 'link') return `link:${item.url ?? ''}`;
  return `${item.serverId}:${item.postId}`;
}

/**
 * Batch download queue.
 *
 * - one worker per concurrency slot, respecting per-server rate limits
 * - every attempt is re-validated against the server's rating filter
 * - state is persisted so a service-worker restart does not lose the queue
 */
export class DownloadQueue {
  private items: QueueItem[] = [];
  private paused = false;
  private running = false;
  private loaded = false;
  private readonly listeners = new Set<(summary: QueueSummary, items: QueueItem[]) => void>();
  private readonly now: () => number;
  /** Rows the user cancelled while a worker was already downloading them. */
  private readonly canceledIds = new Set<string>();

  constructor(private readonly deps: QueueDeps) {
    this.now = deps.now ?? (() => Date.now());
    // Read the persisted rows as soon as the queue exists. Without this an idle
    // worker answered `queue/list` from an empty array until something else
    // touched the queue, so a restart looked like "the list was cleared".
    void this.ensureLoaded();
  }

  // ------------------------------------------------------------------ state

  /**
   * Make sure the persisted rows are in memory.
   *
   * Public because the message router serves `queue/list` synchronously; it
   * awaits this before reading `list()`/`summary()`.
   */
  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const stored = (await this.deps.storage.get<unknown>(STORAGE_KEYS.queue)) as
      | { items?: QueueItem[]; paused?: boolean }
      | null;
    const items = Array.isArray(stored?.items) ? stored.items : [];
    // A service worker restart mid-flight leaves items marked "running"; treat
    // them as pending again so the work is not silently dropped.
    this.items = items.map((item) => ({
      ...item,
      // Rows queued before the rating/media columns existed have no rating, and
      // every row saved before the Links tab existed is a post row.
      kind: item.kind ?? ('post' as const),
      url: item.url ?? null,
      rating: item.rating ?? null,
      status: item.status === 'running' ? ('pending' as const) : item.status,
    }));
    this.paused = stored?.paused ?? false;
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    await this.deps.storage.set(STORAGE_KEYS.queue, { items: this.items, paused: this.paused, updatedAt: new Date().toISOString() });
    this.emit();
  }

  private emit(): void {
    const summary = this.summary();
    const snapshot = this.list();
    this.listeners.forEach((listener) => listener(summary, snapshot));
  }

  onChange(listener: (summary: QueueSummary, items: QueueItem[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  list(): QueueItem[] {
    return this.items.map((item) => deepClone(item));
  }

  summary(): QueueSummary {
    const counts: QueueSummary = {
      pending: 0,
      running: 0,
      done: 0,
      failed: 0,
      skipped: 0,
      canceled: 0,
      total: this.items.length,
      paused: this.paused,
      active: this.running,
    };
    for (const item of this.items) counts[item.status] += 1;
    return counts;
  }

  // --------------------------------------------------------------- mutation

  async enqueue(inputs: EnqueueInput[]): Promise<{ added: number; skipped: number }> {
    await this.ensureLoaded();
    const existing = new Set(
      this.items
        .filter((item) => item.status === 'pending' || item.status === 'running')
        .map((item) => queueItemKey(item)),
    );
    let added = 0;
    let skipped = 0;
    for (const input of inputs) {
      const key = input.kind === 'link' ? `link:${input.url ?? ''}` : `${input.serverId}:${input.postId}`;
      if (existing.has(key)) {
        skipped += 1;
        continue;
      }
      existing.add(key);
      const timestamp = new Date(this.now()).toISOString();
      this.items.push({
        id: createId('q'),
        serverId: input.serverId,
        postId: input.postId,
        label: input.label ?? `post ${input.postId}`,
        postUrl: input.postUrl ?? '',
        kind: input.kind ?? 'post',
        url: input.url ?? null,
        rating: input.rating ?? null,
        status: 'pending',
        attempts: 0,
        error: null,
        errorKind: null,
        filename: null,
        bytes: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      added += 1;
    }
    await this.persist();
    return { added, skipped };
  }

  /**
   * Enqueue collected mirror links.
   *
   * The default `serverId` is the profile the links were collected with; it is
   * provenance, not a requirement - a link row downloads with no server at all
   * (that is the whole point of importing a `.txt` on a fresh profile).
   */
  async enqueueLinks(inputs: readonly EnqueueLinkInput[], defaultServerId = ''): Promise<{ added: number; skipped: number; invalid: number }> {
    const valid = inputs.filter((input) => isValidHttpUrl(input.url));
    const result = await this.enqueue(
      valid.map((input) => ({
        kind: 'link' as const,
        serverId: input.serverId ?? defaultServerId,
        postId: mirrorLinkId(input.url),
        url: input.url,
        label: input.label?.trim() || input.url,
        postUrl: input.postUrl || input.url,
      })),
    );
    return { ...result, invalid: inputs.length - valid.length };
  }

  /** Enqueue every post from a listing result, honouring the rating filter. */
  async enqueuePosts(serverId: string, posts: readonly EnqueueCandidate[]): Promise<{ added: number; skipped: number }> {
    const server = await this.deps.servers.get(serverId);
    if (!server) {
      throw new BooruError(`Unknown server "${serverId}"`, {
        kind: 'unknown',
        hint: 'The profile may have been deleted - refresh the server list and try again.',
      });
    }
    const adapter = requireAdapter(server.siteType);
    const allowed = posts.filter((post) => this.deps.client.isRatingAllowed(server, adapter, post.rating ?? 'unknown'));
    const denied = posts.length - allowed.length;
    const result = await this.enqueue(
      allowed.map((post) => ({
        serverId,
        postId: post.id,
        label: post.label ?? `${server.siteType} #${post.id}`,
        postUrl: post.postUrl,
        rating: post.rating ?? null,
      })),
    );
    // Rating-filtered posts count as skipped so the UI can say "3 skipped".
    return { added: result.added, skipped: result.skipped + denied };
  }

  async cancel(itemId: string): Promise<void> {
    await this.ensureLoaded();
    const item = this.items.find((entry) => entry.id === itemId);
    if (!item || item.status === 'done') return;
    // Remember that this row was cancelled on purpose: the worker's `finally`
    // used to overwrite the status with `done` when the in-flight download
    // finished, so a cancelled row claimed to be saved.
    this.canceledIds.add(itemId);
    item.status = 'canceled';
    item.updatedAt = new Date(this.now()).toISOString();
    // A canceled link row puts its link back to "new" so the Links tab can queue
    // it again with one click.
    if (item.kind === 'link') await this.deps.links?.release([item.postId]);
    await this.persist();
  }

  async retryFailed(): Promise<number> {
    await this.ensureLoaded();
    let requeued = 0;
    for (const item of this.items) {
      if (item.status === 'failed' || item.status === 'skipped') {
        item.status = 'pending';
        item.error = null;
        item.errorKind = null;
        item.attempts = 0;
        item.updatedAt = new Date(this.now()).toISOString();
        requeued += 1;
      }
    }
    await this.persist();
    return requeued;
  }

  async clear(scope: 'completed' | 'failed' | 'all'): Promise<number> {
    await this.ensureLoaded();
    const before = this.items.length;
    if (scope === 'all') {
      this.items = [];
    } else if (scope === 'completed') {
      this.items = this.items.filter((item) => item.status !== 'done');
    } else {
      this.items = this.items.filter((item) => item.status !== 'failed' && item.status !== 'skipped');
    }
    await this.persist();
    return before - this.items.length;
  }

  /** Drop specific rows (the panel's "Remove selected"), whatever their status. */
  async remove(itemIds: readonly string[]): Promise<number> {
    await this.ensureLoaded();
    const wanted = new Set(itemIds);
    const before = this.items.length;
    const removed = this.items.filter((item) => wanted.has(item.id));
    this.items = this.items.filter((item) => !wanted.has(item.id));
    // Removing a queued link row releases the link itself; the collected list in
    // the Links tab is a separate list and keeps the URL.
    const linkIds = removed.filter((item) => item.kind === 'link').map((item) => item.postId);
    if (linkIds.length) await this.deps.links?.release(linkIds);
    await this.persist();
    return before - this.items.length;
  }

  async pause(): Promise<void> {
    await this.ensureLoaded();
    this.paused = true;
    await this.persist();
  }

  async resume(): Promise<void> {
    await this.ensureLoaded();
    this.paused = false;
    await this.persist();
  }

  // ---------------------------------------------------------------- running

  /**
   * Process pending items until the queue is empty or paused.
   *
   * `onlyIds` restricts the run to the ticked rows (the panel's "Download
   * selected"); every other pending row is left untouched for later.
   */
  async run(options: { onlyIds?: readonly string[] } = {}): Promise<QueueSummary> {
    await this.ensureLoaded();
    if (this.running) return this.summary();
    this.paused = false;
    this.running = true;
    this.emit();
    const settings = await this.deps.settings.get();
    const concurrency = Math.max(1, Math.min(settings.maxConcurrency, 8));
    const only = options.onlyIds ? new Set(options.onlyIds) : null;

    try {
      const workers = Array.from({ length: concurrency }, () => this.worker(settings, only));
      await Promise.all(workers);
    } finally {
      this.running = false;
      await this.persist();
    }
    return this.summary();
  }

  private async worker(settings: ExtensionSettings, only: Set<string> | null): Promise<void> {
    for (;;) {
      if (this.paused) return;
      const next = this.items.find((item) => item.status === 'pending' && (!only || only.has(item.id)));
      if (!next) return;
      next.status = 'running';
      next.attempts += 1;
      this.canceledIds.delete(next.id);
      next.updatedAt = new Date(this.now()).toISOString();
      this.emit();

      try {
        const outcome = await this.processItem(next, settings);
        if (this.canceledIds.has(next.id)) {
          // The download may well have finished, but the user said stop: record
          // what happened without claiming the row succeeded.
          next.status = 'canceled';
          next.filename = null;
          next.bytes = null;
          await this.syncLinkRow(next, 'new', { error: 'Cancelled while downloading' });
          continue;
        }
        next.status = 'done';
        next.filename = outcome.filename;
        next.bytes = outcome.bytes;
        next.error = null;
        next.errorKind = null;
        await this.syncLinkRow(next, 'done', { filename: outcome.filename, bytes: outcome.bytes, error: null });
      } catch (error) {
        const booruError =
          error instanceof BooruError ? error : new BooruError(error instanceof Error ? error.message : String(error), { kind: 'unknown' });
        next.status = booruError.kind === 'unsupported-site' ? 'skipped' : 'failed';
        next.error = booruError.message;
        next.errorKind = booruError.kind as FailureKind;
        await this.syncLinkRow(next, next.status === 'skipped' ? 'new' : 'failed', {
          error: booruError.message,
          attempts: next.attempts,
        });
      } finally {
        next.updatedAt = new Date(this.now()).toISOString();
        await this.persist();
      }
    }
  }

  /** Keep the Links tab's copy of a link's state in step with the queue row. */
  private async syncLinkRow(
    item: QueueItem,
    status: 'done' | 'failed' | 'new',
    patch: { filename?: string | null; bytes?: number | null; error?: string | null; attempts?: number },
  ): Promise<void> {
    if (item.kind !== 'link' || !item.url || !this.deps.links) return;
    try {
      await this.deps.links.mark(item.postId, status, {
        ...(patch.filename !== undefined ? { filename: patch.filename } : {}),
        ...(patch.bytes !== undefined ? { bytes: patch.bytes } : {}),
        error: patch.error ?? null,
        ...(patch.attempts !== undefined ? { attempts: patch.attempts } : {}),
      });
      // A task owns a set of links; when the last of them stops waiting, the
      // task's newest run is closed so "how did that pass go?" is answerable.
      if (this.deps.tasks) {
        const links = await this.deps.links.list();
        await this.deps.tasks.noteLinkSettled(item.postId, links);
      }
    } catch {
      /* non-fatal: the file (or the failure) is already real either way */
    }
  }

  /**
   * Download one collected mirror link.
   *
   * No server, no adapter and no rating: the URL is off-site by construction
   * (that is why it was collected), so the browser's downloader owns it. Hosts
   * that answer with an HTML interstitial (Drive folders, Mega landing pages)
   * fail honestly - the row keeps the message and the exported `.txt` stays the
   * reliable path for a dedicated download manager.
   */
  private async processLinkItem(item: QueueItem, settings: ExtensionSettings): Promise<{ filename: string; bytes: number | null }> {
    const url = item.url ?? '';
    if (!isValidHttpUrl(url)) {
      throw new BooruError(`"${url}" is not a downloadable http(s) URL`, {
        kind: 'parse-failure',
        hint: 'Remove the row, or fix the link in the exported .txt and import it again.',
      });
    }
    const stored = (await this.deps.links?.byId(item.postId)) ?? null;
    const server = item.serverId ? await this.deps.servers.get(item.serverId) : null;
    const path = buildMirrorPath({
      url,
      provider: stored?.provider ?? null,
      siteType: server?.siteType ?? stored?.siteType ?? null,
      // A stored filename is a full mirror path; feeding it back would nest the
      // old `mirrors/...` path inside the new file name on every re-download.
      filename: stored?.filename ? fileNameOnly(stored.filename) : null,
      settings: { mirrorFolderTemplate: settings.mirrorFolderTemplate },
      now: new Date(this.now()),
    });
    const outcome = await this.deps.downloader.download({
      url,
      filename: path.fullPath,
      conflictAction: settings.duplicateBehaviour === 'overwrite' ? 'overwrite' : 'uniquify',
    });
    const verified = await this.verifyDownload(outcome);
    return { filename: path.fullPath, bytes: verified.bytes };
  }

  /**
   * Wait for the browser to say how the transfer ended.
   *
   * `chrome.downloads.download()` resolves when the transfer *starts*, so without
   * this step a Mega landing page, a 404 error page or a half-finished file all
   * look like a saved post. Downloaders that cannot report completion (recorders,
   * the browser preview) return `unverified` and are taken at their word.
   */
  private async verifyDownload(outcome: DownloadOutcome): Promise<{ bytes: number | null; mime: string | null }> {
    const completion = await this.deps.downloader.whenComplete?.(outcome);
    if (!completion || completion.state === 'unverified') {
      return { bytes: outcome.bytes ?? null, mime: null };
    }
    if (completion.state === 'failed') {
      throw new BooruError(completion.error, { kind: completion.kind, hint: completion.hint ?? null });
    }
    return { bytes: completion.bytes ?? outcome.bytes ?? null, mime: completion.mime };
  }

  private async processItem(item: QueueItem, settings: ExtensionSettings): Promise<{ filename: string; bytes: number | null }> {
    if (item.kind === 'link') return this.processLinkItem(item, settings);
    // A deleted profile means the work cannot ever succeed: mark it skipped so
    // it does not keep retrying.
    const known = await this.deps.servers.get(item.serverId);
    if (!known) {
      throw new BooruError(`Server profile for "${item.label}" no longer exists`, {
        kind: 'unsupported-site',
        hint: 'Re-add the server, then re-queue the post.',
      });
    }
    const { server, adapter } = await this.deps.client.resolve(item.serverId);
    const post = await this.deps.client.getPost(server.id, item.postId);

    if (settings.enforceRatingFilterOnDownload && !this.deps.client.isRatingAllowed(server, adapter, post.rating)) {
      throw new BooruError(
        `Skipped: rating "${post.rating}" is not allowed by this server's filter`,
        { kind: 'incomplete-config', hint: 'Enable the rating in the server config or turn off rating enforcement in Settings.' },
      );
    }
    if (!post.fileUrl) {
      throw new BooruError(`Post ${post.id} has no downloadable file`, { kind: 'parse-failure', status: null });
    }

    const path = buildDownloadPath({
      post,
      server,
      settings: {
        folderTemplate: settings.folderTemplate,
        filenameTemplate: settings.filenameTemplate,
        maxTagsInFilename: settings.maxTagsInFilename,
        tagSeparator: settings.tagSeparator,
      },
    });

    const target = settings.filePreference === 'sample' && post.sampleUrl ? post.sampleUrl : post.fileUrl;
    const outcome = await this.deps.downloader.download({
      url: target,
      filename: path.fullPath,
      conflictAction: settings.duplicateBehaviour === 'overwrite' ? 'overwrite' : 'uniquify',
    });
    // Only a transfer the browser finished counts as saved; a landing page or an
    // interrupted file must not enter the history the listing skips by.
    const verified = await this.verifyDownload(outcome);
    // Remember the success so the listing can skip this post next time. A history
    // failure must never fail the download itself.
    if (this.deps.history) {
      try {
        await this.deps.history.add({
          key: historyKey(server.id, post.id),
          serverId: server.id,
          siteType: server.siteType,
          postId: post.id,
          label: item.label,
          filename: path.fullPath,
          postUrl: post.postUrl,
          bytes: verified.bytes,
          at: new Date(this.now()).toISOString(),
        });
      } catch {
        /* non-fatal: the file is on disk either way */
      }
    }
    return { filename: path.fullPath, bytes: verified.bytes };
  }
}

/** Minimum spacing between requests to one server, per adapter + settings. */
export function requestSpacingFor(server: ServerConfig, settings: ExtensionSettings, adapterMinIntervalMs: number): number {
  return Math.max(settings.minRequestIntervalMs, adapterMinIntervalMs);
}

/** Helper used by the service worker to build an adapter context for a server. */
export async function contextForServer(server: ServerConfig, settings: ExtensionSettings) {
  return createAdapterContext(requireAdapter(server.siteType), server, settings);
}
