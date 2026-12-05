/** Shared app worker process. No credentials or source text in stdout/arguments. */
import {prisma} from '../src/lib/prisma';
import {claimJob,createEnrichmentJobs} from '../src/server/vocabulary/jobs';
import {abortableDelay} from '../src/server/reading-assistant/cancellation';
import * as noteQueue from '../src/server/personal-notes/store';
import {classifyPersonalNote} from '../src/server/personal-notes/classifier';
import {runNoteClassificationWorker} from '../src/server/personal-notes/worker';

async function runVocabularyWorker(stop: AbortController) {
  const jobs = createEnrichmentJobs(prisma);
  let failures = 0;
  while (!stop.signal.aborted) {
    try {
      const job = await claimJob(prisma, new Date());
      if (job) {
        await jobs.runJob(job, stop.signal);
        const updated = await prisma.enrichmentJob.findUnique({where:{id:job.id}, select:{status:true}});
        console.log(JSON.stringify({jobId:job.id,status:updated?.status || 'removed'}));
      }
      failures = 0;
    } catch {
      if (++failures >= 3) {
        console.error('Learning worker database unavailable');
        process.exitCode = 1;
        stop.abort();
        break;
      }
    }
    if (!stop.signal.aborted) await abortableDelay(2000, stop.signal).catch(() => {});
  }
}

async function main() {
  const stop = new AbortController();
  const terminate = () => stop.abort();
  process.once('SIGTERM', terminate); process.once('SIGINT', terminate);
  try {
    await Promise.all([
      runVocabularyWorker(stop),
      runNoteClassificationWorker(noteQueue, classifyPersonalNote, stop.signal),
    ]);
  } finally {
    stop.abort();
    process.removeListener('SIGTERM',terminate); process.removeListener('SIGINT',terminate);
    await prisma.$disconnect();
  }
}
void main().catch(() => {console.error('Learning worker stopped');process.exitCode=1;});
