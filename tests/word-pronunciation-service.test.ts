import { afterAll, beforeAll, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWordPronouncer, pronounceWord } from '@/server/audio/word-pronunciation';

const folder = mkdtempSync(join(tmpdir(), 'deepreader-pronunciation-'));
const engine = join(folder, 'espeak-fixture');
const missing = join(folder, 'not-installed');
const speak = (word: string, sourceLanguage: 'en'|'es' = 'en') => ({word, sourceLanguage});
const synth = () => createWordPronouncer({ executables: [missing, engine] });

// An executable boundary test (not a real speech-quality test). Its PCM encodes
// which allowlisted voice received the word; a word placed in argv is rejected.
beforeAll(() => {
  writeFileSync(engine, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const voice = args[args.indexOf('-v') + 1];
if (!args.includes('--stdin') || !args.includes('--stdout')) process.exit(1);
const word = fs.readFileSync(0, 'utf8').trim();
if (args.includes(word)) process.exit(1);
if (word === 'sleep') { setTimeout(() => process.exit(1), 5000); }
else if (word === 'large') { process.stdout.write(Buffer.alloc(1024 * 1024)); }
else if (word === 'invalid') { process.stdout.write('invalid'); }
else if (word === 'broken') { process.stderr.write(word); process.exit(1); }
else {
  const sample = word === 'Petunia' && voice === 'en-us' ? 10 : word === 'niño' && voice === 'es' ? 20 : 0;
  if (!sample && word !== 'quiet' && word !== 'badformat') process.exit(1);
  const wav = Buffer.alloc(48);
  wav.write('RIFF'); wav.writeUInt32LE(0x7ffff024, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(word === 'badformat' ? 0 : 22050, 24); wav.writeUInt32LE(44100, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(0x7ffff000, 40); wav.writeInt16LE(word === 'badformat' ? 10 : sample, 44);
  process.stdout.write(wav);
}
`, { mode: 0o700 });
});
afterAll(() => { rmSync(folder, { recursive: true, force: true }); });

it.each([['en', 'Petunia', 10], ['es', 'niño', 20]] as const)(
  'synthesizes %s from stdin with the right voice and rewrites pipe lengths for media decoders',
  async (lang, word, sample) => {
    const wave = await synth()(speak(word, lang));
    expect(wave.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wave.readUInt32LE(4)).toBe(40);
    expect(wave.readUInt32LE(40)).toBe(4);
    expect(wave.readInt16LE(44)).toBe(sample);
  }
);
it.each(['invalid', 'large', 'broken', 'quiet', 'badformat'])('does not return invalid audio or engine diagnostics for %s', async word => {
  await expect(synth()(speak(word))).rejects.toMatchObject({ status: 503, message: expect.not.stringContaining(word) });
});
it('fails cleanly if neither binary is installed', async () => {
  await expect(createWordPronouncer({ executables: [missing] })(speak('Petunia'))).rejects.toMatchObject({ status: 503 });
});
it('bounds wall time, rejects excess concurrency, and releases the slot after timeout', async () => {
  const run = createWordPronouncer({ executables: [engine], timeoutMs: 900, maxConcurrent: 1 });
  const slow = run(speak('sleep'));
  await expect(run(speak('Petunia'))).rejects.toMatchObject({ status: 429 });
  await expect(slow).rejects.toMatchObject({ status: 503 });
  expect(await run(speak('Petunia'))).toHaveLength(48);
});
it('cancels child work when a reader leaves', async () => {
  const stop = new AbortController(), run = synth();
  const pending = run(speak('sleep'), stop.signal);
  stop.abort();
  await expect(pending).rejects.toMatchObject({ status: 499 });
});
it.skipIf(!['/usr/bin/espeak-ng', '/usr/bin/espeak'].some(existsSync))(
  'installed offline engine returns distinct, non-silent, sized WAVs for Petunia and niño',
  async () => {
    const english = await pronounceWord(speak('Petunia')), spanish = await pronounceWord(speak('niño','es'));
    for (const audio of [english, spanish]) {
      expect(audio.readUInt32LE(4)).toBe(audio.length - 8);
      expect(audio.readUInt32LE(40)).toBe(audio.length - 44);
      expect(audio.length).toBeGreaterThan(4000);
      expect(audio.subarray(44).some(byte => byte !== 0)).toBe(true);
    }
    expect(english.equals(spanish)).toBe(false);
  }
);
