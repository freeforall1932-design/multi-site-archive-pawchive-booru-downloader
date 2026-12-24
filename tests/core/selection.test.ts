/**
 * Tick marks are the queue's contract with the user: what the dock's
 * "Download selected" counts must be what the list shows.
 *
 * Two reported bugs live here - "Videos only" queued image rows it then hid, and
 * "Download page" downloaded every ticked row from earlier listings.
 */
import { describe, expect, it } from 'vitest';
import { mediaMatches, reconcileTickMarks, selectionForPosts, selectableIds } from '../../src/core/selection.js';
import type { QueueItem } from '../../src/shared/types.js';

function item(overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    id: 'q1',
    kind: 'post',
    serverId: 'srv',
    postId: '100',
    label: 'post 100',
    postUrl: 'https://e621.net/posts/100',
    url: null,
    rating: 'safe',
    status: 'pending',
    attempts: 0,
    error: null,
    errorKind: null,
    filename: null,
    bytes: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const isVideo = (row: QueueItem): boolean => /\.(mp4|webm)$/i.test(row.filename ?? '') || row.postId === 'vid';

describe('media filter', () => {
  it('keeps links visible whatever the filter says', () => {
    const link = item({ kind: 'link', url: 'https://mega.nz/file/a', postId: 'l1' });
    expect(mediaMatches(link, 'video', isVideo)).toBe(true);
    expect(mediaMatches(link, 'image', isVideo)).toBe(true);
  });

  it('separates videos from images for booru rows', () => {
    const video = item({ postId: 'vid' });
    const image = item({ postId: '100' });
    expect(mediaMatches(video, 'video', isVideo)).toBe(true);
    expect(mediaMatches(image, 'video', isVideo)).toBe(false);
    expect(mediaMatches(image, 'image', isVideo)).toBe(true);
  });
});

describe('tick marks', () => {
  it('never ticks a row the filter hides', () => {
    const items = [item({ id: 'a', postId: 'vid' }), item({ id: 'b', postId: '200' })];
    expect(selectableIds(items, 'video', isVideo)).toEqual(['a']);
    const result = reconcileTickMarks({
      selection: new Set(),
      previousPending: new Set(),
      items,
      media: 'video',
      isVideo,
    });
    expect([...result.selection]).toEqual(['a']);
    expect([...result.pendingSnapshot]).toEqual(['a']);
  });

  it('keeps a row the user unticked unticked across a refresh', () => {
    const items = [item({ id: 'a' }), item({ id: 'b' })];
    const first = reconcileTickMarks({
      selection: new Set(),
      previousPending: new Set(),
      items,
      media: 'all',
      isVideo,
    });
    expect([...first.selection].sort()).toEqual(['a', 'b']);
    const second = reconcileTickMarks({
      selection: new Set(['b']),
      previousPending: first.pendingSnapshot,
      items,
      media: 'all',
      isVideo,
    });
    expect([...second.selection]).toEqual(['b']);
  });

  it('drops rows that are no longer pending', () => {
    const items = [item({ id: 'a', status: 'done' }), item({ id: 'b' })];
    const result = reconcileTickMarks({
      selection: new Set(['a', 'b']),
      previousPending: new Set(['a', 'b']),
      items,
      media: 'all',
      isVideo,
    });
    expect([...result.selection]).toEqual(['b']);
  });
});

describe('"Download page" scope', () => {
  it('selects only the posts the fetch just listed', () => {
    const items = [
      item({ id: 'old', postId: '900' }),
      item({ id: 'new1', postId: '100' }),
      item({ id: 'new2', postId: '101' }),
    ];
    const selected = selectionForPosts(items, new Set(['100', '101']), 'all', isVideo);
    expect([...selected].sort()).toEqual(['new1', 'new2']);
  });
});
