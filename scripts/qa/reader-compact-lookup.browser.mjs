/** Real reader clicks, a local model stub, and the real provider request builder. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
require('tsx/cjs');
const {readingCompletionRequest,readingRequestSchema}=require('../../src/server/reading-assistant/service.ts');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const base=new URL(process.env.READER_QA_BASE||'http://127.0.0.1:3184');
assert.equal(base.protocol,'http:');assert.equal(base.hostname,'127.0.0.1');
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
const samples={
 es:{term:'meses',passage:'Había viento. Era tarde. Llegó hace unos seis meses. Ahora vive aquí. Volverá pronto.',
  source:'Llegó hace unos seis meses.',previous:'Era tarde.',following:'Ahora vive aquí.',answer:'月，月份（mes 的复数）。'},
 en:{term:'bass',passage:'It was windy. We took a boat. The bass player caught a bass. We cheered. It swam away.',
  source:'The bass player caught a bass.',previous:'We took a boat.',following:'We cheered.',answer:'鲈鱼。'},
};
try{
 for(const [lang,width,bilingual] of [['es',1360,true],['es',390,true],['en',1360,true],['en',390,true],['en',1360,false]]){
  const touch=width<500;
  const ctx=await browser.newContext({viewport:{width,height:touch?770:860},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'});
  try{
   const p=await ctx.newPage(),sample=samples[lang],inputs=[],errors=[];
   p.on('pageerror',error=>errors.push(error.message));
   p.setDefaultTimeout(6500);
   await p.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==base.origin)return route.abort();
    if(url.pathname.endsWith('/text'))return route.fulfill({json:{pageCount:1,paragraphs:[{id:'compact',orderIndex:0,pageNumber:1,text:sample.passage}]}});
    if(url.pathname==='/api/dictionary')return route.fulfill({json:{word:sample.term,sourceLanguage:lang,definitionLanguage:bilingual?'zh':'en',meanings:[]}});
    if(url.pathname==='/api/reading-assistant'){
     inputs.push(req.postDataJSON());
     const answer=bilingual?sample.answer:'A fish.';
     const wire=[{type:'start',cached:false},{type:'delta',text:answer},{type:'complete',value:{answer,citations:[]}}];
     return route.fulfill({contentType:'application/x-ndjson',body:wire.map(x=>JSON.stringify({...x,requestId:'local-lookup'})).join('\n')+'\n'});
    }
    return route.continue();
   });
   await p.goto(base.origin+'/?kind=pdf&lang='+lang+'&case=compact-lookup');
   await p.locator('[data-reading-phase="ready"]').waitFor();
   await p.evaluate(({mode})=>window.qa.store.getState().setStudyLanguage(mode),{mode:bilingual?'bilingual':'en'});
   const block=p.locator('[data-pdf-selection-key]').filter({hasText:sample.passage}).first();
   await block.scrollIntoViewIfNeeded();
   await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));});
   const coords=await block.evaluate((el,word)=>{
    const positions=[],walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    for(let n=walker.nextNode();n;n=walker.nextNode()){
     for(const match of n.textContent.matchAll(new RegExp(word,'g'))){
      const range=document.createRange();range.setStart(n,match.index);range.setEnd(n,match.index+word.length);
      const b=range.getBoundingClientRect();
      const x=b.x+b.width/2,y=b.y+b.height/2;
      if(el.contains(document.elementFromPoint(x,y)))positions.push({x,y});
     }
    }
    return positions.at(-1);
   },sample.term);
   assert.ok(coords,'The chosen exact occurrence must be visible');
   if(touch)await p.touchscreen.tap(coords.x,coords.y);else await p.mouse.click(coords.x,coords.y);
   const panel=p.locator('[data-study-panel]');
   await panel.getByRole('region',{name:'语境解析'}).getByText(bilingual?sample.answer:'A fish.',{exact:true}).waitFor();
   assert.equal(inputs.length,1);
   const input=readingRequestSchema.parse(inputs[0]),prompt=readingCompletionRequest(input,{maxTokens:1000}),wire=JSON.parse(prompt.userPrompt);
   assert.equal(input.targetWord,sample.term);
   assert.equal(input.text,bilingual?sample.source:sample.passage);
   assert.equal(prompt.maxTokens,bilingual?120:600);
   if(bilingual){
    assert.equal(input.previousText,sample.previous);
    assert.equal(input.nextText,sample.following);
    if(lang==='en')assert.equal(wire.targetOccurrence,2,'Forward the clicked homograph, not the first');
    assert.ok(!prompt.systemPrompt.includes('citations'));
   }else assert.ok(prompt.systemPrompt.includes('citations'));
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({lang,width,bilingual,maxTokens:prompt.maxTokens,source:wire.sourceText,targetOccurrence:wire.targetOccurrence}));
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
