// Verified lemma-only fallback. No suffix splitting, language models or network.
// npx tsx scripts/dictionaries/build-word-parts-form-links.ts [--check]
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {gunzipSync,gzipSync} from 'node:zlib';
import {verifiedDictionaryLemma,verifiedChineseGlossLemma} from '../../src/server/reading-assistant/dictionary-lemma';
import w from './sources.json';
import c from './chinese-sources.json';

const data=join(process.cwd(),'public/dictionaries'),out=join(data,'word-parts-forms-v1');
const check=process.argv.includes('--check');
type RecordRow=[string,string,string[],string[]];
const shards=Array.from({length:256},(_,i)=>i.toString(16).padStart(2,'0'));
function write(name:string,data:Buffer|string){
 const path=join(out,name);
 if(check){if(!readFileSync(path).equals(Buffer.from(data)))throw Error('Stale '+name);}
 else writeFileSync(path,data);
}
if(!check)mkdirSync(out,{recursive:true});
const manifest={version:1,sources:[w.version,c.version],languages:{} as Record<string,unknown>,shards:{} as Record<string,{count:number;sha256:string;bytes:number}>};
for(const lang of ['en'] as const){
 const allowed=new Set<string>(),links=new Map<string,[string,0|1]>();
 for(const id of shards){
  const native=JSON.parse(gunzipSync(readFileSync(join(data,w.version,lang,id+'.bin'))).toString()) as Record<string,RecordRow>;
  const zh=JSON.parse(readFileSync(join(data,c.version,lang,id+'.json'),'utf8')) as Record<string,RecordRow>;
  for(const dict of [native,zh])for(const [word,rec] of Object.entries(dict)){
   if(rec[0]===word&&!rec[2].includes('name'))allowed.add(word);
  }
  for(const [word,rec] of Object.entries(native)){
   if(rec[0]!==word||rec[2].includes('name'))continue;
   const base=verifiedDictionaryLemma(word,lang,rec[3]);
   if(!base)continue;
   const bilingual=Object.hasOwn(zh,word)?zh[word]:null;
   // A second source may record an independent sense or a competing lemma.
   if(bilingual&&verifiedChineseGlossLemma(word,lang,bilingual[3])!==base)continue;
   links.set(word,[base,0]);
  }
  // English and Chinese source-only spellings sometimes include transcription
  // errors (e.g. outriden, adyda). For ECDICT-only links use reviewed pairs.
  const vetted=new Map([['eaux','eau'],['outbade','outbid'],['semicontinua','semicontinuum'],
   ['vertigines','vertigo'],['membra','membrum'],['pectines','pecten'],['almightiest','almighty']]);
  for(const [word,rec] of Object.entries(zh)){
   if(Object.hasOwn(native,word)||rec[0]!==word||rec[2].includes('name'))continue;
   const base=verifiedChineseGlossLemma(word,lang,rec[3]);
   if(base&&vetted.get(word)===base)links.set(word,[base,1]);
  }
 }
 const chunks=Array.from({length:16},()=>Object.create(null) as Record<string,[string,0|1]>);
 let verified=0,chineseOnly=0;
 for(const word of [...links.keys()].sort()){
  const [base,source]=links.get(word)!;
  if(!allowed.has(base))continue;
  const bucket=createHash('sha256').update(word).digest()[0]>>4;
  chunks[bucket][word]=[base,source];verified++;chineseOnly+=source;
 }
 for(const [bucket,rows] of chunks.entries()){
  const name=lang+'-'+bucket.toString(16)+'.json.gz',buf=gzipSync(JSON.stringify(rows),{level:9});
  write(name,buf);manifest.shards[name]={count:Object.keys(rows).length,sha256:createHash('sha256').update(buf).digest('hex'),bytes:buf.length};
 }
 manifest.languages[lang]={verified,chineseOnly};console.log(lang,{verified,chineseOnly});
}
write('manifest.json',JSON.stringify(manifest,null,2)+'\n');
