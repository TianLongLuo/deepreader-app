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
it.each(['es','en'] as const)('preserves the older compact request for non-bilingual Chinese preferences (%s)',source=>{
 const request=input(source,{definitionMode:'monolingual',language:'Chinese'});
 const prompt=readingCompletionRequest(request,config());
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
 expect(readingCompletionRequest(request,config({maxTokens:80})).maxTokens).toBe(80);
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
  expect(call.maxTokens).toBe(140);expect(call.userPrompt).toContain('Sentence: Llegó hace unos seis <<meses>>.');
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
 expect(complete.mock.calls[0][0].maxTokens).toBe(140);
});

it('preserves exact target offsets through request validation instead of selecting a different occurrence',()=>{
 const raw='  The bank approved a loan. She sat on the bank. The river rose. ';
 const parsed=readingRequestSchema.parse(input('en',{text:raw,targetOffset:raw.lastIndexOf('bank'),previousText:undefined,nextText:undefined}));
 expect(readingCompletionRequest(parsed,config()).userPrompt).toBe('Sentence: She sat on the <<bank>>.\nPrevious: The bank approved a loan.');
});
it('lets the model distinguish repeats inside one sentence without altering the source text',()=>{
 const sameSentence='The bass player caught a bass.';
 const exact=input('en',{targetWord:'bass',text:sameSentence,targetOffset:sameSentence.lastIndexOf('bass'),previousText:undefined,nextText:undefined});
 const instrument=readingCompletionRequest({...exact,targetOffset:sameSentence.indexOf('bass')},config());
 const fish=readingCompletionRequest(exact,config());
 expect(instrument.userPrompt).toBe('Sentence: The <<bass>> player caught a bass.');
 expect(fish.userPrompt).toBe('Sentence: The bass player caught a <<bass>>.');
 expect(readingCompletionRequest({...exact,targetOffset:undefined},config()).userPrompt)
  .toBe('Sentence: The bass player caught a bass.\nTarget: bass');
});

it('uses one marked sentence and plain-text sampling for Chinese word lookups',()=>{
 const text='Someone waited nearby. The bass player later caught a bass while fishing. Unsent following sentence.';
 const prompt=readingCompletionRequest(input('en',{targetWord:'bass',text,targetOffset:text.lastIndexOf('bass')}),config());
 expect(prompt).toMatchObject({maxTokens:140,temperature:0.3,responseFormat:'text'});
 expect(readingCompletionRequest(input('es'),config({maxTokens:90})).maxTokens).toBe(90);
 expect(prompt.userPrompt).toBe('Sentence: The bass player later caught a <<bass>> while fishing.');
 expect(prompt.systemPrompt).toMatch(/词义：[\s\S]+语境：/);
 expect(prompt.systemPrompt).toContain('50–70 Chinese characters');
 expect(prompt.systemPrompt).not.toContain('点拨：');
 expect(readingCompletionRequest(input('en',{definitionMode:'monolingual',language:'Chinese'}),config()).maxTokens).toBe(120);
});
it('sends one preceding sentence when needed and preserves Spanish accents',()=>{
 const text='Se había mudado. Llegó hace unos seis meses. Yo no lo sabía.';
 const prompt=readingCompletionRequest(input('es',{text}),config());
 expect(prompt.userPrompt).toBe('Sentence: Llegó hace unos seis <<meses>>.\nPrevious: Se había mudado.');
});
it('streams the first gloss immediately and omits an unexpected third line',async()=>{
 let finish!:()=>void;
 const hold=new Promise<void>(resolve=>{finish=resolve;});
 const output='词义：河岸\n语境：与水位上涨有关。';
 const stream:NonNullable<ResolvedAIConfig['provider']['stream']>=async function*(){
  yield {content:'词'};yield {content:'义：'};yield {content:'河岸'};
  await hold;yield {content:output.slice('词义：河岸'.length)+'\n'};
  yield {content:'点拨：这里的 bank 不是银行。'};
 };
 const task=streamReadingAnswer(scope,input('en'),config({provider:{complete:vi.fn(),stream}}))[Symbol.asyncIterator]();
 try{
  expect((await task.next()).value).toMatchObject({type:'start'});
  expect((await task.next()).value).toMatchObject({type:'delta',text:'词义：河岸'});
  finish();
  expect((await task.next()).value).toMatchObject({type:'delta',text:'\n语境：与水位上涨有关。'});
  expect((await task.next()).value).toMatchObject({type:'complete',value:{answer:output,citations:[]}});
 }finally{finish();await task.return?.();}
},2000);
it('for plain-text results keeps a valid gloss when a supplemental line is malformed or absent',()=>{
 const request=input('es');
 expect(parseGroundedAnswer('词义：月，月份（mes 的复数）\n语境：',request)).toEqual({answer:'词义：月，月份（mes 的复数）',citations:[]});
 expect(parseGroundedAnswer('词义：月，月份\n语境：This is a foreign definition.',request).answer).toBe('词义：月，月份');
 expect(()=>parseGroundedAnswer('词义：month\n语境：作为时间单位。',request)).toThrow(expect.objectContaining({code:'INVALID_LANGUAGE'}));
 expect(parseGroundedAnswer('词义：狗',input('en',{targetWord:'dog',text:'A dog slept.'})).answer).toBe('词义：狗');
 expect(parseGroundedAnswer('词义：有（tener）',input('es',{targetWord:'tienes',text:'Ahora tienes tiempo.'})).answer).toBe('词义：有（tener）');
});

it('keeps a short cited collocation when its Chinese meaning immediately follows',()=>{
 const answer='词义：隐含的条件\n语境：口语会问“What\'s the catch?”（有什么附加条件？），表示担心另有门槛。';
 expect(parseGroundedAnswer(answer,input('en',{targetWord:'catch',text:'The catch is that you pay first.'})).answer).toBe(answer);
});

it('does not show a supplemental draft that later fails its language check',async()=>{
 const stream:NonNullable<ResolvedAIConfig['provider']['stream']>=async function*(){
  yield {content:'  词义：河岸\n语境：靠近河边'};
  yield {content:'。 This is a separate foreign explanation.'};
 };
 const events=[];
 for await(const event of streamReadingAnswer(scope,input('en'),config({provider:{complete:vi.fn(),stream}})))events.push(event);
 expect(events.filter(e=>e.type==='delta').map(e=>e.text).join('')).toBe('词义：河岸');
 expect(events.at(-1)).toMatchObject({type:'complete',value:{answer:'词义：河岸'}});
});

it('caps a legacy JSON answer at the same two labeled rows in both response paths',async()=>{
 const expected='词义：河岸\n语境：说的是船只停靠的岸边。';
 const answer=JSON.stringify({answer:expected+'\n点拨：额外第三段。'});
 expect(parseGroundedAnswer(answer,input('en')).answer).toBe(expected);
 const stream:NonNullable<ResolvedAIConfig['provider']['stream']>=async function*(){yield {content:answer};};
 const events=[];
 for await(const event of streamReadingAnswer(scope,input('en'),config({provider:{complete:vi.fn(),stream}})))events.push(event);
 expect(events.filter(e=>e.type==='delta').map(e=>e.text).join('')).toBe(expected);
 expect(events.at(-1)).toMatchObject({type:'complete',value:{answer:expected}});
});
