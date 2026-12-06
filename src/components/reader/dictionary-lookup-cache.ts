import type {Dictionary} from '@/types/reading-tools';

type Identity={workspaceId?:string|null;userId:string;word:string;sourceLanguage:'en'|'es';definitionLanguage:'en'|'zh'};
const normalize=(word:string)=>word.normalize('NFC').toLowerCase().replaceAll('’',"'");
export function identifyDictionaryLookup({workspaceId,userId,word,sourceLanguage,definitionLanguage}:Identity){
 const headword=normalize(word);
 return {headword,sourceLanguage,definitionLanguage,key:JSON.stringify([workspaceId,userId,headword,sourceLanguage,definitionLanguage])};
}
type Lookup=ReturnType<typeof identifyDictionaryLookup>;

/** Reader session only. In particular, never persist personalized word families or clicked words. */
export class DictionaryLookupCache {
 private readonly entries=new Map<string,{entry:Dictionary;expires:number}>();
 constructor(private readonly limit=64,private readonly ttlMs=5*60_000){}

 // A pure read is safe during render. Entries expire from their original write,
 // not their last read, so repeatedly opening a personalized family cannot pin it.
 peek(lookup:Lookup):Dictionary|undefined{
  const hit=this.entries.get(lookup.key);
  if(hit&&hit.expires>Date.now())return hit.entry;
 }

 /** Legacy/unlabelled and guide-only responses can display once, but never become hits. */
 acceptResponse(lookup:Lookup,data:Dictionary):boolean{
  if(!data || typeof data.word!=='string' || normalize(data.word)!==lookup.headword ||
   (data.sourceLanguage!==undefined && data.sourceLanguage!==lookup.sourceLanguage) ||
   (data.definitionLanguage!==undefined && data.definitionLanguage!==lookup.definitionLanguage) ||
   !Array.isArray(data.meanings) || !data.meanings.every(m=>Array.isArray(m?.definitions)&&
    m.definitions.every(d=>typeof d?.definition==='string')))return false;
  if(data.sourceLanguage===lookup.sourceLanguage && data.definitionLanguage===lookup.definitionLanguage &&
   !data.definitionMissing && data.meanings.some(m=>m.definitions.some(d=>d.definition.trim()))){
   this.entries.delete(lookup.key);
   this.entries.set(lookup.key,{entry:data,expires:Date.now()+this.ttlMs});
   if(this.entries.size>this.limit)this.entries.delete(this.entries.keys().next().value!);
  }
  return true;
 }
}
