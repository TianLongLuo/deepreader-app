export type ReadingEntry = {
  id: string;
  kind: string;
  text: string;
  note: string | null;
  location: string | null;
  createdAt: string;
};
export type ReadingSelection = {
  anchorHandle?: import('../components/reader/selection-anchor').AnchorHandle;
  anchor?: import('../components/reader/floating-study-layout').StudyAnchor;
  kind?: 'word'|'paragraph';
  side?: 'left'|'right';
  contextText?: string;
  /** UTF-16 index of the clicked word within the original contextText. */
  contextTargetOffset?: number;
  text: string;
  location: string;
  previousText?: string;
  nextText?: string;
  chapterText?: string;
};
export type Answer = {
  provider?: string;
  model?: string;
  answer: string;
  citations?: { quote: string }[];
  questions?: { question: string; answer: string; quote: string }[];
};
export type DictionarySource = {
  source: string;
  sourceUrl: string;
  licenseUrl: string;
  attribution: string;
};
export type WordFormationEvidence =
  | { word: string; kind: 'derivation'; base: string; affix: string; type: 'prefix' | 'suffix' }
  | { word: string; kind: 'inflection'; base: string; form: 'plural' | 'past' | 'pastParticiple' | 'pastBoth' | 'ing' | 'thirdPerson' };

export type DictionaryMeaning = {
  partOfSpeech: string;
  definitions: { definition: string; example?: string }[];
  /** A separate, attested reading of a surface form with several lemmas. */
  form?: {lemma: string; label: string; source?: DictionarySource};
};
export type Dictionary = {
  /** Verified lemma used to resolve the definition. The word and IPA remain the clicked form. */
  definitionLemma?: string;
  /** Supplemental form-of information. Lexical meaning stays in meanings. */
  formNote?: string;
  formNoteSource?: DictionarySource;
  definitionMissing?: boolean;
  sourceLanguage?: 'en'|'es';
  wordParts?: import('@/lib/word-parts/types').WordPartsGuide;
  formation?: WordFormationEvidence;
  word: string;
  phonetic?: string;
  phoneticSource?: DictionarySource;
  audioUrl?: string;
  sourceUrl?: string;
  source?: string;
  provider?: string;
  licenseUrl?: string;
  attribution?: string;
  definitionLanguage?: string;
  meanings: DictionaryMeaning[];
};
