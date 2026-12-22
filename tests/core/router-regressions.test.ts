/**
 * Router regressions:
 *  - a one-off download must reach the history notebook (the popup and the
 *    on-page button used to leave no trace, so "skip downloaded" offered the same
 *    post again),
 *  - "Collect links" must not double the task's run history.
 */
import { describe, expect, it } from 'vitest';
import { e621Server, createHarness } from '../helpers.js';
import { collectMirrorLinks } from '../../src/core/links.js';

describe('single-post downloads', () => {
  it('records the download in the history notebook', async () => {
    const harness = createHarness({ mockBooru: true });
    await harness.seed({ seedServers: [e621Server()] });
    const server = (await harness.servers.list())[0]!;

    const result = await harness.router({ type: 'posts/download', payload: { serverId: server.id, postId: '1500000' } });
    if (!result.ok) throw new Error(JSON.stringify(result.error));

    const history = await harness.history.list();
    expect(history).toHaveLength(1);
    expect(history[0]!.postId).toBe('1500000');
    expect(await harness.history.has(server.id, '1500000')).toBe(true);
  });
});

describe('collecting a creator twice', () => {
  it('appends one run per collect, never doubling the list', async () => {
    const harness = createHarness({ mockBooru: true });
    const server = await harness.servers.save({ siteType: 'pawchive', baseUrl: 'https://pawchive.pw', label: 'pawchive' });
    const begun = await harness.router({ type: 'tasks/begin', payload: { serverId: server.id, query: 'fanbox/1245946' } });
    if (!begun.ok) throw new Error(JSON.stringify(begun.error));
    const taskId = (begun.data as { task: { task: { id: string } } }).task.task.id;

    const stored = await harness.links.add(collectMirrorLinks({ content: 'https://mega.nz/file/a#k' }, { postId: '1' }, {}));
    await harness.tasks.attachMembers(taskId, stored.addedIds, ['1']);
    await harness.router({ type: 'tasks/run', payload: { taskId, mode: 'missing', start: false } });

    const runCount = async () => (await harness.tasks.get(taskId))!.runs.length;
    const counts = [await runCount()];
    for (let index = 0; index < 3; index += 1) {
      await harness.router({ type: 'tasks/begin', payload: { serverId: server.id, query: 'fanbox/1245946' } });
      counts.push(await runCount());
    }
    expect(counts).toEqual([1, 1, 1, 1]);
  });
});
