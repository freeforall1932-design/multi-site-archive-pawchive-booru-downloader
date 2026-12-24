/**
 * Tick-mark logic for the queue list, kept out of the panel so it can be tested.
 *
 * The rule the panel promises: a row is ticked only when it is *pending* and the
 * current media filter actually shows it. Ticking hidden rows meant "Videos only"
 * quietly queued images that the list then refused to display, and the dock's
 * "Download selected (6)" counted rows the user could not see.
 */
import type { MediaFilter, QueueItem } from '../shared/types.js';

/** Does this row survive the current media filter? Links are never filtered. */
export function mediaMatches(item: QueueItem, media: MediaFilter, isVideo: (item: QueueItem) => boolean): boolean {
  if (item.kind === 'link') return true;
  if (media === 'all') return true;
  return media === 'video' ? isVideo(item) : !isVideo(item);
}

/** Rows "Select all" and "Invert" may touch. */
export function selectableIds(
  items: readonly QueueItem[],
  media: MediaFilter,
  isVideo: (item: QueueItem) => boolean,
): string[] {
  return items.filter((item) => item.status === 'pending' && mediaMatches(item, media, isVideo)).map((item) => item.id);
}

/**
 * Recompute the tick marks after a queue refresh.
 *
 * Newly arrived pending rows start ticked (the sister panels do the same), a row
 * the user unticked stays unticked, and a row that left the visible set is
 * dropped from the selection.
 */
export function reconcileTickMarks(input: {
  selection: ReadonlySet<string>;
  previousPending: ReadonlySet<string>;
  items: readonly QueueItem[];
  media: MediaFilter;
  isVideo: (item: QueueItem) => boolean;
}): { selection: Set<string>; pendingSnapshot: Set<string> } {
  const visible = new Set(selectableIds(input.items, input.media, input.isVideo));
  const next = new Set<string>();
  for (const id of input.selection) if (visible.has(id)) next.add(id);
  for (const id of visible) if (!input.previousPending.has(id)) next.add(id);
  return { selection: next, pendingSnapshot: visible };
}

/**
 * The rows a "Download page" run should fetch: the posts it just listed, not
 * every row that happens to still be ticked from an earlier listing.
 */
export function selectionForPosts(
  items: readonly QueueItem[],
  postIds: ReadonlySet<string>,
  media: MediaFilter,
  isVideo: (item: QueueItem) => boolean,
): Set<string> {
  return new Set(
    items
      .filter(
        (item) => item.status === 'pending' && postIds.has(item.postId) && mediaMatches(item, media, isVideo),
      )
      .map((item) => item.id),
  );
}
