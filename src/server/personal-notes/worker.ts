import type { NoteCategory } from '@/lib/personal-note-categories';
import { abortableDelay } from '@/server/reading-assistant/cancellation';
import type { NotesJob } from './store';

type Queue = {
  claimJob(): Promise<NotesJob | null>;
  finishJob(job: NotesJob, category: string): Promise<boolean>;
  releaseJob(job: NotesJob): Promise<boolean>;
  failJob(job: NotesJob): Promise<boolean>;
};
type Classifier = (job: NotesJob, signal: AbortSignal) => Promise<NoteCategory>;

/** Poll independently of vocabulary enrichment; a slow provider must not starve either queue. */
export async function runNoteClassificationWorker(queue: Queue, classify: Classifier, signal: AbortSignal) {
  let databaseWarning = false;
  while (!signal.aborted) {
    let delay = 2_000;
    try {
      const job = await queue.claimJob();
      if (job) {
        let category: NoteCategory | undefined;
        try {
          signal.throwIfAborted();
          category = await classify(job, signal);
        } catch { /* Untrusted model output and errors never enter diagnostics or the database. */ }
        if (signal.aborted) await queue.releaseJob(job);
        else if (category !== undefined) await queue.finishJob(job, category);
        else await queue.failJob(job);
        delay = 100;
      }
      databaseWarning = false;
    } catch {
      // A storage outage or failed write is recoverable via due jobs and expiring leases.
      if (!databaseWarning) console.error('Note classification storage unavailable');
      databaseWarning = true;
      delay = 10_000;
    }
    if (!signal.aborted) await abortableDelay(delay, signal).catch(() => {});
  }
}
