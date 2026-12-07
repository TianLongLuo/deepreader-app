import {expect,it,vi} from 'vitest';
vi.mock('@/lib/auth',()=>({requireAuth:async()=>({id:'fixture'})}));
import {GET} from '@/app/api/dictionary/route';
it.each([['en','occasion'],['es','niño']])('serves %s Chinese entries selected through the API',async(lang,word)=>{const res=await GET(new Request(`http://localhost/api/dictionary?word=${encodeURIComponent(word)}&language=${lang}&definitionLanguage=zh`));expect(res.status).toBe(200);expect((await res.json()).definitionLanguage).toBe('zh');});
it('rejects unsupported definition languages',async()=>{expect((await GET(new Request('http://localhost/api/dictionary?word=hello&definitionLanguage=../zh'))).status).toBe(400);});
it('a missing Chinese definition need not suppress a verified guide in the popup',async()=>{
 const url='http://localhost/api/dictionary?word=rewatch&language=en&definitionLanguage=zh';
 expect((await GET(new Request(url))).status).toBe(404);
 const res=await GET(new Request(url+'&includeWordPartsOnMiss=1'));
 expect(res.status).toBe(200);
 expect(await res.json()).toMatchObject({word:'rewatch',sourceLanguage:'en',definitionLanguage:'zh',definitionMissing:true,meanings:[],wordParts:{lemma:'rewatch'}});
 expect(res.headers.get('cache-control')).toBe('private, no-store');
});
it('a total miss retains normal status even when the popup requests enrichment', async()=>{
 expect((await GET(new Request('http://localhost/api/dictionary?word=zzzunknownzzz&language=en&definitionLanguage=zh&includeWordPartsOnMiss=1'))).status).toBe(404);
});

const reader=(word:string,language:'es'|'en',definitionLanguage:'zh'|'en')=>
 GET(new Request('http://localhost/api/dictionary?'+new URLSearchParams({word,language,definitionLanguage})));
it('shows tener’s Chinese definition for tenemos with its own pronunciation and separate sources',async()=>{
 const res=await reader('Tenemos','es','zh');
 expect(res.status).toBe(200);
 const data=await res.json();
 expect(data).toMatchObject({word:'tenemos',definitionLemma:'tener',definitionLanguage:'zh',phonetic:'/teˈnemos/',
  phoneticSource:{sourceUrl:'https://en.wiktionary.org/wiki/tenemos#Spanish'},sourceUrl:'https://zh.wiktionary.org/wiki/tener#西班牙語'});
 expect(data.meanings[0].definitions.some((d:{definition:string})=>d.definition.includes('拥有'))).toBe(true);
});
it.each([['es','vinieron','venir'],['es','dímelo','decir'],['en','defragmented','defragment']] as const)(
 'resolves the attested %s headword for %s, not its English morphology gloss',async(lang,word,lemma)=>{
  const res=await reader(word,lang,'zh'); expect(res.status).toBe(200);
  const data=await res.json(); expect(data).toMatchObject({word,definitionLemma:lemma,definitionLanguage:'zh'});
  expect(JSON.stringify(data.meanings)).toMatch(/[\u3400-\u9fff]/);
  if(word==='vinieron')expect(data.phonetic).toBe(''); // venir has IPA; vinieron does not in this dictionary.
 });
it('can also use a Spanish form-of reference in the other local dictionary for an English definition',async()=>{
 const res=await reader('remetió','es','en');expect(res.status).toBe(200);
 const entry=await res.json();expect(entry).toMatchObject({word:'remetió',definitionLemma:'remeter',definitionLanguage:'en'});
 expect(JSON.stringify(entry.meanings)).toContain('reinsert');
});
it('preserves exact entries and abstains on competing Spanish headwords or lexical senses',async()=>{
 for(const word of ['tener','habla','fui']){
  const res=await reader(word,'es','zh');expect(res.status).toBe(200);expect(await res.json()).not.toHaveProperty('definitionLemma');
 }
 for(const word of ['sé','era','palabrainexistentezzz'])expect((await reader(word,'es','zh')).status,word).toBe(404);
});
it('leads with the meaning of cualquier rather than a grammatical cross-reference',async()=>{
 const res=await reader('cualquier','es','zh');
 expect(res.status).toBe(200);const data=await res.json();
 expect(data.meanings[0].definitions[0].definition).toContain('任何一个');
 expect(data.meanings[0].definitions[0].definition).not.toContain('短尾');
 expect(data).toMatchObject({word:'cualquier',definitionLemma:'cualquiera',definitionLanguage:'zh',
  phonetic:'/kwalˈkjeɾ/',formNote:'cualquiera 的短尾形式',
  sourceUrl:'https://zh.wiktionary.org/wiki/cualquiera#西班牙語',formNoteSource:{sourceUrl:'https://zh.wiktionary.org/wiki/cualquier#西班牙語'}});
});
it.each([['es','hablamos','hablar','說話','/aˈblamos/'],['en','went','go','去','/wɛnt/']] as const)(
 'gives real meanings for existing relation-only %s entry %s',async(lang,word,base,meaning,ipa)=>{
  const res=await reader(word,lang,'zh');const entry=await res.json();
  expect(entry.meanings[0].definitions[0].definition).toContain(meaning);
  expect(entry).toMatchObject({word,definitionLemma:base,phonetic:ipa});expect(entry.formNote).toContain(base);
 });
