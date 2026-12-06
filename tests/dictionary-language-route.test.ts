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
