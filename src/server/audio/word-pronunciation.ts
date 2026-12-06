import { spawn } from 'node:child_process';

type WordRequest = { word: string; sourceLanguage: 'en' | 'es' };
const binaries = ['/usr/bin/espeak-ng', '/usr/bin/espeak'] as const;
const maxAudioBytes = 512 * 1024;

export class PronunciationError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const unavailable = () => new PronunciationError(503, '单词发音暂时不可用，请稍后重试');
const cancelled = () => new PronunciationError(499, '请求已取消');

function finishWave(audio: Buffer): Buffer {
  // eSpeak writes a canonical mono PCM header with placeholder RIFF/data sizes
  // to non-seekable stdout. Browsers receive a finite file, not an open stream.
  if (audio.length <= 44 || audio.length % 2 !== 0 || audio.toString('ascii', 0, 4) !== 'RIFF' ||
      audio.toString('ascii', 8, 16) !== 'WAVEfmt ' || audio.readUInt32LE(16) !== 16 ||
      audio.readUInt16LE(20) !== 1 || audio.readUInt16LE(22) !== 1 || audio.readUInt16LE(34) !== 16 ||
      audio.toString('ascii', 36, 40) !== 'data') throw unavailable();
  const sampleRate = audio.readUInt32LE(24);
  if (!sampleRate || audio.readUInt32LE(28) !== sampleRate * 2 || audio.readUInt16LE(32) !== 2 ||
      !audio.subarray(44).some(byte => byte !== 0)) throw unavailable();
  audio.writeUInt32LE(audio.length - 8, 4);
  audio.writeUInt32LE(audio.length - 44, 40);
  return audio;
}

function runEngine(binary: string, {word, sourceLanguage}: WordRequest, signal: AbortSignal | undefined, timeoutMs: number) {
  return new Promise<Buffer>((resolve, reject) => {
    if (signal?.aborted) return reject(cancelled());
    const voice = sourceLanguage === 'es' ? 'es' : 'en-us';
    const child = spawn(binary, ['--stdout', '--stdin', '-b', '1', '-v', voice], {
      shell: false, stdio: ['pipe', 'pipe', 'ignore'], env: { LANG: 'C.UTF-8', NODE_ENV: process.env.NODE_ENV },
    });
    const chunks: Buffer[] = [];
    let bytes = 0, failure: Error | undefined;
    function stop(error: Error) {
      if (failure) return;
      failure = error;
      // No PID exists when spawn failed (e.g. the preferred engine is absent).
      if (child.pid && child.pid > 0) child.kill('SIGKILL');
    }
    const onAbort = () => stop(cancelled());
    const deadline = setTimeout(() => stop(unavailable()), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.once('error', error => { failure ??= error; });
    child.stdout.on('data', (chunk: Buffer) => {
      if (failure) return;
      bytes += chunk.length;
      if (bytes > maxAudioBytes) stop(unavailable());
      else chunks.push(chunk);
    });
    // An absent program or an early exit can close stdin first. Its exit/error
    // is handled below; never expose stderr, the word, argv, or local paths.
    child.stdin.on('error', () => {});
    child.once('close', code => {
      clearTimeout(deadline);
      signal?.removeEventListener('abort', onAbort);
      if (failure) reject(failure);
      else if (code !== 0) reject(unavailable());
      else resolve(Buffer.concat(chunks, bytes));
    });
    child.stdin.end(word + '\n', 'utf8');
  });
}

export function createWordPronouncer({
  executables = binaries, timeoutMs = 3000, maxConcurrent = 4,
}: { executables?: readonly string[]; timeoutMs?: number; maxConcurrent?: number } = {}) {
  let active = 0;
  return async (input: WordRequest, signal?: AbortSignal): Promise<Buffer> => {
    if (signal?.aborted) throw cancelled();
    if (active >= maxConcurrent) throw new PronunciationError(429, '发音请求较多，请稍后重试');
    active++;
    try {
      for (const binary of executables) {
        try { return finishWave(await runEngine(binary, input, signal, timeoutMs)); }
        catch (error) {
          if (error instanceof PronunciationError) throw error;
          if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw unavailable();
        }
      }
      throw unavailable();
    } finally { active--; }
  };
}

export const pronounceWord = createWordPronouncer();
