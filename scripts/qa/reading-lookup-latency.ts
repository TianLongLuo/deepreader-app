/** Read-only A/B of the actual streaming service using two EN and two ES synthetic
 * lookups. Default is an offline self-check. Live: NODE_ENV=production DEEPREADER_LOOKUP_AB_LIVE=1
 * node --env-file=.env.production --import tsx scripts/qa/reading-lookup-latency.ts --max-calls 8
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {access} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import ts from 'typescript';
import type {ResolvedAIConfig} from '../../src/server/ai/config-resolver';
import type * as LookupService from '../../src/server/reading-assistant/service';
import type * as StreamService from '../../src/server/reading-assistant/stream-service';
import type {AICompletionRequest} from '../../src/types/ai';
import {readContextualWordLines} from '../../src/lib/contextual-word-lines';

const baseline='031efee9aa8c5fb757d2947f0236fa1c8b3c1e01';
const maxCalls=8;
type Version='before'|'after';
type Pipeline={make:typeof LookupService.readingCompletionRequest;run:typeof StreamService.streamReadingAnswer;parse:typeof LookupService.readingRequestSchema.parse};
type Input=LookupService.ReadingRequest;
type Sample={id:string;input:Input;fixtureAnswer:string;sense:RegExp;order:Version[]};
type Timing={version:Version;sample:string;source:'en'|'es';firstVisibleMs:number|null;firstProviderChunkMs:number|null;finishedMs:number|null;providerCalls:number;systemBytes:number|null;userBytes:number|null;tokenCap:number|null;answerChars:number|null;sections:number|null;senseOk:boolean;status:'ok'|'failed'|'timeout'|'retry-limited'};

const input=(sourceLanguage:'en'|'es',targetWord:string,text:string,previousText:string,nextText:string):Input=>({
 documentId:'synthetic-latency-probe',mode:'word',level:'intermediate',language:'Chinese',definitionMode:'bilingual',sourceLanguage,targetWord,text,previousText,nextText,
});
const paragraphs=[
 'El tren cruzaba un valle verde al amanecer. Las casas aparecían detrás de los árboles. Los pasajeros miraban por las ventanas. ',
 'A few people were still out on the water. A row of wooden signs led the way from the car park. Clouds had gathered above the hills. ',
];
const samples:Sample[]=[
 {id:'es-meses',input:input('es','meses','Ana se mudó a Madrid hace unos seis meses. Ya conoce bien el barrio.',
  'Ana visitó a una amiga. Hacía mucho tiempo que no se veían.','La amiga prometió volver.'),fixtureAnswer:'月（mes 的复数）。',sense:/月|半年/,order:['before','after']},
 {id:'en-bank',input:input('en','bank','The river rose overnight. They waited on the bank until a boat arrived. It was cold.',
  'The sky had darkened. The bridge was closed.','One of the passengers waved at them.'),fixtureAnswer:'河岸。',sense:/河岸|河边|岸边|堤岸/,order:['after','before']},
 {id:'es-largas',input:input('es','banco',
  paragraphs[0].repeat(10)+'Al final del paseo había sombra. Se sentó en un banco del parque a descansar. Un perro dormía al lado. '+paragraphs[0].repeat(10),
  paragraphs[0].repeat(10),paragraphs[0].repeat(8)),fixtureAnswer:'长椅。',sense:/椅|长凳|座椅/,order:['after','before']},
 {id:'en-long',input:input('en','charge',
  paragraphs[1].repeat(10)+'The radio had been off all morning. She needed to charge its battery before leaving. She searched for a cable. '+paragraphs[1].repeat(10),
  paragraphs[1].repeat(10),paragraphs[1].repeat(8)),fixtureAnswer:'充电。',sense:/充电|补充电量/,order:['before','after']},
];

function loadBaseline(){
 // Only execute the known old release git object, never a user-supplied ref.
 const git=(...args:string[])=>execFileSync('git',['-c',`safe.directory=${process.cwd()}`,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
 assert.equal(git('rev-parse',`${baseline}^{commit}`).trim(),baseline);
 const seen=new Map<string,unknown>();
 const folder='src/server/reading-assistant';
 const legacyFormatFiles=new Set([
  `${folder}/service.ts`,`${folder}/stream-service.ts`,`${folder}/contextual-word-answer.ts`,
  'src/lib/compact-lookup-request.ts',
 ]);
 function readBaseline(projectFile:string){
  if(seen.has(projectFile))return seen.get(projectFile);
  const file=resolve(projectFile),nativeRequire=createRequire(file);
  const oldSource=git('show',`${baseline}:${projectFile}`);
  const oldJs=ts.transpileModule(oldSource,{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const localModule={exports:{}};seen.set(projectFile,localModule.exports);
  const load=(id:string)=>{
   const path=id.startsWith('@/')?'src/'+id.slice(2)+'.ts':id.startsWith('.')?
    resolve(dirname(file),id+'.ts').slice(process.cwd().length+1):'';
   return legacyFormatFiles.has(path)?readBaseline(path):nativeRequire(id);
  };
  new Function('require','module','exports','__filename','__dirname',oldJs)(load,localModule,localModule.exports,file,dirname(file));
  seen.set(projectFile,localModule.exports);
  return localModule.exports;
 }
 const service=readBaseline(`${folder}/service.ts`) as typeof LookupService;
 const stream=readBaseline(`${folder}/stream-service.ts`) as typeof StreamService;
 return {make:service.readingCompletionRequest,run:stream.streamReadingAnswer,parse:service.readingRequestSchema.parse} satisfies Pipeline;
}

const scope={workspaceId:'synthetic-word-latency',userId:'synthetic-word-latency'};
const send=globalThis.fetch;
let totalRequests=0;
const ms=(duration:number)=>Math.round(duration);
function payload(request:AICompletionRequest){
 return {systemBytes:Buffer.byteLength(request.systemPrompt),userBytes:Buffer.byteLength(request.userPrompt),tokenCap:request.maxTokens??null};
}

async function run(sample:Sample,version:Version,pipeline:Pipeline,config:ResolvedAIConfig,live:boolean):Promise<Timing>{
 const providerStream=config.provider.stream;
 if(!providerStream)throw new Error('Configured provider has no native streaming');
 const result:Timing={sample:sample.id,source:sample.input.sourceLanguage,version,firstVisibleMs:null,finishedMs:null,firstProviderChunkMs:null,
  providerCalls:0,systemBytes:null,userBytes:null,tokenCap:null,answerChars:null,sections:null,senseOk:false,status:'failed'};
 const perTrial=AbortSignal.timeout(25_000),input=pipeline.parse(sample.input);
 const started=performance.now();
 let retryLimited=false;
 // Fail closed: the providers use global fetch, so provider-level retries
 // (not just calls to the stream wrapper) count against the paid budget.
 globalThis.fetch=async(url,options)=>{
  if(!live||totalRequests>=maxCalls||result.providerCalls>=1){retryLimited=true;throw new Error('Synthetic benchmark request limit');}
  const method=(options?.method??(url instanceof Request?url.method:'GET')).toUpperCase();
  const destination=new URL(url instanceof Request?url.url:url);
  if(method!=='POST'||destination.protocol!=='https:')throw new Error('Synthetic benchmark requires a secure provider POST');
  result.providerCalls++;totalRequests++;
  return send(url,{...options,redirect:'error'});
 };
 try{
  const provider={async complete(){throw new Error('Benchmark requires the configured streaming path');},
    async *stream(request:AICompletionRequest){
     Object.assign(result,payload(request));
     let first=true;
     for await(const chunk of providerStream.call(config.provider,request)){
      if(first&&chunk.content){result.firstProviderChunkMs=ms(performance.now()-started);first=false;}
      yield chunk;
     }
    }};
  for await(const event of pipeline.run(scope,input,{...config,provider,cacheEnabled:false,saveRawPrompt:false,saveRawResponse:false,saveRequestInput:false},perTrial)){
   if(event.type==='delta'&&event.text.trim()&&result.firstVisibleMs===null)result.firstVisibleMs=ms(performance.now()-started);
   if(event.type==='complete'){
    result.finishedMs=ms(performance.now()-started);
    result.firstVisibleMs??=result.finishedMs;
    const answer=event.value.answer;
    const sections=readContextualWordLines(answer);
    result.answerChars=Array.from(sections.length?sections.map(row=>row.body).join(''):answer).length;
    result.sections=sections.length;
    result.senseOk=sample.sense.test(sections[0]?.body??answer.split(/\r?\n/,1)[0]);
    result.status='ok';
    break;
   }
  }
 }catch{
  result.status=perTrial.aborted?'timeout':retryLimited?'retry-limited':'failed';
 }finally{globalThis.fetch=send;}
 return result;
}

function median(values:number[]){
 if(!values.length)return null;
 const numbers=[...values].sort((a,b)=>a-b),middle=Math.floor(numbers.length/2);
 return numbers.length%2?numbers[middle]:(numbers[middle-1]+numbers[middle])/2;
}
function paired(results:Timing[]){
 const pairs=samples.map(sample=>{
  const before=results.find(x=>x.sample===sample.id&&x.version==='before');
  const after=results.find(x=>x.sample===sample.id&&x.version==='after');
  return {before,after};
 }).filter((p):p is {before:Timing;after:Timing}=>p.before?.status==='ok'&&p.after?.status==='ok');
 const metrics=(version:Version)=>({
  firstVisibleMs:median(pairs.map(p=>p[version].firstVisibleMs!)),
  finishedMs:median(pairs.map(p=>p[version].finishedMs!)),
  answerChars:median(pairs.map(p=>p[version].answerChars!)),
 });
 return {pairedCases:pairs.length,bothSensesCorrect:pairs.filter(p=>p.before.senseOk&&p.after.senseOk).length,
  afterTwoSections:pairs.filter(p=>p.after.sections===2).length,before:metrics('before'),after:metrics('after')};
}

async function main(){
 const flags=process.argv.slice(2);
 const live=process.env.DEEPREADER_LOOKUP_AB_LIVE==='1';
 if(live?flags.length!==2||flags[0]!=='--max-calls'||flags[1]!==String(maxCalls):flags.length!==0){
  throw Error('Provide the explicit live flag and the exact eight-call budget together');
 }
 process.env.LOG_LEVEL='silent';
 const before=loadBaseline();
 const [service,stream]=await Promise.all([import('../../src/server/reading-assistant/service'),import('../../src/server/reading-assistant/stream-service')]);
 const after={make:service.readingCompletionRequest,run:stream.streamReadingAnswer,parse:service.readingRequestSchema.parse};
 const results:Timing[]=[];
 async function collect(config:ResolvedAIConfig){
  for(const sample of samples)for(const version of sample.order){
   if(live&&totalRequests>=maxCalls)return;
   const pipeline=version==='before'?before:after;
   results.push(await run(sample,version,pipeline,config,live));
   if(live)await pause(175);
  }
 }
 if(!live){
  const config:ResolvedAIConfig={providerKey:'fixture',model:'local-stub',maxTokens:1000,promptVersion:'fixture',settingsHash:'fixture',
   saveRawPrompt:false,saveRawResponse:false,saveRequestInput:false,cacheEnabled:false,provider:{
    async complete(){throw new Error('Synthetic self-check requires streaming');},
    async *stream(request){
     assert.equal(request.responseFormat,'text');
     const target=/<<(.+?)>>/.exec(request.userPrompt)?.[1];
     const sample=samples.find(s=>s.input.targetWord===target);assert.ok(sample);
     const base='词义：'+sample.fixtureAnswer+'\n语境：这个含义由前后的搭配决定。';
     const text=base+(request.maxTokens===400?'\n点拨：读到多义词时，先看它紧邻的词。':'');
     const split=text.indexOf('\n');
     yield {content:text.slice(0,split)};await pause(5);yield {content:text.slice(split)};
    }}};
  await collect(config);
  for(const row of results){
   assert.equal(row.status,'ok');assert.equal(row.senseOk,true);assert.equal(row.tokenCap,row.version==='before'?400:140);assert.equal(row.providerCalls,0);
   assert.ok(row.firstVisibleMs!==null&&row.finishedMs!==null&&row.finishedMs>=row.firstVisibleMs);
   assert.equal(row.sections,row.version==='before'?3:2);
  }
  console.log(JSON.stringify({mode:'fixture-only',baseline:baseline.slice(0,7),providerCalls:0,completed:results.length,results}));
  return;
 }
 if(!process.env.DATABASE_URL)throw new Error('Production configuration is not loaded');
 // getConfig() can initialize a missing file. Abort instead, so this QA task
 // never provisions configuration. No documents, notes or session rows are read.
 await access(resolve('storage/system/app-config.json'));
 const [{prisma},{aiConfigResolver},{PRIMARY_ADMIN_EMAIL}]=await Promise.all([
   import('../../src/lib/prisma'),import('../../src/server/ai/config-resolver'),import('../../src/server/app-config/app-config.service'),
 ]);
 try{
  const email=process.env.ADMIN_EMAIL?.trim().toLowerCase()||PRIMARY_ADMIN_EMAIL;
  const selection=process.env.DEEPREADER_LOOKUP_AB_WORKSPACE_ID?.trim();
  const admin=await prisma.user.findUnique({where:{email},select:{role:true,workspaceMembers:{
   where:selection?{workspaceId:selection}:undefined,take:2,select:{workspaceId:true},
  }}});
  if(admin?.role!=='ADMIN'||admin.workspaceMembers.length!==1)throw new Error('Use the configured administrator with exactly one authorized workspace');
  const config=await aiConfigResolver.resolve(admin.workspaceMembers[0].workspaceId,email);
  for(const sample of samples){
   const old=before.make(before.parse(sample.input),config),updated=after.make(after.parse(sample.input),config);
   if(updated.userPrompt!==old.userPrompt||updated.systemPrompt.length>=old.systemPrompt.length||
     updated.maxTokens!==Math.min(140,config.maxTokens)||old.maxTokens!==Math.min(400,config.maxTokens))
    throw Error('Unexpected before/after lookup payloads');
  }
  await collect(config);
  console.log(JSON.stringify({mode:'live-synthetic',baseline:baseline.slice(0,7),provider:config.providerKey,model:config.model,providerCalls:totalRequests,summary:paired(results),results}));
  if(paired(results).pairedCases===0)process.exitCode=2;
 }finally{await prisma.$disconnect();}
}
main().catch(()=>{console.error('Lookup latency probe failed its preflight; no credentials or raw provider errors were logged.');process.exitCode=1;});
