/** Local synthetic browser acceptance. Run reader-streaming.mjs --port 3018 first.
 * PLAYWRIGHT_PATH may name a platform-installed Playwright package. No model calls or real account needed. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const base=process.env.READER_QA_BASE||'http://127.0.0.1:3018';
assert.equal(new URL(base).hostname,'127.0.0.1');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label){let last;for(let i=0;i<125;i++){last=await fn();if(last)return last;await sleep(100);}throw Error(label);}
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 for(const [mode,kind,width,height,language] of [['paged','epub',1380,900,'es'],['scroll','epub',390,844,'en'],['text','pdf',780,840,'en']]){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<500,isMobile:width<500});
  const page=await ctx.newPage(),calls=[],bookmarks=[],lookups=[],pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));let fail=false;
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.pathname.endsWith('/reading')&&route.request().method()==='POST'){
    const input=route.request().postDataJSON();if(input?.kind==='bookmark')bookmarks.push(input);
   }
   if(u.pathname==='/api/dictionary')lookups.push(u.searchParams.get('word'));
   if(u.href.startsWith(base+'/api/bilingual')){
    const payload=route.request().postDataJSON();calls.push(payload);assert.equal(payload.sourceLanguage,language);
    assert.ok(payload.items.length<=8&&payload.items.reduce((n,i)=>n+i.text.length,0)<=8000);
    return route.fulfill({json:fail?{error:'合成错误'}:{items:payload.items.map(({id,text})=>({id,translation:'测试译文：'+(text.match(/\d+[.]\d+|\d+/)?.[0]||'第一行')+'。'}))},status:fail?503:200});
   }
   return u.hostname==='127.0.0.1'||u.protocol==='blob:'?route.continue():route.abort();
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const show=async()=>{if(await page.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await button('展开阅读工具栏').click();};
  const displayed=()=>page.evaluate(()=>{
   const docs=[document,...[...document.querySelectorAll('iframe')].map(f=>f.contentDocument).filter(Boolean)];
   return docs.flatMap(d=>[...d.querySelectorAll('[data-bilingual-translation]')].map(el=>{
    const after=d.defaultView.getComputedStyle(el,'::after');return {val:el.getAttribute('data-bilingual-translation'),source:el.textContent,
      block:after.display==='block',visible:after.content.includes('测试译文')};}));
  });
  try{
   await page.goto(base+'/?kind='+kind+'&lang='+language+'&case=bi-'+mode);
   await page.waitForSelector('[data-reading-phase="ready"]');await show();
   if(mode==='scroll'){await button('垂直阅读').click();await page.waitForSelector('[data-reading-phase="ready"]');}
   if(mode==='text'&&!(await button('双语对照').count())){await button('字体与版式').click();await page.getByLabel('阅读排版').selectOption('text');await button('关闭字体与版式').click();}
   assert.equal(calls.length,0);await button('双语对照').click();assert.equal(calls.length,0);
   fail=mode==='paged'; await button('开启本书对照').click();
   if(fail){await button('重试翻译').waitFor();fail=false;await button('重试翻译').click();}
   const marked=await until(async()=>{const a=await displayed();return a.length?a:null;},mode+': no Chinese under original');
   assert.ok(marked.every(x=>x.block&&x.visible&&!x.source.includes('测试译文')));
   const initial=new Set(calls.flatMap(p=>p.items.map(i=>i.text)));
   assert.ok(initial.size<45,'unopened chapter was requested');
   const next=button(mode==='paged'?'下一页':'下一屏');
   for(let i=0;i<5&&!calls.some(p=>p.items.some(i=>!initial.has(i.text)));i++){
    await show();
    if(mode==='text')await page.locator('[data-pdf-text-scroll]').evaluate(el=>el.scrollBy(0,el.clientHeight*.96));
    else await next.click();
    await sleep(370);
   }
   await until(()=>calls.some(p=>p.items.some(i=>!initial.has(i.text))),mode+': next screen did not translate');
   await until(async()=>!(await page.getByText('正在翻译当前页…',{exact:true}).count()),'current page stayed busy');
   if(mode==='paged'){
    // Exercise an actual word click while the paired translation is underneath.
    const pos=await page.evaluate(()=>{
     for(const f of document.querySelectorAll('iframe')){
      const b=f.getBoundingClientRect(),d=f.contentDocument;
      for(const el of d.querySelectorAll('p[data-bilingual-translation]')){
       const walker=d.createTreeWalker(el,4);for(let n=walker.nextNode();n;n=walker.nextNode()){
        const match=/[a-zA-Z]{4,}/.exec(n.data);if(!match)continue;
        const r=d.createRange();r.setStart(n,match.index);r.setEnd(n,match.index+match[0].length);
        const box=r.getBoundingClientRect(),x=b.x+box.x+box.width/2,y=b.y+box.y+box.height/2;
        if(x>40&&x<innerWidth-40&&y>135&&y<innerHeight-85&&document.elementFromPoint(x,y)===f)return {x,y,word:match[0]};
       }
      }
     }
    });assert.ok(pos,'no visible original token to click');
    await page.mouse.click(pos.x,pos.y);await until(()=>lookups.some(word=>word?.toLowerCase()===pos.word.toLowerCase()),'original word lookup no longer matched the source');
    await page.keyboard.press('Escape');await show();await button('打开目录与书签').click();
    const drawer=page.getByRole('region',{name:'目录与书签'});await drawer.getByRole('button',{name:'添加书签'}).click();
    await until(()=>bookmarks.length>0,'bilingual bookmark not saved');assert.match(bookmarks.at(-1).location,/^epubcfi\(/);
    await button('关闭目录与书签').click();await show();
   }
   if(process.env.READER_QA_OUTPUT)await page.screenshot({path:process.env.READER_QA_OUTPUT+'/'+mode+'.png'});
   await show();await button('双语对照').click(); await until(async()=>(await displayed()).length===0,'translations not cleared');
   assert.equal(await button('双语对照').getAttribute('aria-pressed'),'false');
   if(mode==='paged'){
    await page.waitForSelector('[data-reading-phase="ready"]');await show();await button('打开目录与书签').click();
    await page.getByRole('button',{name:/跳转到书签/}).first().click();await page.waitForSelector('[data-reading-phase="ready"]');
    assert.ok((await page.evaluate(()=>window.qa.savedProgress()?.location))?.startsWith('epubcfi('));
   }
   assert.deepEqual(pageErrors,[]);console.log(mode+': PASS; batches='+calls.length);
  } finally{await ctx.close();}
 }
}finally{await browser.close();}
