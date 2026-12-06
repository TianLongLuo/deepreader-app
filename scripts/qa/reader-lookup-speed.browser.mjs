/** Compare identical local reader fixtures with BASELINE=1 for the old release.
 * This measures from a real click to visible dictionary text, not model throughput. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const base = new URL(process.env.READER_QA_BASE||'http://127.0.0.1:3182');
assert.equal(base.hostname,'127.0.0.1');assert.equal(base.protocol,'http:');
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
const baseline=process.env.BASELINE==='1';
try {
 const page=await browser.newPage({viewport:{width:1360,height:890},reducedMotion:'reduce'});
 const delays=[],errors=[],definitions=[],ai=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==base.origin)return route.abort();
  if(url.pathname==='/api/dictionary'){
   definitions.push(url.search);
   await new Promise(r=>setTimeout(r,180));
   return route.fulfill({json:{word:'station',phonetic:'/ˈsteɪʃən/',sourceLanguage:url.searchParams.get('language'),
    definitionLanguage:url.searchParams.get('definitionLanguage'),meanings:[{partOfSpeech:'noun',definitions:[{definition:'Station fixture definition.'}]}]}});
  }
  if(url.pathname==='/api/reading-assistant')ai.push(req.postDataJSON());
  return route.continue();
 });
 await page.goto(base.origin+'/?kind=pdf&lang=en&case=lookup-speed');
 await page.waitForSelector('[data-reading-phase="ready"]');
 const panel=page.locator('[data-study-panel]');
 for(let i=0;i<5;i++){
  const pt=await page.evaluate(()=>{
   for(const el of document.querySelectorAll('[data-pdf-selection-key]')){
    const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    for(let n;(n=w.nextNode());){const j=n.data.indexOf('station');if(j<0)continue;
     const r=document.createRange();r.setStart(n,j);r.setEnd(n,j+7);
     const b=r.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
     if(el.contains(document.elementFromPoint(x,y)))return {x,y};
    }
   }
  });assert.ok(pt);
  await page.evaluate(()=>{
   window.lookupDuration=null;
   document.addEventListener('click',()=>{
    const t=performance.now();const observer=new MutationObserver(()=>{
     const el=document.querySelector('[data-study-panel] section[aria-label="词典释义"]');
     if(el?.textContent.includes('Station fixture definition.')&&el.getBoundingClientRect().height>0){
      window.lookupDuration=performance.now()-t;observer.disconnect();
     }
    });observer.observe(document.body,{childList:true,subtree:true,characterData:true});
   },{once:true,capture:true});
  });await page.mouse.click(pt.x,pt.y);
  await panel.getByText('Station fixture definition.').waitFor();
  await page.waitForFunction(()=>typeof window.lookupDuration==='number');
  delays.push(Math.round(await page.evaluate(()=>window.lookupDuration)));
  await panel.getByRole('region',{name:'语境解析'}).getByText('Fixture contextual meaning.',{exact:true}).waitFor();
  if(i===4)break;
  await panel.getByRole('button',{name:'关闭学习面板'}).click();
  await panel.waitFor({state:'hidden'});
 }
 assert.equal(definitions.length,baseline?5:1);assert.equal(ai.length,5);
 assert.ok(ai.every(a=>a.text.includes('station')&&a.targetWord==='station'));
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({baseline,delayPerDictionaryRequestMs:180,coldMs:delays[0],reopenMs:delays.slice(1),dictionaryRequests:definitions.length,contextRequests:ai.length}));
}finally{await browser.close();}