it('keeps surface translations instead of expanding unrelated senses of an apocopated word',async()=>{
 const data=await (await reader('cualquier','es','en')).json();
 expect(data.meanings[0].definitions[0].definition).toBe('any; whatever; whichever');
 expect(data).not.toHaveProperty('definitionLemma');expect(data.formNote).toContain('apocopic form of cualquiera');
 expect(JSON.stringify(data.meanings)).not.toMatch(/nobody|prostitute/);
});
it('does not overwrite independent meanings, ambiguous forms, or the raw dictionary for machine clients',async()=>{
 const {lookupDictionary}=await import('@/server/reading-assistant/dictionary');
 const exact=await lookupDictionary('cualquier',undefined,'es','zh');
 expect(exact.meanings[0].definitions[0].definition).toMatch(/短尾/);
 for(const [lang,word,sense] of [['en','spoke','轮辐'],['en','bonuses','奖金'],['es','fui','ir'],['es','habla','说话能力']] as const){
  const data=await (await reader(word,lang,'zh')).json();
  expect(data).not.toHaveProperty('definitionLemma');expect(JSON.stringify(data.meanings)).toContain(sense);
 }
});
it('does not inherit unrelated senses of a lemma for common prenominal Spanish forms or merged headwords',async()=>{
 for(const [word,sense] of [['buen','好的'],['gran','出色的'],['algún','某个']]){
  const data=await (await reader(word,'es','zh')).json();
  expect(data.meanings[0].definitions[0].definition).toContain(sense);
  expect(JSON.stringify(data.meanings)).not.toMatch(/姓氏|显贵|某人/);
  expect(data).toHaveProperty('source','DeepReader 西语学习释义');
 }
 const data=await (await reader('dresses','en','en')).json();
 expect(JSON.stringify(data.meanings)).not.toMatch(/eosinophilia|drug (?:rash|reaction)/i);
});

it('uses Spanish evidence in either definition mode without turning conjugation into a root or replacing the selected word',async()=>{
 for(const language of ['zh','en'] as const){
  const entry=await (await reader('Tenemos','es',language)).json();
  expect(entry).toMatchObject({word:'tenemos',sourceLanguage:'es',definitionLanguage:language,
   wordParts:{lemma:'tener',parts:[],formOf:{lemma:'tener'}}});
  const ambiguous=await (await reader('fui','es',language)).json();
  expect(ambiguous.wordParts?.formOf).toBeUndefined();
 }
});

it.each([['zh','月，月份','拔','复数'],['en','month','pull out','plural']])(
 'puts dictionary meanings rather than grammar-only pointers in competing Spanish forms (%s)',
 async(definitionLanguage,month,verb,formLabel)=>{
  const res=await reader('meses','es',definitionLanguage as 'zh'|'en');
  expect(res.status).toBe(200);
  const data=await res.json();
  expect(data.word).toBe('meses');
  expect(data.definitionLemma).toBeUndefined(); // cache is context-neutral; neither lemma overwrites the other.
  expect(data.meanings).toEqual([
   expect.objectContaining({partOfSpeech:'noun',form:expect.objectContaining({lemma:'mes',label:formLabel}),
    definitions:expect.arrayContaining([expect.objectContaining({definition:expect.stringContaining(month)})])}),
   expect.objectContaining({partOfSpeech:'verb',form:expect.objectContaining({lemma:'mesar'}),
    definitions:expect.arrayContaining([expect.objectContaining({definition:expect.stringContaining(verb)})])}),
  ]);
  expect(data.meanings[1].definitions[0].definition).not.toMatch(/^(?:vt|vr)\.$/);
 });
it('uses named dictionary senses for unrelated homographs instead of declaring one lemma',async()=>{
 const res=await reader('fui','es','en');
 const data=await res.json();
 expect(data.definitionLemma).toBeUndefined();
 expect(data.meanings.map((m:{form:{lemma:string}})=>m.form.lemma)).toEqual(['ir','ser']);
 expect(data.meanings[1].definitions[0].definition).toContain('to be');
 expect(JSON.stringify(data.meanings[1].definitions)).not.toContain('organism');
});
it('does not modify exact entries for POS and learning consumers',async()=>{
 const {lookupDictionary}=await import('@/server/reading-assistant/dictionary');
 const raw=await lookupDictionary('meses',undefined,'es','zh');
 expect(raw.meanings).toHaveLength(1);
 expect(raw.meanings[0].definitions[0].definition).toMatch(/複數/);
 expect(raw.meanings[0]).not.toHaveProperty('form');
});
