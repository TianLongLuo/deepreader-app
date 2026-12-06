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

it('looks through attested suffixes for a reviewed, intact semantic root, not another meaning', async () => {
 const {resolveIndexedWordParts: resolve} = await import('@/server/reading-assistant/word-parts-index');
 for(const [word, expected] of [
    ['predictor', ['pre-', 'dict', '-or']],
    ['injectable', ['in-', 'ject', '-able']],
 ] as const) {
   const guide=await resolve(word,'en');
   expect(guide?.parts.map(p=>p.text),word).toEqual(expected);
   expect(guide?.source).toBe('morphynet');
   expect(guide?.parts[1].family?.length).toBeGreaterThanOrEqual(3);
   expect(guide?.meaning).toBeUndefined(); // “predict” is not what “predictor” means
 }
 const ambiguousBase=await resolve('misconduct','en');
 expect(ambiguousBase?.parts.map(p=>p.text)).toEqual(['mis-','conduct']); // not “wrongly transmit”
 expect((await resolve('audibility','en'))?.parts.map(p=>p.text)).toEqual(['audible','-ity']); // spelling changes
 expect((await resolve('devastations','en'))?.lemma).toBe('devastation');
 expect((await resolve('devastated','en'))?.parts.map(p=>p.text)).toEqual(['de-','vast','-ate']);
 expect(await resolve('foovastation','en')).toBeNull();
});

it('labels an attested adjective base without misleading spelling or assigning its sense to the whole noun',async()=>{
 const {resolveIndexedWordParts: resolve}=await import('@/server/reading-assistant/word-parts-index');
 for(const [word,base,clue] of [['audibility','audible','听得见'],['invisibility','invisible','看不见'],['irreversibility','irreversible','不可逆'],['usefulness','useful','有用']]){
   const guide=await resolve(word,'en');
   expect(guide?.parts[0],word).toMatchObject({kind:'base',text:base});
   expect(guide?.parts[0].gloss?.[0],word).toContain(clue);
   expect(guide?.meaning,word).toBeUndefined();
 }
 expect((await resolve('misconduct','en'))?.parts[1].gloss).toBeUndefined();
});

it('recognizes supplement compounds and verifies form-only English links independently of a derivational guide',async()=>{
 const {resolveIndexedWordParts:resolve}=await import('@/server/reading-assistant/word-parts-index');
 expect((await resolve('risk-free','en'))?.parts.map(p=>p.text)).toEqual(['risk','-free']);
 const {englishFormLink}=await import('@/server/reading-assistant/word-parts-form-links');
 expect(await englishFormLink('outbade')).toEqual(['outbid',1]); // Chinese-only reviewed spelling
 expect(await englishFormLink('outriden')).toBeUndefined(); // noisy source-only spelling
 expect(await englishFormLink('lives')).toBeUndefined(); // live vs life
 expect(await resolve('outbade','es')).toBeNull();
});

it('removes ambiguous inherited agent edges without suppressing genuine relatives',async()=>{
 const {resolveIndexedWordParts:r}=await import('@/server/reading-assistant/word-parts-index');
 for(const word of ['tamper','lighter','sneaker','sneakers'])expect((await r(word,'en'))?.parts.some(p=>p.text==='-er')).not.toBe(true);
 for(const word of ['classifiers','predictor']) expect((await r(word,'en'))?.parts.some(p=>p.kind==='suffix'),word).toBe(true);
});
