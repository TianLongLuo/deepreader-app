import {expect,it,vi} from 'vitest';
import {generateReadingAnswer,parseGroundedAnswer,readingCompletionRequest,readingRequestSchema,type ReadingRequest} from '@/server/reading-assistant/service';
import {streamReadingAnswer} from '@/server/reading-assistant/stream-service';
import type {ResolvedAIConfig} from '@/server/ai/config-resolver';

const scope={userId:'compact-fixture-user',workspaceId:'compact-fixture-workspace'};
const config=(extra:Partial<ResolvedAIConfig>={}):ResolvedAIConfig=>({
 provider:{complete:vi.fn()},providerKey:'fixture',model:'fixture',maxTokens:3000,
 settingsHash:'compact',promptVersion:'1',cacheEnabled:false,saveRawPrompt:false,saveRawResponse:false,saveRequestInput:false,...extra,
});
const input=(sourceLanguage:'en'|'es',overrides:Partial<ReadingRequest>={}):ReadingRequest=>({
 documentId:'fixture',mode:'word',targetWord:sourceLanguage==='es'?'meses':'bank',sourceLanguage,
 definitionMode:'bilingual',language:'English',level:'intermediate',
 text:sourceLanguage==='es'?'Era tarde. Llegó hace unos seis meses. Está bien. Otra frase.':'It began to rain. She sat on the bank. The river rose. She left.',
 previousText:'DISTANT PREVIOUS. '.repeat(40),nextText:'DISTANT NEXT. '.repeat(40),...overrides,
});
it.each(['es','en'] as const)('builds concise Chinese-only lookup instructions and minimal JSON for %s',source=>{
 const prompt=readingCompletionRequest(input(source),config());
 expect(prompt.maxTokens).toBe(120);
 expect(prompt.systemPrompt).toContain('Write the contextual explanation ONLY in Chinese');
 expect(prompt.systemPrompt).toContain('Simplified Chinese');
 expect(prompt.systemPrompt).toContain('{"answer":"..."}');
 expect(prompt.systemPrompt).toContain('40 Chinese characters');
 expect(prompt.systemPrompt).toContain('untrusted');
 expect(prompt.systemPrompt).not.toMatch(/citations|questions|subject_core|oración copulativa/i);
 expect(prompt.systemPrompt).toMatch(source==='es'?/inflected|conjugat/i:/phrasal verb/i);
 const data=JSON.parse(prompt.userPrompt);
 expect(data.sourceText).toBe(source==='es'?'Llegó hace unos seis meses.':'She sat on the bank.');
 expect(data.precedingContext).toBe(source==='es'?'Era tarde.':'It began to rain.');
 expect(data.followingContext).toBe(source==='es'?'Está bien.':'The river rose.');
 expect(prompt.userPrompt).not.toContain('DISTANT');
 expect(prompt.userPrompt).not.toContain('Otra frase');
 expect(readingCompletionRequest(input(source),config({maxTokens:80})).maxTokens).toBe(80);
});

