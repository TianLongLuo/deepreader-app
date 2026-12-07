/**
 * Run against scripts/qa/reader-streaming.mjs. Only synthetic text and a local
 * model stub are used; dictionary payloads come from the real offline service.
 * Set READER_QA_BASE; optionally set PLAYWRIGHT_PATH and QA_SCREENSHOTS.
 */
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
const require=createRequire(import.meta.url);
require('tsx/cjs');
const {lookupReaderDictionary}=require('../../src/server/reading-assistant/dictionary.ts');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const base=new URL(process.env.READER_QA_BASE||'http://127.0.0.1:3184');
assert.equal(base.hostname,'127.0.0.1');assert.equal(base.protocol,'http:');
const shots=process.env.QA_SCREENSHOTS;
if(shots)await mkdir(shots,{recursive:true});
const enSample='The storm left devastation in its wake. Our plans changed with the unpredictable weather.';
const esSample='Hoy tenemos tiempo. Parece imposible volver sin ayuda. Ana desconectó el cable.';
const ambiguousSample='Llegó hace unos seis meses. Hoy trabaja aquí.';
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
try{
 for(const [width,word] of [[1360,'devastation'],[390,'devastation'],[320,'devastation'],[320,'unpredictable'],[1360,'imposible'],[390,'imposible'],[1360,'tenemos'],[320,'tenemos'],[390,'desconectó'],[1360,'meses'],[320,'meses']]){
  const englishGloss=word==='desconectó', spanish=['imposible','tenemos','desconectó','meses'].includes(word), lang=spanish?'es':'en',sample=word==='meses'?ambiguousSample:spanish?esSample:enSample;
  const mobile=width<600,viewport={width,height:mobile?760:890};
  const ctx=await browser.newContext({viewport,hasTouch:mobile,isMobile:mobile,reducedMotion:'reduce',deviceScaleFactor:2});
  try{
   const p=await ctx.newPage();p.setDefaultTimeout(6000);
   const requests=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
   const answer=englishGloss?'Here the verb means that Ana disconnected the cable.':word==='tenemos'?'这里指我们有时间。':word==='imposible'?'这里指没有帮助就不可能回去。':word==='devastation'?'这里指风暴留下的大范围破坏。':'这里指天气难以预料，打乱了原先的计划。';
   await p.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==base.origin)return route.abort();
    if(url.pathname.endsWith('/text'))return route.fulfill({json:{pageCount:1,paragraphs:[{id:'morph-note',orderIndex:0,pageNumber:1,text:sample}]}});
    if(url.pathname==='/api/dictionary'){
     requests.push('dictionary');assert.equal(url.searchParams.get('language'),lang,'Popup must request the book language');
     assert.equal(url.searchParams.get('definitionLanguage'),englishGloss?'en':'zh','Must request the selected definition language');
     const d=await lookupReaderDictionary(url.searchParams.get('word'),undefined,lang,englishGloss?'en':'zh');
     return route.fulfill({json:d});
    }
    if(url.pathname==='/api/reading-assistant'){
     requests.push('context');
     if(word==='meses')return route.fulfill({status:503,json:{error:'Synthetic AI unavailable'}});
     const events=[{type:'start',cached:false},{type:'delta',text:answer},{type:'complete',value:{answer,citations:[],provider:'fixture',model:'fixture'}}];
     return route.fulfill({contentType:'application/x-ndjson',body:events.map(e=>JSON.stringify({requestId:'synthetic-lookup',...e})).join('\n')+'\n'});
    }
    return route.continue();
   });
   await p.goto(base.origin+'/?kind=pdf&lang='+lang+'&case=word-parts-ui');
   await p.locator('[data-reading-phase="ready"]').waitFor();
   await p.evaluate(en=>window.qa.store.getState().setStudyLanguage(en?'en':'bilingual'),englishGloss);
   await p.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));});
   const selecting=p.locator('[data-pdf-selection-key]').filter({hasText:sample}).first();await selecting.scrollIntoViewIfNeeded();
   const pt=await p.evaluate(term=>{
    for(const el of document.querySelectorAll('[data-pdf-selection-key]')){
     const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
     for(let n;(n=w.nextNode());){const j=n.data.indexOf(term);if(j<0)continue;
      const r=document.createRange();r.setStart(n,j);r.setEnd(n,j+term.length);
      const b=r.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
      if(el.contains(document.elementFromPoint(x,y)))return {x,y};
     }
    }
   },word);assert.ok(pt,'Selected synthetic word must be visible');
   await p.mouse.click(pt.x,pt.y); // Word selection is independent of the tap/keyboard disclosure under test.
   const panel=p.locator('[data-study-panel]'),group=panel.getByRole('group',{name:englishGloss?'Word parts':'构词'}),toggle=group.getByRole('button',{expanded:false});
   if(word==='meses'){
    const definition=panel.getByRole('region',{name:'词典释义'});
    await definition.getByText(/月，月份/).waitFor();
    await panel.getByRole('alert').waitFor();
    const other=definition.locator('summary').filter({hasText:'其他可能原形（1）'});
    assert.ok(await definition.getByText('mes',{exact:true}).isVisible());
    assert.ok(await definition.getByText('复数',{exact:true}).isVisible());
    assert.equal(await definition.getByText('mesar',{exact:true}).isVisible(),false);
    if(mobile)await other.tap();else await other.press('Enter');
    await definition.getByText(/拔，揪/).waitFor();
    assert.ok(await definition.getByText('mesar',{exact:true}).isVisible());
    assert.deepEqual([...requests].sort(),['context','dictionary']);assert.deepEqual(errors,[]);
    console.log(JSON.stringify({viewport:width,word,primary:'mes',secondary:'mesar',worksWithoutAI:true}));continue;
   }
   await panel.getByText(answer,{exact:true}).waitFor();
   // A pure inflection must not masquerade as derivation or duplicate the
   // dictionary's existing lemma. Check the visible UI, not just the payload.
   if(word==='tenemos'){
    const definition=panel.getByRole('region',{name:'词典释义'});await definition.getByText('tener',{exact:true}).waitFor();
    const text=await definition.innerText();assert.match(text,/拥有|具有/);assert.match(text,/原形|词形/);
    assert.equal((await panel.innerText()).match(/\btener\b/g)?.length,1,'Show the base just once');
    assert.equal(await group.count(),0,'Do not show a root card for regular grammatical information');
    assert.deepEqual([...requests].sort(),['context','dictionary']);assert.deepEqual(errors,[]);
    if(shots)await panel.screenshot({path:join(shots,`word-parts-es-form-${width}.png`)});
    console.log(JSON.stringify({viewport:width,word,semanticCard:false,lemma:'tener',requests}));continue;
   }
   await toggle.waitFor();
   if(englishGloss){
    assert.match(await toggle.getAttribute('aria-label'),/des-.*conectar.*disconnect/i,'An attested inflection must inherit the meaningful base in the selected language');
    assert.equal(await toggle.locator('.wp-primary-part strong').getAttribute('lang'),'es');
   }
   if(word==='imposible'){
    assert.match(await toggle.getAttribute('aria-label'),/im-.*posible.*不可能的/);
    const key=await toggle.locator('.wp-primary-part strong').getAttribute('lang');
    assert.equal(key,'es','Spanish pronunciation/assistive labels must be Spanish');
   }
   await panel.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
   const bounds=await toggle.boundingBox(),groupBox=await group.boundingBox();
   assert.ok(bounds.height<=44.5&&bounds.height>=24,'Expected a single compact row: '+JSON.stringify(bounds));
   assert.ok(bounds.width >= groupBox.width-4,'The entire row should open details');
   await group.evaluate(el=>{
    if(el.scrollWidth>el.clientWidth+1)throw Error('Collapsed row overflows horizontally');
    const b=el.getBoundingClientRect();if(b.x<0||b.right>innerWidth+1)throw Error('Collapsed row outside viewport');
   });
   const visibleLine=await toggle.evaluate(el=>Array.from(el.querySelectorAll('.wp-chain,.wp-meaning'),part=>({text:part.innerText,width:part.clientWidth,content:part.scrollWidth})));
   assert.ok(visibleLine.length>0,'Expected a visible memory cue');
   for(const part of visibleLine)if(part.width>0)assert.ok(part.content<=part.width+1,'Memory cue is clipped at '+width+'px: '+JSON.stringify(part));
   const expected=[...requests].sort();assert.deepEqual(expected,['context','dictionary']);
   if(shots&&word!=='unpredictable')await panel.screenshot({path:join(shots,`word-parts-${word}-${width}-collapsed.png`)});
   if(mobile)await toggle.tap();else await toggle.press('Enter');
   const expanded=group.getByRole('button',{expanded:true});await expanded.waitFor();
   const detail=await expanded.evaluate(el=>document.getElementById(el.getAttribute('aria-controls'))?.innerText||'');
   assert.match(detail,word==='devastation'?/devastat/i:word==='imposible'?/posibilidad/:englishGloss?/conectar/:/predict|dict/i);
   await group.evaluate(el=>{if(el.scrollWidth>el.clientWidth+1)throw Error('Expanded details overflow horizontally');});
   if(shots&&word!=='unpredictable')await panel.screenshot({path:join(shots,`word-parts-${word}-${width}-expanded.png`)});
   if(mobile)await expanded.tap();else await expanded.press('Space');
   await group.getByRole('button',{expanded:false}).waitFor();
   const footer=panel.locator('.word-lookup-scroll > footer:last-child');
   const source=footer.locator('summary').filter({hasText:/^来源与模型$/});
   const story=footer.locator('summary').filter({hasText:/^词源趣闻$/});
   await source.waitFor();
   if(word==='devastation'){
    assert.ok(await story.evaluate(el=>el.closest('details')===el.closest('footer').lastElementChild&&!el.closest('details').open),'Word story must be last and initially closed');
    await story.scrollIntoViewIfNeeded();
    const sb=await source.boundingBox(),tb=await story.boundingBox();
    assert.ok(Math.abs(sb.y-tb.y)<2&&tb.x>=sb.x+sb.width-1,'The collapsed footer links must share a line');
    if(mobile)await story.tap();else await story.press('Enter');
    await footer.getByText('拉丁语 vastus',{exact:false}).waitFor();
    if(shots&&width===390){
     const entry=footer.locator('details[open] p');
     await entry.scrollIntoViewIfNeeded();await panel.screenshot({path:join(shots,'word-parts-story.png')});
    }
    if(mobile)await story.tap();else await story.press('Space');
    assert.equal(await story.evaluate(el=>el.closest('details').open),false);
   }else{
    assert.equal(await story.count(),0);
    assert.equal(await footer.locator(':scope > *').count(),1,'Absent word stories must leave no placeholder');
   }
   assert.deepEqual([...requests].sort(),expected,'Disclosure and word story must never restart lookup');
   assert.deepEqual(errors,[]);console.log(JSON.stringify({viewport:width,word,summaryHeight:bounds.height,summaryWidth:bounds.width,input:mobile?'touch':'keyboard',disclosure:'open/close',visibleLine,requests:expected}));
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
