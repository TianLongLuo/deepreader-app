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
  source:'Llegó hace unos seis meses.',previous:'Era tarde.',following:'Ahora vive aquí.',answer:'月，月份（mes 的复数）',marked:'Llegó hace unos seis <<meses>>.'},
 en:{term:'bass',passage:'It was windy. We took a boat. The bass player caught a bass. We cheered. It swam away.',
  source:'The bass player caught a bass.',previous:'We took a boat.',following:'We cheered.',answer:'鲈鱼',marked:'The bass player caught a <<bass>>.'},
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
     return route.continue();
    }
    return route.continue();
   });
   await p.goto(base.origin+'/?kind=pdf&lang='+lang+'&case=compact-lookup&theme='+(touch?'dark':'light'));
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
   const context=panel.getByRole('region',{name:'语境解析'});
   try{await context.getByText(bilingual?sample.answer:'A fish.',{exact:true}).waitFor();}
   catch(error){console.error('Synthetic popup state',JSON.stringify({inputs,content:await panel.allTextContents(),errors}));throw error;}
   if(bilingual){
    const follow=context.getByText(lang==='es'?/hace 加时间/:/caught a bass 指/);
    assert.equal(await follow.count(),0,'Gloss should render before the follow-up');
    await follow.waitFor();
    assert.ok(!(await context.textContent()).match(/词义：|语境：|点拨：/));
    const typography=await follow.evaluate(el=>{
     const {fontSize,lineHeight,fontWeight,backgroundColor}=getComputedStyle(el);
     return {fontSize,lineHeight:parseFloat(lineHeight),fontWeight,backgroundColor};
    });
    assert.equal(typography.fontSize,'13px');
    assert.ok(Math.abs(typography.lineHeight-20.8)<0.1);
    assert.equal(typography.fontWeight,'400');
    assert.equal(typography.backgroundColor,'rgba(0, 0, 0, 0)');
    assert.equal(await context.getByText(sample.answer,{exact:true}).evaluate(el=>getComputedStyle(el).fontSize),'13px');
    const body=context.locator('[lang="zh-Hans"]');
    const visualLines=await body.evaluate(el=>Math.round(el.getBoundingClientRect().height/parseFloat(getComputedStyle(el).lineHeight)));
    assert.ok(visualLines>=2&&visualLines<=3,'Normal desktop and mobile samples fit in two or three visual lines');
    assert.ok(await context.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'No horizontal overflow');
   }
   assert.equal(inputs.length,1);
   const input=readingRequestSchema.parse(inputs[0]),prompt=readingCompletionRequest(input,{maxTokens:1000});
   assert.equal(input.targetWord,sample.term);
   assert.equal(input.text,bilingual?sample.source:sample.passage);
   assert.equal(prompt.maxTokens,bilingual?140:600);
   if(bilingual){
    assert.equal(input.previousText,sample.previous);
    assert.equal(input.nextText,sample.following);
    assert.ok(prompt.userPrompt.startsWith('Sentence: '+sample.marked),'Forward the clicked occurrence');
    assert.ok(!prompt.systemPrompt.includes('citations'));
   }else assert.ok(prompt.systemPrompt.includes('citations'));
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({lang,width,bilingual,maxTokens:prompt.maxTokens,source:input.text,marked:bilingual?sample.marked:undefined}));
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
