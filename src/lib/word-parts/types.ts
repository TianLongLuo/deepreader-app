export type Gloss = readonly [zh: string, en: string];
export type FamilyWord = {word: string; gloss: Gloss};
export type WordPart = {
  text: string;
  kind: 'root'|'base'|'prefix'|'suffix';
  gloss?: Gloss;
  family?: readonly FamilyWord[];
};
export type WordPartsGuide = {
  /** Normalized semantic headword; may differ from the clicked word. */
  lemma: string;
  parts: readonly WordPart[];
  meaning?: Gloss;
  source: 'editorial'|'morphynet'|'wiktionary';
  /** Historical notes are opt-in; an empty parts list means story only. */
  story?: Gloss;
};
export type Derivation = {base:string;affix:string;type:'prefix'|'suffix'};
export type WordPartsOptions = {
  /** Only attested immediate or chained lemmas, nearest first. */
  lemmas?: readonly string[];
  /** Only indexed, connected edges; never a license to guess an affix. */
  derivations?: Readonly<Record<string,Derivation>>;
  basicWords?: readonly string[];
};
