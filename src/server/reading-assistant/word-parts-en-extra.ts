import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {guideForVerifiedEdge} from '@/lib/word-parts/affixes';
import {lookupRootGuide} from '@/lib/word-parts/root-catalog';
import {exactWordPartsDecision} from '@/lib/word-parts/resolve';
import type {Gloss,WordPartsGuide} from '@/lib/word-parts/types';

import vetoedLegacyAgentHeads from '../../../public/dictionaries/word-parts-en-extra/legacy-agent-veto.json';

const legacyAgentVeto=new Set(vetoedLegacyAgentHeads);
// Applies to an agent edge at this particular lexical headword, not to the
// clicked surface, other derivations or independently attested form links.
export function isAmbiguousEnglishAgentEdge(lemma:string):boolean{
 return legacyAgentVeto.has(lemma);
}

type Edge = readonly [base:string,label:string,morphynetLine:number];
type Row = string|Edge;
type Entries = Readonly<Record<string,Row>>;
const loads=new Map<number,Promise<Entries>>();
const wordPattern=/^[a-z]{2,45}(?:-[a-z]{1,15})?$/;
const compounds:Record<string,Gloss>={
 '-free':['不含；免于','free of'], '-proof':['能防…的','resistant to'], '-resistant':['耐；抗','resistant to'],
 '-wide':['遍及','throughout'], '-based':['基于；设在','based on or in'], '-powered':['由…驱动','powered by'],
 '-shaped':['…形的','in the shape of'], '-sized':['与…大小相近','the size of'], '-rich':['富含','rich in'],
 '-driven':['由…驱动','driven by'], '-borne':['由…携带或传播','carried by'], '-dependent':['依赖','dependent on'],
 '-specific':['特定于','specific to'],
};
async function readRow(word:string):Promise<Row|undefined>{
 if(!wordPattern.test(word))return;
 const n=word.charCodeAt(0)%16;
 let pending=loads.get(n);
 if(!pending){
   // Exactly 16 bounded, local shards. Reads/decodes occur once per shard
   // and concurrent lookups share the same promise. No API/LLM requests.
   pending=readFile(path.join(process.cwd(),'public','dictionaries','word-parts-en-extra',n.toString(16)+'.json.gz')).then(bytes=>{
     const decoded=JSON.parse(gunzipSync(bytes,{maxOutputLength:2_000_000}).toString('utf8'));
     if(decoded.version!==1 || !decoded.entries || typeof decoded.entries!=='object')throw Error('Invalid English word-parts shard');
     return decoded.entries as Entries;
   }).catch((error:unknown)=>{loads.delete(n);throw error;});
   loads.set(n,pending);
 }
 const entries=await pending;
 return Object.hasOwn(entries,word)?entries[word]:undefined;
}
function toGuide(word:string,row:Edge):WordPartsGuide|null{
 const [base,label,line]=row;
 if(!/^[a-z]{2,45}$/.test(base)||typeof label!=='string'||!Number.isSafeInteger(line)||line<0)return null;
 if(Object.hasOwn(compounds,label)){
   if(line!==0 || !(word===base+label || word===base+label.slice(1)))return null;
   return {lemma:word,source:'wiktionary',parts:[{kind:'base',text:base},{kind:'suffix',text:label,gloss:compounds[label]}]};
 }
 const type=label.endsWith('-')?'prefix':'suffix',affix=label.replace('-','');
 const guide=guideForVerifiedEdge(word,{base,affix,type});
 return guide&&{...guide,source:line?'morphynet':'wiktionary'};
}
function spelledParts(guide:WordPartsGuide){
 return guide.parts.map(p=>p.text.replaceAll('-','')).join('');
}
async function extra(word:string):Promise<WordPartsGuide|null>{
 const surface=word.trim().toLowerCase();
 if(!wordPattern.test(surface) || exactWordPartsDecision(surface,'en')===null)return null;
 let lemma=surface,row=await readRow(lemma);
 if(typeof row==='string'){
   if(!wordPattern.test(row)||exactWordPartsDecision(row,'en')===null)return null;
   lemma=row;row=await readRow(lemma);
 }
 if(!Array.isArray(row)||row.length!==3)return null;
 const [base,label,line]=row,guide=toGuide(lemma,[base,label,line]);
 if(!guide)return null;
 // Only enrich noun stems for a clear quality sense. No base's modern
 // meaning is attributed to the entire derivative (or to a lexicalized homonym).
 if(label==='-ness'||label==='-ity'){
   const reviewed=lookupRootGuide(base);
   if(reviewed?.meaning&&!reviewed.story && reviewed.parts.at(-1)?.kind==='suffix' &&
      ['-able','-ible','-ful','-less','-ive','-ous','-al'].includes(reviewed.parts.at(-1)!.text)){
     return {...guide,parts:[{...guide.parts[0],gloss:reviewed.meaning},guide.parts[1]]};
   }
   // If spelling is perfectly transparent, allow ONE additional verified
   // boundary rather than leaving e.g. characterless inside -ness opaque.
   if(lemma===base+label.slice(1)){
     const nested=await readRow(base);
     if(Array.isArray(nested) && nested.length===3 &&
        ['un-','non-','mis-','over-','under-','-less','-ful','-able','-like','-free','-proof'].includes(nested[1])){
       const inner=toGuide(base,[nested[0],nested[1],nested[2]]);
       if(inner && inner.source===guide.source && spelledParts(inner)===base){
         return {...guide,parts:[...inner.parts,guide.parts[1]]};
       }
     }
   }
 }
 return guide;
}
export async function lookupEnglishSupplement(word:string):Promise<WordPartsGuide|null>{
 // An optional missing/corrupt dictionary never suppresses a definition.
 return extra(word).catch(()=>null);
}
