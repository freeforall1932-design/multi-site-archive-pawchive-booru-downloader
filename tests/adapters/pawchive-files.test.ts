/**
 * Pawchive file objects.
 *
 * Live files (2026-12-22) look like
 *   `{ name, path, server: "https://n2.pawchive.pw" }`
 * or, when the site only holds a preview rendition,
 *   `{ name, preview_only: true, temp_url: "https://t2.pawchive.pw/f/…", temp_expires }`
 * with no `server` and sometimes no `path`. Deferred posts send `file: {}`.
 */
import { describe, expect, it } from 'vitest';
import { pawchiveAdapter } from '../../src/adapters/kemono.js';
import { createAdapterContext } from '../../src/core/registry.js';
import { createServerConfig } from '../../src/core/servers.js';
import { DEFAULT_SETTINGS } from '../../src/shared/types.js';
import { httpSnapshot } from '../helpers.js';

const ctx = createAdapterContext(
  pawchiveAdapter,
  createServerConfig({ siteType: 'pawchive', baseUrl: 'https://pawchive.pw', label: 'pawchive' }),
  DEFAULT_SETTINGS,
);

function rowsFor(raw: Record<string, unknown>) {
  return pawchiveAdapter.parseSearchResponse(httpSnapshot([raw]), { page: 1 }, ctx).posts;
}

const post = {
  id: '176886492',
  user: '163955415',
  service: 'patreon',
  title: 'Roux Louka',
  content: 'the pack is linked below',
  published: '2026-12-01T03:56:22',
  file: { name: '0.jpg', path: '/94/a7/94a7.jpg', preview_only: true, temp_url: 'https://t2.pawchive.pw/f/abc/0.jpg?e=1&s=2' },
  attachments: [
    { name: 'A1.jpg', path: '/8b/e8/8be8.jpg', preview_only: true, temp_url: 'https://t2.pawchive.pw/f/def/A1.jpg?e=1&s=2' },
    { name: 'pack.zip', path: '/265/c6/65c6.zip', server: 'https://n2.pawchive.pw' },
    { name: 'deferred.zip', server: 'https://n4.pawchive.pw' },
  ],
};

describe('Pawchive file resolution', () => {
  it('uses the per-file server field instead of guessing a node', () => {
    const rows = rowsFor(post);
    const pack = rows.find((row) => row.ext === 'zip' && row.fileUrl.includes('65c6'));
    expect(pack?.fileUrl.startsWith('https://n2.pawchive.pw/data/')).toBe(true);
  });

  it('uses temp_url for preview-only files and flags them', () => {
    const rows = rowsFor(post);
    const preview = rows.find((row) => row.fileUrl.includes('t2.pawchive.pw'));
    expect(preview).toBeDefined();
    expect(preview!.fileUrl).toBe('https://t2.pawchive.pw/f/abc/0.jpg?e=1&s=2');
    expect(preview!.description).toMatch(/\[preview only\]$/);
    expect(preview!.ext).toBe('jpg');
  });

  it('skips an entry that has a server but neither a path nor a temp URL', () => {
    const rows = rowsFor(post);
    const deferred = rows.find((row) => row.fileUrl.includes('n4.pawchive.pw'));
    expect(deferred).toBeUndefined(); // no path and no temp URL: nothing to download
  });

  it('ignores an empty file object (deferred post)', () => {
    const rows = rowsFor({ ...post, file: {}, attachments: [] });
    expect(rows).toHaveLength(0);
  });

  it('still honours the older numeric node field', () => {
    const rows = rowsFor({ ...post, file: { name: 'a.jpeg', path: '/d0/fe/d0fe.jpeg', node: 3 }, attachments: [] });
    expect(rows[0]!.fileUrl.startsWith('https://n3.pawchive.pw/data/')).toBe(true);
  });

  it('falls back to node 1 when the API names neither server nor node', () => {
    const rows = rowsFor({ ...post, file: { name: 'a.jpeg', path: '/aa/bb/aabb.jpeg' }, attachments: [] });
    expect(rows[0]!.fileUrl.startsWith('https://n1.pawchive.pw/data/')).toBe(true);
  });

  it('parses a single post that contains preview-only files', () => {
    const single = pawchiveAdapter.parsePostResponse(httpSnapshot(post), 'patreon/163955415/176886492/1', ctx);
    expect(single.fileUrl).toContain('t2.pawchive.pw');
  });
});
