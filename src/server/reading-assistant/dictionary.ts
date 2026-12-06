import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import path from 'node:path';
import {z} from 'zod';
import {sharedRequest} from './cancellation';
import {lookupDerivationalParts} from './derivational-data';
import {verifiedInflection} from './verified-inflection';
import {verifiedChineseGlossLemma,verifiedDictionaryLemma} from './dictionary-lemma';
import {resolveWordParts} from '@/lib/word-parts/resolve';
import {readWordPartsEvidence} from './word-parts-index';
import {englishWordFormation} from '@/lib/english-word-formation';
import type {Dictionary, DictionarySource} from '@/types/reading-tools';
import sources from '../../../scripts/dictionaries/sources.json';
import chineseSources from '../../../scripts/dictionaries/chinese-sources.json';

// Both languages support NFC accents, hyphens and normalized apostrophes.
export const dictionaryWordSchema=z.string().trim().transform(word=>word.normalize('NFC').toLowerCase().replaceAll('’',"'")).pipe(z.string().min(1).max(64).regex(/^[\p{Script=Latin}\p{M}]+(?:['-][\p{Script=Latin}\p{M}]+)*$/u));
export const spanishDictionaryWordSchema=dictionaryWordSchema;
export type DictionaryEntry=Dictionary&{phonetic:string;sourceLanguage?:'en'|'es';datasetVersion?:string};
export class DictionaryError extends Error{constructor(message:string,public status:number){super(message);}}
const recordSchema=z.tuple([z.string(),z.string(),z.array(z.string()),z.array(z.string()).min(1)]);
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
// Machine consumers (POS and vocabulary sense identities) keep exact matching.
export function lookupDictionary(word:string,signal?:AbortSignal,language:Language='en',definitionLanguage:DefinitionLanguage='en'){
 return lookup(word,signal,language,definitionLanguage,false);
}
export function lookupReaderDictionary(word:string,signal?:AbortSignal,language:Language='en',definitionLanguage:DefinitionLanguage='en'){
 return lookup(word,signal,language,definitionLanguage,true);
}
async function lookup(rawWord:string,signal:AbortSignal|undefined,language:Language,definitionLanguage:DefinitionLanguage,allowLemma:boolean):Promise<DictionaryEntry>{
 const word=dictionaryWordSchema.parse(rawWord);signal?.throwIfAborted();
 if(language!=='en'&&language!=='es')throw new DictionaryError('不支持的词库语言',400);
 if(definitionLanguage!=='en'&&definitionLanguage!=='zh')throw new DictionaryError('不支持的释义语言',400);
 const chinese=definitionLanguage==='zh',ecdict=chinese&&language==='en';
 let record=await readRecord(word,signal,language,definitionLanguage);
 let definitionLemma:string|undefined, surfaceEvidence:typeof record;
 const otherLanguage:DefinitionLanguage=chinese?'en':'zh';
 if(!record && allowLemma){
  // The other local dictionary can supply a form-of link, never the translation.
  // One evidence read and at most one lemma read; no suffix guessing or recursion.
  surfaceEvidence=await readRecord(word,signal,language,otherLanguage);
  if(surfaceEvidence){
   const candidate=(chinese?verifiedDictionaryLemma:verifiedChineseGlossLemma)(word,language,surfaceEvidence[3]);
   if(candidate){
    record=await readRecord(candidate,signal,language,definitionLanguage);
    if(record)definitionLemma=candidate;
   }
  }
 }
 if(!record)throw new DictionaryError(allowLemma?'所选词库未找到这个词或其可确认原形的释义。':'本站词库暂未收录该词。',404);
 const [original,sourcePhonetic,parts,definitions]=record;
 let englishGlosses=language==='en'&&!chinese&&!definitionLemma?definitions:undefined;
 let phonetic=definitionLemma?'':sourcePhonetic,phoneticSource:DictionarySource|undefined;
 // ECDICT sometimes uses older notation, while some zh-Wiktionary records
 // omit pronunciation. Enrich only from the same headword and language.
 if(definitionLemma || (chinese&&(ecdict||!phonetic.trim()))){
  try{
   const pronunciation=surfaceEvidence??await readRecord(word,signal,language,'en');
   const pronunciationLanguage=surfaceEvidence?otherLanguage:'en';
   if(language==='en'&&pronunciationLanguage==='en')englishGlosses=pronunciation?.[3];
   const ipa=pronunciation?.[1].trim();
   if(pronunciation&&ipa&&/\/[^/\r\n]+\/|\[[^\]\r\n]+\]/.test(ipa)){
    phonetic=ipa;
    phoneticSource=citationFor(pronunciation[0],language,pronunciationLanguage);
   }
  }catch{signal?.throwIfAborted();} // Optional enrichment must not hide the definitions.
 }
 signal?.throwIfAborted();
 const citation=citationFor(original,language,definitionLanguage);
 // Enrichment is optional and shares the pronunciation read; no additional IO.
 let formation:Dictionary['formation'];
 if(language==='en' && !englishWordFormation(word,'en','en')){
  const parts=lookupDerivationalParts(word);
  formation=parts?{kind:'derivation',word,...parts}:verifiedInflection(word,englishGlosses??[]);
 }
 // Word-parts are optional. A missing local enrichment file must not hide
 // the clicked word's definition, nor trigger an AI or network request.
 let wordParts: Dictionary['wordParts'];
 if (language==='en') {
  const evidence=await readWordPartsEvidence(word).catch(()=>({}));
  signal?.throwIfAborted();
  wordParts=resolveWordParts(word,language,evidence)??undefined;
 }
 return {word,...(definitionLemma?{definitionLemma}:{}),...(formation?{formation}:{}),...(wordParts?{wordParts}:{}),phonetic,...(phoneticSource?{phoneticSource}:{}),meanings:[{partOfSpeech:parts.map(p=>pos[p]||p).join(' / '),definitions:definitions.map(definition=>({definition}))}],provider:ecdict?'local-ecdict':'local-wiktionary',sourceLanguage:language,definitionLanguage,...citation,datasetVersion:(chinese?chineseSources:sources).version};
}
