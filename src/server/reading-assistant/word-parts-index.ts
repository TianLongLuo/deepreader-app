import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {exactWordPartsDecision,isSuppressedEnglishSurface,resolveWordParts} from '@/lib/word-parts/resolve';
import {englishFormLink} from './word-parts-form-links';
import {isAmbiguousEnglishAgentEdge,lookupEnglishSupplement} from './word-parts-en-extra';
import {lookupSpanishWordParts} from './word-parts-es';
import {hasSemanticCue} from '@/lib/word-parts/display';
import type {WordPartsGuide,Derivation,WordPartsOptions} from '@/lib/word-parts/types';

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
    if(type==='suffix'&&(affix==='er'||affix==='or')&&isAmbiguousEnglishAgentEdge(current))break;
    derivations[current]={base,affix,type};
    if(affix!=='ly'||type!=='suffix'||visited.has(base))break;
    lemmas.push(base); current=base;
  }
  return {lemmas,derivations,basicWords};
}

export async function resolveIndexedWordParts(raw:string,language:string):Promise<WordPartsGuide|null>{
 const word=raw.trim().normalize('NFC').toLowerCase().replaceAll('’',"'");
 if(language==='es')return lookupSpanishWordParts(word).catch(()=>null);
 if(language!=='en'||!word||word.length>64||isSuppressedEnglishSurface(word))return null;
 const exact=exactWordPartsDecision(word,language);
 if(exact)return exact;
 const original=await englishDerivation(word);
 if(original?.story||hasSemanticCue(original,'en'))return original;
 const link=await englishFormLink(word).catch(()=>undefined);
 if(!link)return original;
 const [lemma,fromChinese]=link, source=fromChinese?'ecdict':'wiktionary';
 const formOf:NonNullable<WordPartsGuide['formOf']>={lemma,label:['原形','Base form'],source};
 const base=exactWordPartsDecision(lemma,'en');
 const guide=base===undefined?await englishDerivation(lemma):base;
 if(guide&&(guide.story||hasSemanticCue(guide,'en')))return {...guide,formOf};
 // Preserve existing guide data for consumers, even if its bare nominal
 // boundary is rightly suppressed in the popup. Show the genuine lemma only.
 return original?{...original,formOf}:{lemma,source,parts:[],formOf};
}

async function englishDerivation(word:string):Promise<WordPartsGuide|null>{
 // An optional graph or disk failure must never discard a real definition.
 const evidence=await readWordPartsEvidence(word).catch(()=>({} as WordPartsOptions));
 const primary=resolveWordParts(word,'en',evidence);
 if(primary?.story||hasSemanticCue(primary,'en'))return primary;
 const more=await lookupEnglishSupplement(word).catch(()=>null);
 return hasSemanticCue(more,'en')?more:primary??more;
}
