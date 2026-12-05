import { expect, it, vi } from 'vitest';
import { lookupDictionary } from '@/server/reading-assistant/dictionary';

it('returns the same offline guide for a confirmed English form in both definition languages', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('unexpected network'));
  try {
    for (const word of ['irreversibly', 'constructing', 'constructions']) {
      const en = await lookupDictionary(word);
      const zh = await lookupDictionary(word, undefined, 'en', 'zh');
      expect(en.wordParts, word).toBeTruthy();
      expect(zh.wordParts, word).toEqual(en.wordParts);
    }
    expect((await lookupDictionary('casa', undefined, 'es')).wordParts).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); }
});

it.each([
 ['displacements','displacement',['displace','-ment']],
 ['classifiers','classifier',['classify','-er']],
 ['reproducibly','reproducible',['reproduce','-ible']],
])('shows the verified semantic headword rather than merely the suffix of %s',async (word,lemma,parts)=>{
 const en=await lookupDictionary(word as string);
 expect(en.wordParts?.lemma).toBe(lemma);
 expect(en.wordParts?.parts.map(p=>p.text)).toEqual(parts);
 expect((await lookupDictionary(word as string,undefined,'en','zh')).wordParts).toEqual(en.wordParts);
});

it('resolves independent linguistic evidence even when a word has competing derivational orders', async()=>{
 const {readWordPartsEvidence}=await import('@/server/reading-assistant/word-parts-index');
 for(const [surface,target,base] of [
   ['involuntarily','involuntary','voluntary'],
   ['uncharacteristically','uncharacteristic','characteristic'],
   ['impractical','impractical','practical'],
   ['impossibility','impossibility','impossible'],
   ['deactivation','deactivation','deactivate'],
   ['misguided','misguide','guide'],
   ['disappearing','disappear','appear'],
 ]){
  const e=await readWordPartsEvidence(surface);
  if(surface!==target) expect(e.lemmas,surface).toContain(target);
  expect(e.derivations?.[target]?.base,surface).toBe(base);
 }
});
