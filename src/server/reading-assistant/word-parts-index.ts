import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {exactWordPartsDecision,resolveWordParts} from '@/lib/word-parts/resolve';
import type {Derivation,WordPartsOptions} from '@/lib/word-parts/types';

type Index = {
  basic: Set<string>;
  edges: Readonly<Record<string,readonly [base:string,label:string,line:number]>>;
  forms: Readonly<Record<string,string>>;
};
let loading: Promise<Index> | undefined;
function loadIndex(): Promise<Index> {
  // A single small, versioned dictionary for the server process. Never bundled
  // into the popup or fetched from a third party. Retry an optional IO failure.
  return loading ??= readFile(path.join(process.cwd(),'public','dictionaries','word-parts-en-v2.json.gz'))
    .then(packed => {
      const data = JSON.parse(gunzipSync(packed,{maxOutputLength:8_000_000}).toString());
      if (data.version!==2 || !Array.isArray(data.basic) || !data.edges || !data.forms) throw Error('Invalid English word-parts index');
      return {basic:new Set<string>(data.basic),edges:data.edges,forms:data.forms};
    }).catch((error:unknown) => { loading=undefined; throw error; });
}

export async function readWordPartsEvidence(word: string): Promise<WordPartsOptions> {
  if (!/^[a-z]{1,64}$/.test(word)) return {};
  const {basic,edges,forms}=await loadIndex();
  const lemmas:string[]=[], basicWords:string[]=[], derivations:Record<string,Derivation>=Object.create(null);
  // Only normalize through explicit form-of records or a POS-verified adverb
  // edge. A productive prefix/suffix's lexical base is NOT a missing lemma.
  const visited=new Set<string>();
  for(let current=word; visited.size<6&&!visited.has(current);){
    visited.add(current);
    if(basic.has(current)) basicWords.push(current);
    const form=Object.hasOwn(forms,current)?forms[current]:undefined;
    if(form && !visited.has(form)){lemmas.push(form); current=form; continue;}
    const edge=Object.hasOwn(edges,current)?edges[current]:undefined;
    if(!edge) break;
    const [base,label]=edge;
    const type=label.endsWith('-')?'prefix':'suffix';
    const affix=label.replace('-','');
    derivations[current]={base,affix,type};
    if(affix!=='ly'||type!=='suffix'||visited.has(base))break;
    lemmas.push(base); current=base;
  }
  return {lemmas,derivations,basicWords};
}

export async function resolveIndexedWordParts(word:string,language:string){
 const exact=exactWordPartsDecision(word,language);
 if(exact!==undefined)return exact;
 // Unavailable optional evidence must not hide an independently verified definition.
 const evidence=await readWordPartsEvidence(word).catch(()=>({}));
 return resolveWordParts(word,language,evidence);
}
