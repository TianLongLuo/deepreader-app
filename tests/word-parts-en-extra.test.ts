import {it, expect} from 'vitest';
import {lookupEnglishSupplement} from '@/server/reading-assistant/word-parts-en-extra';

it('resolves a dictionary-attested English derivation beyond the old frequency cutoff', async()=>{
 const guide=await lookupEnglishSupplement('customerless');
 expect(guide?.parts.map(p=>p.text)).toEqual(['customer','-less']);
 expect(guide?.parts[1].gloss?.[0]).toContain('没有');
});
it('does not invent an analysis for a lookalike, a blocked sense or an input path',async()=>{
 for(const word of ['business','uncle','understand','recount','syntheticxyzlessness','../../secret','']){
   expect(await lookupEnglishSupplement(word),word).toBeNull();
 }
});

it('links an inflection to an attested derivation and distinguishes sources',async()=>{
 const [form, base] = await Promise.all(['restuffed','restuff'].map(lookupEnglishSupplement));
 expect(form?.lemma).toBe('restuff'); expect(form).toEqual(base);
 expect(form?.parts.map(p=>p.text)).toEqual(['re-','stuff']);
 expect(form?.source).toBe('wiktionary');
 expect((await lookupEnglishSupplement('customerless'))?.source).toBe('morphynet');
 expect(await lookupEnglishSupplement('restuffx')).toBeNull();
});
it('accepts evidenced transparent compounds, including a common-noun base that is also a surname',async()=>{
 for (const [w,b,a] of [['risk-free','risk','-free'],['fireproof','fire','-proof'],['worldwide','world','-wide'],['computer-based','computer','-based']]){
  const guide=await lookupEnglishSupplement(w);
  expect(guide?.parts.map(p=>p.text),w).toEqual([b,a]);
  expect(guide?.source).toBe('wiktionary');
 }
 expect(await lookupEnglishSupplement('mysteryword-proof')).toBeNull();
});

it('can render every emitted supplemental surface and resolve every alias to its recorded headword',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {gunzipSync}=await import('node:zlib');
 const root='public/dictionaries/word-parts-en-extra/';
 const manifest=JSON.parse(await readFile(root+'manifest.json','utf8'));
 const failed:string[]=[];
 let n=0;
 for(const filename of Object.keys(manifest.shards)){
   const rows=JSON.parse(gunzipSync(await readFile(root+filename)).toString('utf8')).entries;
   for(const [surface,row] of Object.entries(rows)){
     const guide=await lookupEnglishSupplement(surface);
     n++;
     if(!guide || guide.lemma!==(typeof row==='string'?row:surface) || guide.parts.length<2){
       failed.push(surface);
     }
   }
 }
 expect({failed:failed.length,examples:failed.slice(0,15)}).toEqual({failed:0,examples:[]});
 expect(n).toBe(manifest.headwords+manifest.formAliases);
},30_000);

// Verb + -er is not enough if today's noun also has a different sense.
// This policy applies to every generated agent noun, not just these examples.
it('abstains on lexicalized agent-noun homographs and their plurals',async()=>{
 for(const w of ['sneaker','sneakers','reefer','reefers','dozer','dozers','trainer','trainers','blusher']){
   expect(await lookupEnglishSupplement(w),w).toBeNull();
 }
 expect((await lookupEnglishSupplement('kidnapper'))?.parts.map(p=>p.text)).toEqual(['kidnap','-er']);
});

it('vetoes an old agent edge for positive competing senses, not for technical paraphrases',async()=>{
 const {isAmbiguousEnglishAgentEdge:veto}=await import('@/server/reading-assistant/word-parts-en-extra');
 for(const word of ['tamper','lighter','broiler','faker'])expect(veto(word),word).toBe(true);
 for(const word of ['classifier','predictor','manager','inspector','subscriber','reproducer','user','stealer'])expect(veto(word),word).toBe(false);
});
