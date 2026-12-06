import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {describe, expect, it} from 'vitest';
import {lookupSpanishReviewed, spanishReviewedHeadwords} from '../src/lib/word-parts/spanish-reviewed';

describe('reviewed Spanish word families', () => {
  it.each([
    ['desconectar', ['des-', 'conectar'], '断开连接'],
    ['imposible', ['im-', 'posible'], '不可能的'],
    ['decoración', ['decor', '-ación'], '装饰'],
    ['desigualdad', ['des-', 'igual', '-dad'], '不平等'],
    ['submarino', ['sub-', 'mar', '-ino'], '水下的；潜艇'],
    ['irreversible', ['ir-', 'reversible'], '不可逆的'],
  ])('gives a meaning, not merely a grammatical label: %s', (headword, parts, meaning) => {
    const guide = lookupSpanishReviewed(headword as string);
    expect(guide?.parts.map(p => p.text)).toEqual(parts);
    expect(guide?.meaning?.[0]).toBe(meaning);
    expect(guide?.meaning?.[1]).toMatch(/[a-z]/);
  });
  it('keeps Spanish accents distinct while accepting case and Unicode equivalents', () => {
    expect(lookupSpanishReviewed(' DECORACIO\u0301N ')?.lemma).toBe('decoración');
    expect(lookupSpanishReviewed('decoracion')).toBeNull();
  });
  it.each(['tenemos','reloj','despacio','embarazada','mentira','sushi','súperdeshacer','inposible'])('does not invent an analysis for %s', word => {
    expect(lookupSpanishReviewed(word)).toBeNull();
  });
  it('supplies bilingual, root-specific family hints, not the same queried word', () => {
    const root = lookupSpanishReviewed('desconectar')?.parts.find(p => p.kind === 'base');
    expect(root?.family).toContainEqual({word:'conectar',gloss:['连接','connect']});
    expect(root?.family?.map(f => f.word)).not.toContain('desconectar');
  });
  it('attests every analysis and every suggested relative in the shipped Spanish lexicon', () => {
    const shards = new Map<string, Set<string>>();
    const add = (word: string) => {
      const shard = createHash('sha256').update(word).digest('hex').slice(0,2);
      if (!shards.has(shard)) shards.set(shard, new Set());
      shards.get(shard)!.add(word);
    };
    for (const word of spanishReviewedHeadwords()) {
      add(word);
      for (const part of lookupSpanishReviewed(word)!.parts) {
        for (const relative of part.family ?? []) add(relative.word);
      }
    }
    for (const [shard, words] of shards) {
      const data = JSON.parse(gunzipSync(readFileSync(join(process.cwd(), 'public/dictionaries',
        'wiktionary-compact-2026-09-27','es', shard + '.bin'))).toString('utf8'));
      for (const word of words) expect(Object.hasOwn(data,word), word).toBe(true);
    }
  });
  it('every declared spelling has a single decomposition and real bilingual labels', () => {
    const words = spanishReviewedHeadwords();
    expect(words.length).toBeGreaterThan(240);
    expect(new Set(words).size).toBe(words.length);
    for (const word of words) {
      const guide = lookupSpanishReviewed(word)!;
      expect(guide.source).toBe('editorial');
      expect(guide.parts.map(p => p.text.replace(/^-|-$/g, '')).join(''), word).toBe(word);
      expect(guide.parts.filter(p => p.kind === 'base' || p.kind === 'root'), word).toHaveLength(1);
      for (const part of guide.parts) {
        expect(part.gloss?.[0], word).toMatch(/[\u3400-\u9fff]/);
        expect(part.gloss?.[1], word).toMatch(/[a-z]/);
      }
    }
  });
});
