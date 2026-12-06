// English fallback only. The Spanish graph already indexes both gloss corpora.
// Load bounded, versioned local shards. Concurrent reads coalesce; a failure
// is not cached. The public dictionary route independently validates user input.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';

type Row=[string,0|1];
const loads=new Map<string,Promise<Record<string,Row>>>();
export async function englishFormLink(word:string):Promise<Row|undefined>{
 if(!word||word.length>64)return;
 const key=createHash('sha256').update(word).digest('hex')[0];
 let data=loads.get(key);
 if(!data){
  data=readFile(join(process.cwd(),'public/dictionaries/word-parts-forms-v1','en-'+key+'.json.gz'))
   .then(bytes=>JSON.parse(gunzipSync(bytes,{maxOutputLength:2_000_000}).toString()) as Record<string,Row>);
  const started=data;
  data.catch(()=>{if(loads.get(key)===started)loads.delete(key);});
  if(loads.size>=4)loads.delete(loads.keys().next().value!);
  loads.set(key,data);
 }
 const shard=await data;
 return Object.hasOwn(shard,word)?shard[word]:undefined;
}
