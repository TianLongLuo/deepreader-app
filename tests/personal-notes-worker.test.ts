import { expect, it, vi } from 'vitest';
import { runNoteClassificationWorker } from '@/server/personal-notes/worker';
import type { NotesJob } from '@/server/personal-notes/store';

const job: NotesJob = {id:'note-A',userId:'user-A',workspaceId:'workspace-A',body:'synthetic private text',context:'synthetic excerpt',revision:1,lease:'first',attempts:1};
const second: NotesJob = {...job, lease:'recovered', attempts:2};

it('awaits each lease, retries via the durable queue, and finishes only the successful claim', async () => {
  const controller = new AbortController(), ledger: string[] = [], pending = [job];
  const queue = {
    claimJob: async () => pending.shift() ?? null,
    failJob: async (j: NotesJob) => {ledger.push('failed:'+j.lease);pending.push(second);return true;},
    releaseJob: async () => {throw new Error('unexpected release');},
    finishJob: async (j: NotesJob, category:string) => {ledger.push('finished:'+j.lease+':'+category);controller.abort();return true;},
  };
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await runNoteClassificationWorker(queue, async (j) => {
      if (j.attempts === 1) throw new Error('private upstream text or key');
      return '行动';
    }, controller.signal);
    expect(ledger).toEqual(['failed:first','finished:recovered:行动']); expect(errors).not.toHaveBeenCalled();
  } finally { errors.mockRestore(); }
});

it('releases the in-flight lease on shutdown without writing a partial result or charging a retry', async () => {
  const controller = new AbortController(), released: string[] = [];
  await runNoteClassificationWorker({
    claimJob: async () => job, releaseJob: async j => {released.push(j.lease);return true;},
    failJob: async () => {throw new Error('charged on shutdown');},
    finishJob: async () => {throw new Error('partial write');},
  }, async () => {controller.abort(); return '其他';}, controller.signal);
  expect(released).toEqual(['first']);
});

it('does not claim jobs after shutdown and wakes promptly from an empty queue', async () => {
  const controller = new AbortController(), claimJob = vi.fn(async () => null);
  const queues = {claimJob, releaseJob: vi.fn(), failJob: vi.fn(), finishJob: vi.fn()};
  const running = runNoteClassificationWorker(queues, vi.fn(), controller.signal);
  await Promise.resolve(); controller.abort(); await running;
  await runNoteClassificationWorker(queues, vi.fn(), controller.signal);
  expect(claimJob).toHaveBeenCalledTimes(1);
});
