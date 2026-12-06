import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {lookupSpanishReviewed} from '@/lib/word-parts/spanish-reviewed';
import type {Gloss, WordPart, WordPartsGuide} from '@/lib/word-parts/types';

type FormShard = Record<string, readonly [base: string, label: number]>;
type Lexicon = {
  version: number; labels: readonly Gloss[]; affixes: Record<string, Gloss>;
  edges: Record<string, readonly [base: string, affix: string]>;
};

async function loadPacked<T>(filename:string):Promise<T> {
  const bytes=await readFile(path.join(process.cwd(),'public','dictionaries','word-parts-es',filename+'.json.gz'));
  return JSON.parse(gunzipSync(bytes,{maxOutputLength:2_000_000}).toString('utf8')) as T;
}

let lexicon: Promise<Lexicon> | undefined;
function metadata() {
  return lexicon ??= loadPacked<Lexicon>('lexicon').then(idx=>{
    if(idx.version!==1 || !Array.isArray(idx.labels) || !idx.affixes || !idx.edges)
      throw Error('Invalid Spanish learning index');
    return idx;
  }).catch((err:unknown)=>{lexicon=undefined; throw err;});
}
// Spanish has hundreds of thousands of inflected surface forms. Only retain
// 8 of the 256 ~70 KiB (uncompressed JSON) partitions. A base lookup does
// not require a second form partition. Cold reads for the same shard coalesce.
const shards=new Map<number,Promise<FormShard>>();
function formShard(word:string) {
  const id=createHash('sha256').update(word).digest()[0];
  let task=shards.get(id);
  if(task)shards.delete(id);
  else {
    task=loadPacked<FormShard>(id.toString(16).padStart(2,'0')).catch((err:unknown)=>{
      if(shards.get(id)===task)shards.delete(id);
      throw err;
    });
  }
  shards.set(id,task);
  if(shards.size>8)shards.delete(shards.keys().next().value!);
  return task;
}

function derived(word:string,idx:Lexicon,depth=0):WordPartsGuide|null {
  const reviewed=lookupSpanishReviewed(word);
  if(reviewed)return reviewed;
  if(depth>=3 || !Object.hasOwn(idx.edges,word))return null;
  const [base,a]=idx.edges[word];
  const gloss=idx.affixes[a];
  if(!gloss || word===base)return null;
  const surface=a.split(':',1)[0];
  const isPrefix=surface.endsWith('-');
  const affix:WordPart={text:surface,kind:isPrefix?'prefix':'suffix',...(gloss[0]?{gloss}:{})};
  const deeper=derived(base,idx,depth+1);
  // The lexical base is the dictionary lemma (e.g. rápido in rápidamente);
  // do not invent a bound root by removing a final vowel. Keep the cue short.
  const stem:readonly WordPart[]=deeper?.parts.length && deeper.parts.length<=3 ?
    deeper.parts : [{text:base,kind:'base',...(deeper?.meaning?{gloss:deeper.meaning}:{})}];
  return {lemma:word,parts:isPrefix?[affix,...stem]:[...stem,affix],source:'morphynet'};
}

/** An optional, offline reading aid. Never matches by word ending, calls the
 * model, normalizes away accents or overrides a conflicting dictionary sense. */
export async function lookupSpanishWordParts(raw:string): Promise<WordPartsGuide|null> {
  const word=raw.trim().normalize('NFC').toLowerCase();
  if(!/^[a-záéíóúüñ]{1,64}$/u.test(word))return null;
  const exact=lookupSpanishReviewed(word);
  if(exact)return exact;
  try {
    const idx=await metadata();
    const direct=derived(word,idx);
    if(direct)return direct;
    const shard=await formShard(word);
    if(!Object.hasOwn(shard,word))return null;
    const [lemma,encodedLabel]=shard[word];
    // One compact signed ID preserves the provenance of each form's evidence.
    const source=encodedLabel<0?'zhwiktionary':'wiktionary';
    const label=idx.labels[encodedLabel<0?~encodedLabel:encodedLabel];
    if(!label || lemma===word)return null;
    const guide=derived(lemma,idx);
    return {...(guide??{lemma,parts:[],source}), formOf:{lemma,label,source}};
  }catch {
    // This optional evidence must not break a real dictionary definition.
    return null;
  }
}
