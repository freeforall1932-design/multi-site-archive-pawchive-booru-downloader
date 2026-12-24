import { BooruError } from '../shared/errors.js';
import type { FailureKind } from '../shared/types.js';
import { safeUrl } from '../shared/util.js';

export interface DownloadRequest {
  url: string;
  /** Path relative to the browser's download directory. */
  filename: string;
  /** Avoid clobbering an existing file (default: uniquify). */
  conflictAction?: 'uniquify' | 'overwrite' | 'prompt';
  /** Abort signal used by queue cancellation. */
  signal?: AbortSignal;
}

export interface DownloadOutcome {
  downloadId: number | null;
  /** True when the direct download failed and the bytes were fetched then saved. */
  viaFallback: boolean;
  bytes: number | null;
}

/**
 * What the browser finally did with a download.
 *
 * "Chrome accepted the request" is not "the file is on disk": a Mega or Drive
 * link answers with a landing page, a 404 saves an error page, and an interrupted
 * transfer leaves a partial file. `download()` only starts the job; `whenComplete`
 * reports how it ended.
 */
export type DownloadCompletion =
  | { state: 'complete'; filename: string | null; bytes: number | null; mime: string | null }
  | { state: 'failed'; error: string; kind: FailureKind; hint?: string | null }
  /** The browser never told us (no downloads API, or the transfer outlived the timeout). */
  | { state: 'unverified'; note: string };

export interface Downloader {
  download(request: DownloadRequest): Promise<DownloadOutcome>;
  /** Follow a started download to its end. Optional: recorders and tests may omit it. */
  whenComplete?(outcome: DownloadOutcome, options?: { timeoutMs?: number }): Promise<DownloadCompletion>;
}

/** The slice of `chrome.downloads` this module uses (injectable for tests). */
export interface ChromeDownloadsApi {
  download(options: Record<string, unknown>): Promise<number>;
  search(query: Record<string, unknown>): Promise<DownloadItemLike[]>;
  onChanged: {
    addListener(listener: (delta: DownloadDeltaLike) => void): void;
    removeListener(listener: (delta: DownloadDeltaLike) => void): void;
  };
}

export interface DownloadItemLike {
  id: number;
  state?: 'in_progress' | 'interrupted' | 'complete';
  error?: string;
  filename?: string;
  bytesReceived?: number;
  fileSize?: number;
  mime?: string;
  danger?: string;
}

export interface DownloadDeltaLike {
  id: number;
  state?: { current?: string };
  error?: { current?: string };
}

/** Extensions that must never arrive as a saved web page. */
const PAGE_MIME = /^text\/html|application\/xhtml\+xml|application\/json|text\/plain/i;

/** Records downloads instead of touching the filesystem (tests + browser preview). */
export class RecordingDownloader implements Downloader {
  readonly log: Array<{ url: string; filename: string; at: string }> = [];
  /** When set, the next `download()` call throws it and the field resets. */
  failNext: Error | null = null;
  /** URLs that always fail (a hosting page that refuses, a dead mirror). */
  failUrls = new Set<string>();
  /** Failures the caller asked for, by URL, without consuming `failNext`. */
  failMessage = 'HTTP 403 - the hosting page refused the request';
  private nextId = 1;

  async download(request: DownloadRequest): Promise<DownloadOutcome> {
    if (!safeUrl(request.url)) {
      throw new BooruError(`Not a valid download URL: ${request.url}`, { kind: 'parse-failure' });
    }
    const failure = this.failNext;
    if (failure) {
      this.failNext = null;
      throw failure;
    }
    if (this.failUrls.has(request.url)) throw new Error(this.failMessage);
    this.log.push({ url: request.url, filename: request.filename, at: new Date().toISOString() });
    return { downloadId: this.nextId++, viaFallback: false, bytes: null };
  }

  /** Tests set this to simulate an interrupted transfer or a landing page. */
  completion: DownloadCompletion | null = null;

