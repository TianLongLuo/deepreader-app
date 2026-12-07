import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import path from 'node:path';
import {z} from 'zod';
import {sharedRequest} from './cancellation';
import {lookupDerivationalParts} from './derivational-data';
import {readerSpanishApocopeGloss} from './apocope-gloss';
import {projectLemmaSenses,projectSurfaceParts} from './project-lemma-senses';
import {verifiedInflection} from './verified-inflection';
import {separateChineseApocopeGloss,separateEnglishApocopeGloss,spanishFormReference,verifiedChineseGlossLemma,verifiedDictionaryLemma} from './dictionary-lemma';
import {resolveIndexedWordParts} from './word-parts-index';
import {englishWordFormation} from '@/lib/english-word-formation';
import type {Dictionary, DictionaryMeaning, DictionarySource} from '@/types/reading-tools';
import sources from '../../../scripts/dictionaries/sources.json';
import chineseSources from '../../../scripts/dictionaries/chinese-sources.json';

// Both languages support NFC accents, hyphens and normalized apostrophes.
export const dictionaryWordSchema=z.string().trim().transform(word=>word.normalize('NFC').toLowerCase().replaceAll('’',"'")).pipe(z.string().min(1).max(64).regex(/^[\p{Script=Latin}\p{M}]+(?:['-][\p{Script=Latin}\p{M}]+)*$/u));
export const spanishDictionaryWordSchema=dictionaryWordSchema;
export type DictionaryEntry=Dictionary&{phonetic:string;sourceLanguage?:'en'|'es';datasetVersion?:string};
export class DictionaryError extends Error{constructor(message:string,public status:number){super(message);}}
const recordSchema=z.tuple([z.string(),z.string(),z.array(z.string()),z.array(z.string()).min(1)]);
type DictionaryRow=z.infer<typeof recordSchema>;
const pos:Record<string,string>={adj:'adjective',adv:'adverb',conj:'conjunction',det:'determiner',intj:'interjection',name:'proper noun',num:'numeral',prep:'preposition',pron:'pronoun'};
const cache=new Map<string,Record<string,unknown>>();
export function dictionaryShard(word:string){return createHash('sha256').update(word).digest('hex').slice(0,2);}
async function readRecord(word:string,signal:AbortSignal|undefined,language:'en'|'es',definitionLanguage:'en'|'zh'){
 const chinese=definitionLanguage==='zh';const source=chinese?chineseSources:sources;
 const bucket=`${language}/${dictionaryShard(word)}`;const key=`${definitionLanguage}/${bucket}`;
 let shard=cache.get(key);
 if(!shard){
  shard=await sharedRequest(`local-dictionary:${source.version}:${key}`,signal,async upstream=>{
   try{
    const file=path.join(process.cwd(),'public','dictionaries',source.version,`${bucket}.${chinese?'json':'bin'}`);
    const packed=await readFile(file,{signal:upstream});
    if(packed.length>8_000_000)throw new Error('Oversized dictionary shard');
    const text=(chinese?packed:gunzipSync(packed,{maxOutputLength:8_000_000})).toString('utf8');upstream.throwIfAborted();
    const value=JSON.parse(text) as Record<string,unknown>;
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid dictionary shard');
    if(cache.size>=8)cache.delete(cache.keys().next().value!);
    cache.set(key,value);return value;
   }catch{upstream.throwIfAborted();throw new DictionaryError('本站词库读取失败，请稍后重试。',503);}
  });
 }
 signal?.throwIfAborted();
 if(!Object.hasOwn(shard,word))return undefined;
 const parsed=recordSchema.safeParse(shard[word]);
 if(!parsed.success)throw new DictionaryError('本站词库读取失败，请稍后重试。',503);
 return parsed.data;
}

function wiktionarySource(original:string,language:'en'|'es'):DictionarySource{
 return {source:'本站 Wiktionary 词库',sourceUrl:`https://en.wiktionary.org/wiki/${encodeURIComponent(original)}#${language==='es'?'Spanish':'English'}`,licenseUrl:sources.license,attribution:'Wiktionary contributors · CC BY-SA 3.0 · Compact Dictionaries / Teal Dulcet · 本站离线数据整理'};
}

type Language='en'|'es';
type DefinitionLanguage='en'|'zh';
function citationFor(headword:string,language:Language,definitions:DefinitionLanguage):DictionarySource {
 if(definitions==='en')return wiktionarySource(headword,language);
 if(language==='en')return {source:'本站 ECDICT 英中词库',licenseUrl:chineseSources.englishSource.license,sourceUrl:chineseSources.englishSource.upstream,attribution:'ECDICT · Linwei · MIT · 本站筛选与分片'};
 return {source:'本站中文 Wiktionary 西中词库',licenseUrl:chineseSources.license,sourceUrl:`https://zh.wiktionary.org/wiki/${encodeURIComponent(headword)}#西班牙語`,attribution:'中文维基词典贡献者 · CC BY-SA 4.0 · Kaikki.org / Wiktextract · 本站筛选与分片'};
}
async function spanishCompetingMeanings(word:string,row:DictionaryRow,language:DefinitionLanguage,signal?:AbortSignal):Promise<DictionaryMeaning[]|undefined> {
 const refs=new Map<string,{lemma:string;kind:'verb'|'nominal';labels:Set<string>}>();
 // Don't replace independent meanings or cherry-pick from partially known
 // metadata. Multiple attested bases become separate readings, not guesses.
 for(const text of row[3]){
  const ref=spanishFormReference(word,text,language);
  if(!ref)return;
  const key=ref.lemma+'|'+ref.kind, found=refs.get(key);
  if(found)found.labels.add(ref.label);
  else refs.set(key,{lemma:ref.lemma,kind:ref.kind,labels:new Set([ref.label])});
 }
 // Narrow guard for adversarial/highly ambiguous headwords and cold I/O.
 if(new Set([...refs.values()].map(r=>r.lemma)).size<2||refs.size>4)return;
 const groups=await Promise.all([...refs.values()].map(async ({lemma,kind,labels}):Promise<DictionaryMeaning>=>{
  const read=(w:string)=>readRecord(w,signal,'es',language).catch(()=>{signal?.throwIfAborted();return undefined;});
  const base=await read(lemma);
  const surfaceParts=projectSurfaceParts(row[2],[]);
  const baseParts=base?projectSurfaceParts(base[2],[]):[];
  const allowed=kind==='verb'?['verb']:['noun','adj'];
  const matches=allowed.filter(p=>(!surfaceParts.length||surfaceParts.includes(p))&&(!baseParts.length||baseParts.includes(p)));
  const inSelected=language==='zh'?verifiedChineseGlossLemma:verifiedDictionaryLemma;
  const definitions=base&&matches.length
   ?projectLemmaSenses(lemma,'es',language,base,matches,base[3].filter(g=>!inSelected(lemma,'es',[g])))
    .filter(sense=>!/^(?:[mnfv]|vt|vi|vr|adj|adv|det|pron)\.$/i.test(sense))
   :[];
  return {partOfSpeech:(matches.length?matches:kind==='verb'?['verb']:[]).map(p=>pos[p]||p).join(' / '),
   definitions:definitions.map(definition=>({definition})),form:{lemma,label:[...labels].join(' · '),...(definitions.length?{source:citationFor(lemma,'es',language)}:{})}};
 }));
 if(groups.some(m=>m.definitions.length))return groups;
}
// Machine consumers (POS and vocabulary sense identities) keep exact matching.
export function lookupDictionary(word:string,signal?:AbortSignal,language:Language='en',definitionLanguage:DefinitionLanguage='en',options:{wordParts?:boolean}={}){
 return lookup(word,signal,language,definitionLanguage,false,options.wordParts!==false);
}
export function lookupReaderDictionary(word:string,signal?:AbortSignal,language:Language='en',definitionLanguage:DefinitionLanguage='en'){
 return lookup(word,signal,language,definitionLanguage,true);
}
async function lookup(rawWord:string,signal:AbortSignal|undefined,language:Language,definitionLanguage:DefinitionLanguage,allowLemma:boolean,includeWordParts=true):Promise<DictionaryEntry>{
 const word=dictionaryWordSchema.parse(rawWord);signal?.throwIfAborted();
 if(language!=='en'&&language!=='es')throw new DictionaryError('不支持的词库语言',400);
 if(definitionLanguage!=='en'&&definitionLanguage!=='zh')throw new DictionaryError('不支持的释义语言',400);
 const chinese=definitionLanguage==='zh',ecdict=chinese&&language==='en';
 const exact=await readRecord(word,signal,language,definitionLanguage);
 let record=exact, definitionLemma:string|undefined, otherSurface:typeof exact;
 let formNote:string|undefined, formNoteSource:DictionarySource|undefined;
 let competingMeanings:DictionaryMeaning[]|undefined;
 let displayedGlosses:string[]|undefined, projectedParts:readonly string[]|undefined, editorial=false;
 const otherLanguage:DefinitionLanguage=chinese?'en':'zh';
 const inSelected=chinese?verifiedChineseGlossLemma:verifiedDictionaryLemma;
 if(!exact && allowLemma){
  // The other language supplies a form-of link, never a translated definition.
  otherSurface=await readRecord(word,signal,language,otherLanguage);
  if(otherSurface){
   const candidate=(chinese?verifiedDictionaryLemma:verifiedChineseGlossLemma)(word,language,otherSurface[3]);
   if(candidate){
    const base=await readRecord(candidate,signal,language,definitionLanguage);
    if(base){
     const surfaceParts=projectSurfaceParts(otherSurface[2],otherSurface[3]);
     const lexical=base[3].filter(g=>!inSelected(candidate,language,[g]));
     const senses=projectLemmaSenses(candidate,language,definitionLanguage,base,surfaceParts,lexical);
     if(senses.length){record=base;definitionLemma=candidate;displayedGlosses=senses;projectedParts=surfaceParts;}
    }
   }
  }
 }else if(exact && allowLemma){
  const glosses=exact[3], candidate=inSelected(word,language,glosses);
  if(candidate){
   // An existing entry may contain only grammar. Enrich, but keep that usable
   // original entry if the optional shard is missing, unreadable, or circular.
   const curated=chinese&&language==='es'?readerSpanishApocopeGloss(word,candidate):undefined;
   const base=curated?undefined:await readRecord(candidate,signal,language,definitionLanguage).catch(()=>{signal?.throwIfAborted();return undefined;});
   const surfaceParts=projectSurfaceParts(exact[2],glosses);
   const lexical=base?.[3].filter(gloss=>!inSelected(candidate,language,[gloss]));
   const senses=curated?[curated]:base&&lexical?projectLemmaSenses(candidate,language,definitionLanguage,base,surfaceParts,lexical):[];
   if(senses.length){
    record=base??exact; definitionLemma=candidate; displayedGlosses=senses;
    projectedParts=surfaceParts; editorial=Boolean(curated);
    formNote=glosses.map(g=>g.replace(/^(?:n|v|vt|vi|adj|adv|pron|det)\.\s*/,'').replace(/([\p{Script=Latin}\p{M}])\s*的/u,'$1 的')).join('；');
    formNoteSource=citationFor(exact[0],language,definitionLanguage);
   }
  }else{
   // Extract a translation explicitly printed WITH the surface form. It is
   // more specific than its lemma (e.g. cualquier means "any", not "a nobody").
   const separate=chinese?separateChineseApocopeGloss:separateEnglishApocopeGloss;
   const notes:string[]=[],lexical:string[]=[],relations:string[]=[];
   for(const gloss of glosses){
    const split=separate(word,language,gloss);
    if(split){lexical.push(split.definition);notes.push(split.formNote);}
    else if(inSelected(word,language,[gloss]))relations.push(gloss);
    else lexical.push(gloss);
   }
   // Independent meanings take precedence without losing the other senses.
   displayedGlosses=[...lexical,...relations];
   if(notes.length)formNote=[...new Set(notes)].join('；');
   if(language==='es'&&!lexical.length)competingMeanings=await spanishCompetingMeanings(word,exact,definitionLanguage,signal);
  }
 }
 if(!record)throw new DictionaryError(allowLemma?'所选词库未找到这个词或其可确认原形的释义。':'本站词库暂未收录该词。',404);
 const [original,,baseParts,definitions]=record;
 const parts=projectedParts??baseParts;
 let englishGlosses=language==='en'&&!chinese?exact?.[3]:undefined;
 let phonetic=exact?.[1]??'',phoneticSource:DictionarySource|undefined;
 if(exact && phonetic && definitionLemma)phoneticSource=citationFor(exact[0],language,definitionLanguage);
 if(!exact || (chinese&&(ecdict||!phonetic.trim()))){
  try{
   const pronunciation=otherSurface??await readRecord(word,signal,language,'en');
   const pronunciationLanguage=otherSurface?otherLanguage:'en';
   if(language==='en'&&pronunciationLanguage==='en')englishGlosses=pronunciation?.[3];
   const ipa=pronunciation?.[1].trim();
   if(pronunciation&&ipa&&/\/[^/\r\n]+\/|\[[^\]\r\n]+\]/.test(ipa)){
    phonetic=ipa;
    phoneticSource=citationFor(pronunciation[0],language,pronunciationLanguage);
   }
  }catch{signal?.throwIfAborted();}
 }
 signal?.throwIfAborted();
 const citation=editorial
  ? {source:'DeepReader 西语学习释义',sourceUrl:'/dictionaries/reader-apocope-notice.txt',attribution:'DeepReader 编写 · 限于单数名词前的用法'}
  : citationFor(original,language,definitionLanguage);
 // Enrichment is optional and shares the pronunciation read; no additional IO.
 let formation:Dictionary['formation'];
 if(language==='en' && !englishWordFormation(word,'en','en')){
  const parts=lookupDerivationalParts(word);
  formation=parts?{kind:'derivation',word,...parts}:verifiedInflection(word,englishGlosses??[]);
 }
 // Word-parts are optional. A missing local enrichment file must not hide
 // the clicked word's definition, nor trigger an AI or network request.
 const wordParts=includeWordParts?(await resolveIndexedWordParts(word,language)??undefined):undefined;
 signal?.throwIfAborted();
 const glosses=(displayedGlosses??definitions).map(g=>{
  // Only suppress a redundant POS tag when the dictionary already labels
  // the whole group with that exact POS. Preserve embedded multi-POS entries.
  if(!allowLemma || !chinese || parts.length!==1)return g;
  const prefix=/^(adj|adv|pron|det|prep|conj|num)\.\s+/.exec(g);
  return prefix?.[1]===parts[0]?g.slice(prefix[0].length):g;
 });
 return {word,...(formNote?{formNote}:{}),...(formNoteSource?{formNoteSource}:{}),...(definitionLemma?{definitionLemma}:{}),...(formation?{formation}:{}),...(wordParts?{wordParts}:{}),phonetic,...(phoneticSource?{phoneticSource}:{}),meanings:competingMeanings??[{partOfSpeech:parts.map(p=>pos[p]||p).join(' / '),definitions:glosses.map(definition=>({definition}))}],provider:editorial?'local-reader-gloss':ecdict?'local-ecdict':'local-wiktionary',sourceLanguage:language,definitionLanguage,...citation,datasetVersion:(chinese?chineseSources:sources).version};
}