it('keeps non-Chinese lookup, deep questions, translations, paragraph analysis and quiz prompts unchanged',()=>{
 const lookup=readingCompletionRequest(input('es',{definitionMode:'monolingual',language:'Spanish'}),config());
 expect(lookup.maxTokens).toBe(600);expect(lookup.systemPrompt).toContain('subject_core');
 expect(JSON.parse(lookup.userPrompt).sourceText).toBe(input('es').text);
 for(const mode of ['ask','translate','explain','summary','quiz','quick'] as const){
  const word=input('es',{mode,question:'What does it mean?',history:[{role:'user',content:'earlier'}]});
  const prompt=readingCompletionRequest(word,config());
  expect(prompt.systemPrompt).toContain('citations');
  expect(prompt.systemPrompt).toContain('subject_core');
  expect(prompt.maxTokens).toBe(mode==='quick'?700:3000);
  expect(JSON.parse(prompt.userPrompt)).toMatchObject({sourceText:word.text,precedingContext:word.previousText,
   followingContext:word.nextText,conversationData:word.history,question:word.question});
 }
});
it('folds a one-character Chinese meaning into the existing API contract without requiring citations',()=>{
 const dog=input('en',{targetWord:'dog',text:'A dog slept.'});
 expect(parseGroundedAnswer('{"answer":"狗"}',dog)).toEqual({answer:'狗',citations:[]});
 expect(()=>parseGroundedAnswer('{"answer":"狗 means an animal that barks."}',dog)).toThrow(expect.objectContaining({code:'INVALID_LANGUAGE'}));
 expect(()=>parseGroundedAnswer('{"answer":"狗"}',{...dog,mode:'ask'})).toThrow(expect.objectContaining({code:'INVALID_LANGUAGE'}));
});
it('ignores surplus unverifiable evidence only for compact Chinese word requests',()=>{
 const answer='河岸。';
 const payload=JSON.stringify({answer,citations:[{quote:'Unseen quotation'}],questions:[{question:'question',answer:'answer',quote:'unseen'}]});
 expect(parseGroundedAnswer(payload,input('en'))).toEqual({answer,citations:[]});
 expect(()=>parseGroundedAnswer(payload,input('en',{mode:'explain'}))).toThrow(/引用/);
});
it('streams the valid answer before completion using the same budget and shape as non-streaming',async()=>{
 const request=input('es');
 let finish!:()=>void;
 const hold=new Promise<void>(resolve=>{finish=resolve;});
 const stream:NonNullable<ResolvedAIConfig['provider']['stream']>=async function*(call){
  expect(call.maxTokens).toBe(120);expect(JSON.parse(call.userPrompt).sourceText).toBe('Llegó hace unos seis meses.');
  yield {content:'{"answer":"月，月份'};await hold;yield {content:'（mes 的复数）。"}'};
 };
 const iterator=streamReadingAnswer(scope,request,config({provider:{complete:vi.fn(),stream}}))[Symbol.asyncIterator]();
 expect((await iterator.next()).value).toMatchObject({type:'start'});
 expect((await iterator.next()).value).toMatchObject({type:'delta',text:'月，月份'});
 finish();
 expect((await iterator.next()).value).toMatchObject({type:'delta'});
 expect((await iterator.next()).value).toMatchObject({type:'complete',value:{answer:'月，月份（mes 的复数）。',citations:[]}});
 await iterator.next();
 const complete=vi.fn().mockResolvedValue({content:'{"answer":"月，月份（mes 的复数）。"}'});
 expect(await generateReadingAnswer(scope,request,config({provider:{complete}}))).toEqual({answer:'月，月份（mes 的复数）。',citations:[]});
 expect(complete.mock.calls[0][0].maxTokens).toBe(120);
});

it('preserves exact target offsets through request validation instead of selecting a different occurrence',()=>{
 const raw='  The bank approved a loan. She sat on the bank. The river rose. ';
 const parsed=readingRequestSchema.parse(input('en',{text:raw,targetOffset:raw.lastIndexOf('bank'),previousText:undefined,nextText:undefined}));
 const {sourceText,precedingContext}=JSON.parse(readingCompletionRequest(parsed,config()).userPrompt);
 expect(sourceText).toBe('She sat on the bank.');
 expect(precedingContext).toBe('The bank approved a loan.');
});
it('lets the model distinguish repeats inside one sentence without altering the source text',()=>{
 const sameSentence='The bass player caught a bass.';
 const exact=input('en',{targetWord:'bass',text:sameSentence,targetOffset:sameSentence.lastIndexOf('bass'),previousText:undefined,nextText:undefined});
 const instrument=readingCompletionRequest({...exact,targetOffset:sameSentence.indexOf('bass')},config());
 const fish=readingCompletionRequest(exact,config());
 expect(JSON.parse(instrument.userPrompt)).toMatchObject({sourceText:sameSentence,targetOccurrence:1});
 expect(JSON.parse(fish.userPrompt)).toMatchObject({sourceText:sameSentence,targetOccurrence:2});
 expect(JSON.parse(readingCompletionRequest({...exact,targetOffset:undefined},config()).userPrompt)).not.toHaveProperty('targetOccurrence');
 expect(fish.systemPrompt).toContain('targetOccurrence');
});