  async whenComplete(): Promise<DownloadCompletion> {
    return this.completion ?? { state: 'complete', filename: null, bytes: null, mime: null };
  }

  reset(): void {
    this.completion = null;
    this.log.length = 0;
    this.failNext = null;
    this.failUrls.clear();
    this.nextId = 1;
  }
}

export interface ChromeDownloaderOptions {
  /** `chrome.downloads`; defaults to the global (absent in the browser preview and tests). */
  downloads?: ChromeDownloadsApi;
  /** Fetch implementation used for the blob fallback (extension host permissions apply). */
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  /** Blob URL factory override for tests. */
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
}

/**
 * Real downloads through `chrome.downloads`.
 *
 * The direct API call is preferred (browser handles retries/resume). If Chrome
 * rejects the URL - typically a media host the extension has no host permission
 * for - the file is fetched in the worker and saved from a blob URL instead.
 */
export class ChromeDownloader implements Downloader {
  private readonly fetchImpl: (input: string, init?: RequestInit) => Promise<Response>;
  private readonly createObjectUrl: (blob: Blob) => string;
  private readonly revokeObjectUrl: (url: string) => void;
  private readonly downloads: ChromeDownloadsApi | null;

  constructor(options: ChromeDownloaderOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
    // `URL.createObjectURL` does not exist in extension service workers (only in
    // windows and dedicated workers), so calling it blindly turned the documented
    // fallback into a TypeError. Fail with a real message instead.
    this.createObjectUrl =
      options.createObjectUrl ??
      ((blob) => {
        if (typeof URL.createObjectURL !== 'function') {
          throw new BooruError('This browser context cannot create blob URLs, so the download fallback is unavailable', {
            kind: 'unsupported-site',
            hint: 'Grant host access to the media host (Settings > Host access) so the download manager can fetch the file directly.',
          });
        }
        return URL.createObjectURL(blob);
      });
    this.revokeObjectUrl =
      options.revokeObjectUrl ??
      ((url) => {
        if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
      });
    this.downloads = options.downloads ?? (globalThis.chrome?.downloads as unknown as ChromeDownloadsApi | undefined) ?? null;
  }

  async download(request: DownloadRequest): Promise<DownloadOutcome> {
    try {
      const downloadId = await this.direct(request.url, request.filename, request.conflictAction ?? 'uniquify');
      return { downloadId, viaFallback: false, bytes: null };
    } catch (error) {
      const booruError = error instanceof BooruError ? error : null;
      if (booruError?.kind !== 'blocked' && booruError?.kind !== 'unknown') throw error;
      return this.viaBlob(request);
    }
  }

