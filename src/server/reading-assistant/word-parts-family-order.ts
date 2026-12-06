import type {Prisma} from '@prisma/client';
import type {WordPartsGuide} from '@/lib/word-parts/types';
import {prisma} from '@/lib/prisma';
import {reviewableSenseWhere} from '@/server/review/eligibility';

function queryFor(scope:{userId:string;workspaceId:string}, words:string[],sourceLanguage:'en'|'es') {
 return {
  where:{...reviewableSenseWhere(scope),sourceLanguage,lemma:{in:words}},
  select:{lemma:true,cards:{where:{ability:'recognition',archivedAt:null},take:1,select:{
   logs:{where:scope,take:1,orderBy:[{reviewedAt:'desc'},{id:'desc'}],select:{rating:true}},
  }}},take:60,
 } satisfies Prisma.VocabularySenseFindManyArgs;
}
const readDefault=(query:ReturnType<typeof queryFor>)=>prisma.vocabularySense.findMany(query);
// No shared per-user cache, no book/quote data, no change to FSRS state.
// Only prioritize; do not label an entire family or every sense as "known".
export async function personalizeFamilyOrder(guide:WordPartsGuide,user:{id:string;workspaceId:string|null},read:typeof readDefault=readDefault,sourceLanguage:'en'|'es'='en'):Promise<WordPartsGuide>{
 if(!user.workspaceId)return guide;
 const words=[...new Set(guide.parts.flatMap(part=>part.family?.map(x=>x.word)??[]))];
 if(words.length<2 || words.length>25)return guide;
 try{
  const rows=await read(queryFor({userId:user.id,workspaceId:user.workspaceId},words,sourceLanguage));
  const familiar=new Set(rows.filter(r=>['good','easy'].includes(r.cards[0]?.logs[0]?.rating??'')).map(r=>r.lemma));
  if(!familiar.size)return guide;
  return {...guide,parts:guide.parts.map(part=>!part.family?part:{...part,family:[...part.family].sort((a,b)=>Number(familiar.has(b.word))-Number(familiar.has(a.word)))})};
 }catch{return guide;}
}
