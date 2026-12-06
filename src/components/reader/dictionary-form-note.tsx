import type { Dictionary } from '@/types/reading-tools';

/** This is supporting information about the clicked word, not a definition. */
export default function DictionaryFormNote({entry, language}: {entry: Dictionary; language: 'en' | 'es'}) {
  const lemma = entry.definitionLemma;
  const note = entry.formNote;
  if (!lemma && !note) return null;
  const at = lemma && note ? note.indexOf(lemma) : -1;
  const lemmaText = lemma ? <span lang={language}>{lemma}</span> : null;
  return (
    <p className="mt-2 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
      {lemma && at < 0 && <>原形：{lemmaText}{note && ' · '}</>}
      {note && <>
        {entry.formNoteSource?.sourceUrl
          ? <a href={entry.formNoteSource.sourceUrl} target="_blank" rel="noreferrer" aria-label="词形来源" title="词形来源" className="underline decoration-dotted underline-offset-2">词形</a>
          : '词形'}：
        {lemma && at >= 0 ? <>{note.slice(0, at)}{lemmaText}{note.slice(at + lemma.length)}</> : note}
      </>}
    </p>
  );
}