  private async direct(url: string, filename: string, conflictAction: 'uniquify' | 'overwrite' | 'prompt'): Promise<number> {
    const downloads = this.downloads;
    if (!downloads) {
      throw new BooruError('chrome.downloads is unavailable', { kind: 'unknown' });
    }
    try {
      return await downloads.download({ url, filename, conflictAction, saveAs: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const blocked = /permission|denied|not allowed|invalid url|forbidden/i.test(message);
      throw new BooruError(`chrome.downloads rejected the file: ${message}`, {
        kind: blocked ? 'blocked' : 'unknown',
        hint: blocked ? 'Grant access to this media host (Settings > Host access) and try again.' : null,
      });
    }
  }

  private async viaBlob(request: DownloadRequest): Promise<DownloadOutcome> {
    const response = await this.fetchImpl(request.url, { signal: request.signal, credentials: 'omit' });
    if (!response.ok) {
      throw new BooruError(`Media host refused the download (HTTP ${response.status})`, {
        kind: response.status === 401 || response.status === 403 ? 'blocked' : 'network-failure',
        status: response.status,
      });
    }
    const blob = await response.blob();
    const objectUrl = this.createObjectUrl(blob);
    try {
      const downloadId = await this.direct(objectUrl, request.filename, request.conflictAction ?? 'uniquify');
      return { downloadId, viaFallback: true, bytes: blob.size };
    } finally {
      setTimeout(() => this.revokeObjectUrl(objectUrl), 60_000);
    }
  }

  /**
   * Follow the download until Chrome reports a final state.
   *
   * The listener is paired with an immediate `search()` because a small file can
   * finish before the subscription is in place. A transfer that outlives the
   * timeout is reported as `unverified` rather than failed - a 2 GB archive is not
   * an error, it is just still running.
   */
  async whenComplete(outcome: DownloadOutcome, options: { timeoutMs?: number } = {}): Promise<DownloadCompletion> {
    const downloads = this.downloads;
    if (!downloads || outcome.downloadId === null) {
      return { state: 'unverified', note: 'This environment cannot report download completion.' };
    }
    const id = outcome.downloadId;
    const timeoutMs = Math.max(100, options.timeoutMs ?? 15 * 60_000);

    return new Promise<DownloadCompletion>((resolve) => {
      let settled = false;
      const finish = (completion: DownloadCompletion): void => {
        if (settled) return;
        settled = true;
        downloads.onChanged.removeListener(listener);
        clearTimeout(timer);
        resolve(completion);
      };

      const inspect = (item: DownloadItemLike | undefined): void => {
        if (!item) return;
        if (item.state === 'complete') return finish(classifyComplete(item));
        if (item.state === 'interrupted') return finish(classifyInterrupted(item));
      };

      const check = (): void => {
        void downloads
          .search({ id })
          .then((items) => inspect(items[0]))
          .catch(() => undefined);
      };

      const listener = (delta: DownloadDeltaLike): void => {
        if (delta.id !== id) return;
        check();
      };

      const timer = setTimeout(() => finish({ state: 'unverified', note: 'The download is still running.' }), timeoutMs);

      downloads.onChanged.addListener(listener);
      check();
    });
  }
}

/** A finished download that is actually the file the user asked for. */
function classifyComplete(item: DownloadItemLike): DownloadCompletion {
  const mime = (item.mime ?? '').toLowerCase();
  const bytes = typeof item.bytesReceived === 'number' ? item.bytesReceived : (item.fileSize ?? null);
  if (mime && PAGE_MIME.test(mime)) {
    return {
      state: 'failed',
      kind: 'parse-failure',
      error: `The link answered with a web page (${mime.split(';')[0]}), not a file - the saved file is the page, not the download`,
      hint: 'Open the link in a tab and copy the real file address, or export the list and use a download manager.',
    };
  }
  if (item.danger && item.danger !== 'safe' && item.danger !== 'accepted') {
    return {
      state: 'failed',
      kind: 'blocked',
      error: `Chrome flagged the file as unsafe (${item.danger}) and did not save it`,
      hint: 'Check the host in the browser downloads list, then retry if you trust it.',
    };
  }
  return { state: 'complete', filename: item.filename ?? null, bytes, mime: mime || null };
}

/** An interrupted transfer, mapped onto the app's failure kinds. */
function classifyInterrupted(item: DownloadItemLike): DownloadCompletion {
  const error = (item.error ?? 'UNKNOWN').toUpperCase();
  const kind: FailureKind = /FORBIDDEN|UNAUTHORIZED|SERVER_BAD_CONTENT|SERVER_UNAUTHORIZED/.test(error)
    ? 'blocked'
    : /NETWORK|TIMEOUT|SERVER_FAILED|SERVER_CONTENT_LENGTH/.test(error)
      ? 'network-failure'
      : /FILE_/.test(error)
        ? 'incomplete-config'
        : 'unknown';
  return {
    state: 'failed',
    kind,
    error: `The browser interrupted the download (${error})`,
    hint: kind === 'blocked' ? 'The host refused the request; try the site in a tab to see why.' : null,
  };
}
