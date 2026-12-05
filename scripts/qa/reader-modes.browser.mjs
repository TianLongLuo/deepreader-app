/** Executed in Playwright CLI's isolated page, using only synthetic loopback documents. */
// Exercise the same disclosures as a reader; hidden menus never count as missing features.
async function prepareReaderChrome(page, section = 'bar') {
 const restore = page.getByRole('button', {name:'展开阅读工具栏',exact:true});
 const bar = page.locator('[data-reader-toolbar]');
 await bar.waitFor({state:'attached'});
 if (await bar.getAttribute('data-reader-toolbar') !== 'visible') {
   if (section === 'closed') return;
   await restore.press('Enter');
 }
 const aa=page.getByRole('button',{name:'字体与版式',exact:true});
 const more=page.getByRole('button',{name:'更多阅读操作',exact:true});
 const trigger=section==='appearance'?aa:section==='actions'?more:null;
 if (trigger) {
   if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
 } else {
   if (await aa.getAttribute('aria-expanded') === 'true') await aa.click();
   if (await more.getAttribute('aria-expanded') === 'true') await more.click();
   if(section==='closed') {await aa.press('Escape'); await restore.waitFor({state:'visible'});}
 }
}
export async function runReaderModesQA(page){
 const base='http://127.0.0.1:3018',assert=(ok,message)=>{if(!ok)throw new Error(message);};const baseline=await(await page.request.get(base+'/__qa_stats')).json();
 let readyCalls=0;const ready=async()=>{const checkpoint=++readyCalls;try{await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready',{},{timeout:10000});}catch{throw new Error('Reading checkpoint '+checkpoint+' failed: '+JSON.stringify(await page.evaluate(()=>({range:qa.locationRange(),saved:qa.savedProgress(),frames:Array.from(document.querySelectorAll('iframe')).map(f=>({chapter:f.contentDocument?.body?.dataset.chapter,rect:f.getBoundingClientRect().toJSON()})),alerts:Array.from(document.querySelectorAll('[role=alert]')).map(e=>e.textContent)}))));}};
 const tools=(section='appearance')=>prepareReaderChrome(page,section);
 await page.request.post(base+'/__qa_reset');await page.goto(base+'/?lang=en');await page.evaluate(()=>localStorage.clear());await page.reload();await ready();await tools();
 // Test precedence with a real stored opt-in; a fresh profile no longer analyses paragraphs.
 await page.getByRole('checkbox',{name:'整段分析',exact:true}).check();
 await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();
 let identity=await page.evaluate(()=>qa.cfiIdentity());assert(identity.rendition&&identity.contents,'Wrong actual CFI constructor');
 let calls=await page.evaluate(()=>qa.probeCanonicalCalls());assert(calls.mapping>=2&&calls.selection===1,'Actual Mapping/Contents bypassed the scoped adapter');
 const cfis=await page.evaluate(()=>({first:qa.canonicalWordCFI('CAT',0),second:qa.canonicalWordCFI('CAT',1)}));
 await page.evaluate(cfi=>qa.flipWord(cfi),cfis.first);
 assert(await page.evaluate(()=>qa.completed().length)===1,'No completed flip');assert(await page.evaluate(()=>qa.canonicalWordCFI('CAT',1))===cfis.second,'Second duplicate CFI drifted');
 let body=await page.frames()[1].locator('#duplicates').textContent();assert(body.startsWith('CAT after CAT.')&&await page.frames()[1].locator('[data-semantic-replacement]').getAttribute('data-semantic-replacement')==='a feline animal','Wrong occurrence visually replaced');
 await prepareReaderChrome(page,'closed'); await page.mouse.move(1390,700);await page.waitForTimeout(350);
 await page.frames()[1].locator('body').click({position:{x:1,y:200}}); // Real pointer focus: flip mode intentionally removes paragraph tab stops.
 await page.evaluate(cfi=>qa.selectOriginal(cfi),cfis.first);
 const originalCopy=await page.evaluate(()=>{const doc=document.querySelector('iframe').contentDocument;let value;const e=new Event('copy',{cancelable:true,bubbles:true});Object.defineProperty(e,'clipboardData',{value:{setData:(_type,text)=>value=text}});doc.dispatchEvent(e);return {value,prevented:e.defaultPrevented};});assert(originalCopy.value==='CAT'&&originalCopy.prevented,'Copy lost canonical source');
 await page.keyboard.press('Alt+Enter');await ready();assert(await page.evaluate(()=>qa.completed().length)===0,'Full multiword replacement did not restore');
 await page.evaluate(cfi=>qa.flipWord(cfi),cfis.second);await page.frames()[1].locator('body').press('Escape');await page.getByRole('button',{name:'展开阅读工具栏',exact:true}).waitFor({state:'visible'});await ready();assert(await page.evaluate(()=>qa.completed().length)===0,'Escape did not restore');
 await tools();await page.getByRole('checkbox',{name:'意群阅读',exact:true}).check();
 const positions=new Set();for(let i=0;i<10;i++){positions.add(await page.evaluate(()=>qa.savedProgress()?.location));await tools('bar');await page.getByRole('button',{name:'下一页',exact:true}).click();await page.locator('[data-book-page-turn]').waitFor({state:'detached'});await page.waitForTimeout(150);}
 assert(positions.size>=8,'Ten screens failed to advance');assert(await page.evaluate(()=>qa.visibleUnits().length)>0,'Missing current visible units');
 await page.evaluate(cfi=>qa.jump(cfi),cfis.second);await ready();assert(await page.evaluate(()=>qa.canonicalWordCFI('CAT',1))===cfis.second,'Saved canonical return drifted');
 for(const theme of ['dark','sepia','light']){await page.evaluate(theme=>qa.setTheme(theme),theme);await page.waitForTimeout(50);assert(await page.evaluate(()=>qa.visibleUnits().length)>0,'Theme broke source geometry');}
 await tools();await page.getByLabel('阅读方式').selectOption('vertical');await ready();assert(await page.evaluate(()=>qa.geometry().axis)==='vertical','Vertical mode uses wrong axis');
 await prepareReaderChrome(page,'closed'); const before=await page.evaluate(()=>qa.savedProgress().location);await page.mouse.move(650,400);await page.mouse.wheel(0,650);await page.waitForTimeout(350);assert(await page.evaluate(()=>qa.savedProgress().location)!==before,'Native vertical wheel did not advance');
 const cdp=await page.context().newCDPSession(page);await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 const touchBefore=await page.evaluate(()=>({location:qa.savedProgress().location,scroll:document.querySelector('.epub-container').scrollTop}));await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:700,y:600}]});for(let y=580;y>=240;y-=40){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:700,y}]});await page.waitForTimeout(20);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(before=>document.querySelector('.epub-container').scrollTop>before+100,touchBefore.scroll,{timeout:3000});await page.waitForFunction(before=>qa.savedProgress().location!==before,touchBefore.location,{timeout:3500});await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach();
 await tools();await page.getByLabel('阅读方式').selectOption('paginated');await ready();await page.evaluate(cfi=>qa.jump(cfi),cfis.second);await ready();calls=await page.evaluate(()=>qa.probeCanonicalCalls());assert(calls.mapping>=2&&calls.selection===1,'Rebuilt mapping lost adapter');
 // Actual table-of-contents navigation reaches all three synthetic chapters.
 for(const chapter of [2,3]){await tools('bar');await page.getByRole('button',{name:'打开目录与书签',exact:true}).click();await page.getByRole('button',{name:'qa-chapter-'+chapter,exact:true}).click();await page.waitForFunction(n=>qa.savedProgress()?.location?.startsWith('epubcfi(/6/'+(n*2)+'!')&&document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready',chapter,{timeout:10000});await ready();assert(await page.evaluate(n=>qa.loadedChapterIds().includes('qa-chapter-'+n),chapter),'Chapter was not loaded');}
 const tailCFI=await page.evaluate(()=>qa.canonicalWordCFI('TAIL',0,'qa-chapter-3'));await page.evaluate(cfi=>qa.jump(cfi),tailCFI);await ready();await page.waitForTimeout(1200);assert(await page.evaluate(()=>qa.visibleUnits().some(u=>u.key.includes('FINAL TAIL'))),'Long paragraph tail is not measurable');
 await tools();await page.getByRole('checkbox',{name:'意群阅读',exact:true}).uncheck();await page.evaluate(cfi=>qa.jump(cfi),cfis.second);await ready();
 for(const language of ['en','es']){
  await page.goto(base+'/?lang='+language);await page.evaluate(()=>localStorage.clear());await page.reload();await ready();await tools();await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();
  for(const target of ['en','zh','es']){
   await tools();await page.getByLabel('翻牌语言').selectOption(target);await page.waitForTimeout(150);await ready();
   const wordCFI=await page.evaluate(word=>qa.canonicalWordCFI(word,0),language==='en'?'CAT':'gato');await page.evaluate(cfi=>qa.flipWord(cfi),wordCFI);assert(await page.evaluate(()=>qa.completed().length)===1,'Language pair did not flip: '+language+'→'+target);
   assert(await page.locator('.sr-only [lang='+target+']').count()>0,'Target language announcement missing');await page.evaluate(cfi=>qa.flipWord(cfi),wordCFI);await ready();assert(await page.evaluate(()=>qa.completed().length)===0,'Language pair failed restore');
  }
 }
 // PDF uses one projection per original prose button, not analysis-control wrappers.
 await page.goto(base+'/?kind=pdf&lang=en');await page.evaluate(()=>localStorage.clear());await page.reload();await ready();await tools();await page.getByRole('checkbox',{name:'整段分析',exact:true}).check();await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();
 await prepareReaderChrome(page,'closed'); const button=page.locator('[data-pdf-selection-key]').first(),original=await button.textContent();
 const point=await button.evaluate(el=>{const n=el.querySelector('span').firstChild,r=document.createRange();r.setStart(n,0);r.setEnd(n,9);const rect=r.getBoundingClientRect();return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};});await page.mouse.click(point.x,point.y);await page.waitForSelector('[data-semantic-replacement]',{state:'attached'});assert(await button.textContent()===original,'PDF source reflowed');
 await button.press('Escape');await page.waitForSelector('[data-semantic-replacement]',{state:'detached'});
 await tools();await page.getByRole('checkbox',{name:'意群阅读',exact:true}).check();await page.waitForTimeout(400);await page.emulateMedia({reducedMotion:'reduce'});assert(await button.isVisible(),'Reduced motion broke reading');

 const stats=await (await page.request.get(base+'/__qa_stats')).json();assert(stats.maxActive<=2,'Shared requests exceeded two');assert(stats.dictionary===baseline.dictionary&&stats.explain===baseline.explain&&stats.reading===baseline.reading,'Flip launched legacy analysis');assert(stats.invalid===0,'Invalid synthetic request');
 return {identity,calls,screens:positions.size,flips:stats.flips.length-baseline.flips.length,meaningRequests:stats.meaning.length-baseline.meaning.length,maxActive:stats.maxActive};
}

export async function runReaderGrowthQA(page){
 const base='http://127.0.0.1:3018';await page.request.post(base+'/__qa_reset');await page.goto(base+'/?lang=en');await page.evaluate(()=>localStorage.clear());await page.reload();await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await prepareReaderChrome(page,'appearance');await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();const before=await page.evaluate(()=>qa.metrics()[0]);const saved=await page.evaluate(()=>qa.canonicalWordCFI('CAT',1));
 for(let i=0;i<24;i++){await page.request.post(base+'/__qa_fault',{data:{fault:'long'}});await page.evaluate(async i=>{await qa.flipWord(qa.canonicalWordCFI('She',i));},i);}
 const grown=await page.evaluate(()=>qa.metrics()[0]);if(grown.width!==before.width||grown.height!==before.height)throw new Error('Stable flips changed real pagination geometry');if(await page.evaluate(()=>qa.canonicalWordCFI('CAT',1))!==saved)throw new Error('Growth shifted canonical CFI');
 await prepareReaderChrome(page,'appearance');await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).uncheck();await page.waitForFunction(width=>qa.metrics()[0].width===width,before.width,{timeout:10000});await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');const shrunk=await page.evaluate(()=>qa.metrics()[0]);if(shrunk.width!==before.width)throw new Error('Restore did not shrink pagination columns '+JSON.stringify({before,grown,shrunk}));
 await prepareReaderChrome(page,'appearance');await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();await page.evaluate(cfi=>qa.jump(cfi),saved);return {before,grown,shrunk,canonical:saved};
}

export async function runReaderTailQA(page){
 const base='http://127.0.0.1:3018';await page.request.post(base+'/__qa_reset');await page.goto(base+'/?lang=en');await page.evaluate(()=>localStorage.clear());await page.reload();await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await prepareReaderChrome(page,'appearance');await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();await page.getByRole('button',{name:'打开目录与书签',exact:true}).click();await page.getByRole('button',{name:'qa-chapter-3',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await page.evaluate(async()=>{await qa.jump(qa.canonicalWordCFI('TAIL',0,'qa-chapter-3'));});await prepareReaderChrome(page,'appearance');await page.getByRole('checkbox',{name:'意群阅读',exact:true}).check();
 for(let i=0;i<30;i++){await page.waitForTimeout(300);const retry=page.getByRole('button',{name:'重试意群',exact:true});if(await retry.isVisible()){await prepareReaderChrome(page,'appearance');await retry.click();}const status=await page.locator('[role=status]').allTextContents();if(status.includes('已标记当前段落'))break;if(i===29)throw new Error('Tail visible processing never completed: '+status);}
 const stats=await (await page.request.get(base+'/__qa_stats')).json();if(!stats.meaning.some(u=>u.text.includes('FINAL TAIL 3.')))throw new Error('Tail unit omitted from AI');const paint=await page.evaluate(()=>{const doc=document.querySelector('iframe').contentDocument;return Array.from(doc.defaultView.CSS.highlights.keys()).filter(k=>k.includes('meaning'));});if(!paint.length)throw new Error('Tail has no CSS highlights');return {tailRequested:true,paint,meaningRequests:stats.meaning.length,maxActive:stats.maxActive};
}

export async function runReaderFaultQA(page){
 const base='http://127.0.0.1:3018',ready=()=>page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');const baseline=await(await page.request.get(base+'/__qa_stats')).json();
 await page.request.post(base+'/__qa_reset');await page.goto(base+'/?lang=en');await page.evaluate(()=>localStorage.clear());await page.reload();await ready();await prepareReaderChrome(page,'appearance');await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();
 const cfi=await page.evaluate(()=>qa.canonicalWordCFI('CAT',0));
 for(const fault of ['503','429']){
  await page.request.post(base+'/__qa_fault',{data:{fault}});await page.evaluate(cfi=>qa.flipWord(cfi),cfi);if(await page.evaluate(()=>qa.completed().length)!==0)throw new Error('Fault applied a replacement');
  await prepareReaderChrome(page,'appearance');await page.getByRole('button',{name:'重试翻牌',exact:true}).click();await page.evaluate(cfi=>qa.flipWord(cfi),cfi);if(await page.evaluate(()=>qa.completed().length)!==1)throw new Error('Explicit retry did not complete');await page.evaluate(cfi=>qa.flipWord(cfi),cfi);await ready();
 }
 const before=(await (await page.request.get(base+'/__qa_stats')).json()).flips.length;
 await page.request.post(base+'/__qa_fault',{data:{fault:'deferred'}});await page.evaluate(cfi=>{void qa.flipWord(cfi).catch(()=>{});},cfi);await page.waitForFunction(()=>Array.from(document.querySelectorAll('[role=status]')).some(e=>e.textContent.includes('理解语境')));await page.frames()[1].locator('body').press('Escape');await page.waitForTimeout(200);
 if(await page.evaluate(()=>qa.completed().length)!==0)throw new Error('Canceled deferred call applied');
 const stats=await (await page.request.get(base+'/__qa_stats')).json();if(stats.flips.length!==before+1||stats.dictionary!==baseline.dictionary||stats.explain!==baseline.explain||stats.reading!==baseline.reading)throw new Error('Fault caused a hidden/repeated legacy request');return {faults:['503','429','deferred'],maxActive:stats.maxActive};
}

export async function runReaderUnsupportedQA(page){
 const base='http://127.0.0.1:3018';await page.request.post(base+'/__qa_reset');await page.goto(base+'/?fixed=1');await page.evaluate(()=>localStorage.clear());await page.reload();await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await prepareReaderChrome(page,'appearance');
 if(await page.getByLabel('阅读方式',{exact:true}).count()||await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).count())throw new Error('Fixed-layout EPUB exposes unsupported flows/flips');
 await page.goto(base+'/?kind=pdf');await page.evaluate(()=>localStorage.clear());await page.reload();await prepareReaderChrome(page,'appearance');await page.getByLabel('阅读排版').selectOption('original');await page.waitForTimeout(300);
 if(await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).count())throw new Error('PDF original view exposes unsupported flips');return {fixedLayout:'no unsupported controls',pdfOriginal:'no flip control'};
}

export async function runReaderLifecycleQA(page){
 const base='http://127.0.0.1:3018';await page.request.post(base+'/__qa_reset');await page.goto(base+'/?lang=en');await page.evaluate(()=>localStorage.clear());await page.reload();await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');
 const mid=await page.evaluate(()=>qa.canonicalWordCFI('She',40));await page.evaluate(cfi=>qa.jump(cfi),mid);await page.waitForFunction(()=>qa.savedProgress()?.percentage>0,{},{timeout:10000});const before=await page.evaluate(()=>qa.savedProgress());if(before.percentage<=0)throw new Error('Lifecycle test has not left the book start');const writeCheckpoint=(await(await page.request.get(base+'/__qa_stats')).json()).writes.length;
 await prepareReaderChrome(page,'appearance');await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();await page.evaluate(cfi=>qa.flipWord(cfi),mid);await page.evaluate(()=>qa.store.getState().setTypography(28,2.2));await page.waitForTimeout(300);await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');
 if(await page.evaluate(()=>qa.canonicalWordCFI('She',40))!==mid)throw new Error('Typography changed source CFI');await page.setViewportSize({width:960,height:760});await page.waitForTimeout(400);await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');if(await page.evaluate(()=>qa.savedProgress().percentage)<=0)throw new Error('Resize overwrote progress with the book start');
 await prepareReaderChrome(page,'actions');await page.getByRole('button',{name:'添加书签',exact:true}).click();const entry=await (await page.request.get(base+'/api/documents/fixture-epub-en/reading')).json();if(!entry.items.some(e=>e.kind==='bookmark'&&e.location.startsWith('epubcfi(')))throw new Error('Bookmark lost canonical source position');await page.getByRole('button',{name:'关闭目录与书签',exact:true}).click();
 await prepareReaderChrome(page,'appearance');await page.getByLabel('阅读方式').selectOption('vertical');await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await page.waitForTimeout(500);await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');
 await prepareReaderChrome(page,'bar');await page.getByRole('button',{name:'打开目录与书签',exact:true}).click();await page.getByRole('button',{name:new RegExp(entry.items.find(e=>e.kind==='bookmark').text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))}).click();await page.waitForTimeout(200);await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');if(await page.evaluate(()=>qa.savedProgress().percentage)<=0)throw new Error('Bookmark jump returned to book start');
 await page.mouse.move(500,400);await page.mouse.move(500,2);await page.waitForFunction(()=>document.querySelector('[data-reader-toolbar]').dataset.readerToolbar==='visible');await page.mouse.move(600,450);await page.waitForFunction(()=>document.querySelector('[data-reader-toolbar]').dataset.readerToolbar==='hidden');
 const stats=await (await page.request.get(base+'/__qa_stats')).json();if(stats.writes.slice(writeCheckpoint).some(e=>e.location&&e.percentage===0))throw new Error('Pagehide saved a temporary book-start position');await page.setViewportSize({width:1280,height:720});return {canonical:mid,bookmark:entry.items[0].location,pagehide:'no temporary start saved',toolbar:'hover reveal and leave hide'};
}
export async function runReaderFixtureIsolationQA(page){
 const base='http://127.0.0.1:3018';await page.request.post(base+'/__qa_reset');await page.request.patch(base+'/api/documents/fixture-pdf-en/reading',{data:{location:'pdf:fixture-pdf-en:p0',percentage:33}});const epub=await(await page.request.get(base+'/api/documents/fixture-epub-en/reading')).json();if(epub.progress?.location?.startsWith('pdf:'))throw new Error('Synthetic PDF progress leaked into EPUB');return {perDocument:true};
}
export async function runReaderLegacyQA(page){
 const base='http://127.0.0.1:3018';await page.goto(base+'/?lang=en');await page.evaluate(()=>localStorage.clear());await page.request.post(base+'/__qa_reset');await page.reload();const ready=()=>page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await ready();await prepareReaderChrome(page,'appearance');await page.getByLabel('阅读方式').selectOption('vertical');await ready();await prepareReaderChrome(page,'closed');
 const cfi=await page.evaluate(()=>qa.canonicalWordCFI('She',0));await page.evaluate(cfi=>qa.jump(cfi),cfi);await ready();
 const clickWord=async()=>{await page.mouse.move(650,400);await page.waitForTimeout(300);const point=await page.frames()[1].evaluate(()=>{const n=document.querySelector('#p0').firstChild,r=document.createRange(),at=n.textContent.indexOf('She',n.textContent.indexOf('She')+3);r.setStart(n,at);r.setEnd(n,at+3);const p=r.getBoundingClientRect(),f=window.frameElement.getBoundingClientRect();return {x:f.left+p.left+p.width/2,y:f.top+p.top+p.height/2};});await page.mouse.click(point.x,point.y);await page.waitForSelector('[data-study-panel]');};
 const visibleReadingPoint=()=>page.evaluate(()=>{
  const v=qa.geometry().visible;
  for(const y of [.5,.3,.7])for(const x of [.8,.2,.65,.35,.5]){
   const point={x:v.left+(v.right-v.left)*x,y:v.top+(v.bottom-v.top)*y};
   if(document.elementFromPoint(point.x,point.y)?.tagName==='IFRAME')return point;
  }
  throw Error('Lookup panel occluded the entire visible reading surface');
 });
 await clickWord();const prose=await visibleReadingPoint();await page.mouse.move(prose.x,prose.y);await page.mouse.wheel(0,690);await page.waitForSelector('[data-study-panel]',{state:'detached'});
 await page.evaluate(cfi=>qa.jump(cfi),cfi);await ready();await clickWord();await page.getByRole('button',{name:'固定浮窗',exact:true}).click();const clear=await visibleReadingPoint();await page.mouse.move(clear.x,clear.y);await page.mouse.wheel(0,1500);await page.waitForSelector('[data-study-panel]');await page.getByRole('button',{name:'返回原文 ↗',exact:true}).click();await ready();if(!await page.locator('[data-study-panel]').isVisible())throw new Error('Pinned panel disappeared');await page.getByRole('button',{name:'取消固定',exact:true}).click();await page.getByRole('button',{name:'关闭学习面板',exact:true}).click();
 await prepareReaderChrome(page,'actions');await page.getByRole('button',{name:'划线与 AI 阅读',exact:true}).click();await page.getByLabel('我的笔记').fill('Synthetic original-position note');await page.getByRole('button',{name:'保存划线与笔记',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="阅读工具面板"]')?.textContent.includes('Synthetic original-position note'));const saved=await(await page.request.get(base+'/api/documents/fixture-epub-en/reading')).json();const note=saved.items.find(e=>e.kind==='note');if(!note?.location.startsWith('epubcfi(')||note.text!=='She')throw new Error('Note did not preserve source word/CFI');await page.getByRole('button',{name:'回原文',exact:true}).click();await ready();return {float:'scroll close / pinned return',note:{text:note.text,location:note.location}};
}

export async function runReaderCoverQA(page){

const base='http://127.0.0.1:3018',results=[];
for(const url of ['/?cover=1','/?fixed=1&cover=1']){await page.goto(base+url);await page.evaluate(()=>localStorage.clear());await page.request.post(base+'/__qa_reset');await page.reload();try{await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready',{},{timeout:10000});}catch{throw new Error('Cover not ready '+url+' '+JSON.stringify(await page.evaluate(()=>({phase:document.querySelector('[data-reading-phase]')?.dataset.readingPhase,alerts:[...document.querySelectorAll('[role=alert]')].map(x=>x.textContent),range:qa.locationRange(),saved:qa.savedProgress()}))));}results.push({url,progress:await page.evaluate(()=>qa.savedProgress())});await prepareReaderChrome(page,'bar');await page.getByRole('button',{name:'打开目录与书签',exact:true}).click();await page.getByRole('button',{name:'qa-chapter-2',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready'&&qa.savedProgress()?.location.startsWith('epubcfi(/6/6!'),{},{timeout:10000});}
return results;
}

export async function runReaderDragQA(page){

const base='http://127.0.0.1:3018';await page.request.post(base+'/__qa_reset');await page.goto(base+'/?lang=en');await page.evaluate(()=>localStorage.clear());await page.reload();await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await prepareReaderChrome(page,'appearance');await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();await prepareReaderChrome(page,'closed');await page.waitForTimeout(250);const before=(await(await page.request.get(base+'/__qa_stats')).json()).flips.length;
const points=await page.evaluate(()=>{const document=window.document.querySelector('iframe').contentDocument;const n=document.querySelector('#duplicates').firstChild,r=document.createRange();r.setStart(n,0);r.setEnd(n,3);const a=r.getBoundingClientRect();r.setStart(n,4);r.setEnd(n,9);const b=r.getBoundingClientRect(),f=window.document.querySelector('iframe').getBoundingClientRect();return {x1:f.left+a.left+1,y1:f.top+a.top+a.height/2,x2:f.left+b.right-1,y2:f.top+b.top+b.height/2};});await page.mouse.move(points.x1,points.y1);await page.mouse.down();await Promise.race([page.mouse.move(points.x2,points.y2),page.waitForTimeout(300)]);await page.mouse.up();await page.waitForTimeout(500);const selection=await page.evaluate(()=>document.querySelector('iframe').contentWindow.getSelection().toString());if(!selection.includes('CAT after'))throw new Error('Real drag failed to select the phrase: '+selection);const after=(await(await page.request.get(base+'/__qa_stats')).json()).flips.length;if(after!==before)throw new Error('Drag-selection initiated paid flip: '+JSON.stringify({selection,before,after}));return {selection,before,after};
}

export async function runReaderNativeReturnQA(page){

const base='http://127.0.0.1:3018',results=[];
for(const flow of ['paginated','vertical']){
await page.goto(base+'/?lang=en&case=native-'+flow);await page.evaluate(()=>localStorage.clear());await page.request.post(base+'/__qa_reset');await page.reload();const ready=()=>page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready',{},{timeout:10000});await ready();const tools=(section='appearance')=>prepareReaderChrome(page,section);await tools();if(flow==='vertical'){await page.getByLabel('阅读方式').selectOption(flow);await ready();await tools();}await page.getByRole('checkbox',{name:'语义翻牌',exact:true}).check();if(!await page.evaluate(()=>qa.savedProgress()?.location.startsWith('epubcfi(/6/2!')))throw new Error('Native test did not start in chapter 1');const cfi=await page.evaluate(()=>qa.canonicalWordCFI('CAT',0));await page.evaluate(cfi=>qa.flipWord(cfi),cfi);await ready();await page.evaluate(()=>{window.nativeOldFrame=document.querySelector('iframe');window.nativeOldDoc=window.nativeOldFrame.contentDocument;});const start=(await(await page.request.get(base+'/__qa_stats')).json()).flips.length;
let forward=0;for(;forward<80;forward++){await tools('bar');await page.getByRole('button',{name:flow==='vertical'?'下一屏':'下一页',exact:true}).click();await page.locator('[data-book-page-turn]').waitFor({state:'detached'});await page.waitForTimeout(150);if(await page.evaluate(()=>!window.nativeOldFrame.isConnected))break;}if(forward===80)throw new Error('Native navigation did not evict old document '+flow);
let back=0;for(;back<80;back++){await tools('bar');await page.getByRole('button',{name:flow==='vertical'?'上一屏':'上一页',exact:true}).click();await page.locator('[data-book-page-turn]').waitFor({state:'detached'});await page.waitForTimeout(150);if(await page.evaluate(()=>[...document.querySelectorAll('iframe')].some(f=>f.contentDocument!==window.nativeOldDoc&&f.contentDocument?.body?.dataset.chapter==='qa-chapter-1'&&qa.savedProgress()?.location.startsWith('epubcfi(/6/2!'))))break;}if(back===80)throw new Error('Native navigation did not recreate chapter '+flow);await ready();const text=await page.evaluate(()=>[...document.querySelectorAll('iframe')].find(f=>f.contentDocument?.body?.dataset.chapter==='qa-chapter-1').contentDocument.querySelector('[data-semantic-replacement]')?.dataset.semanticReplacement??'');if(text!=='a feline animal')throw new Error('Completed flip lost after native return '+flow+': '+text);const end=(await(await page.request.get(base+'/__qa_stats')).json()).flips.length;if(end!==start)throw new Error('Native rebind called provider');results.push({flow,forward:forward+1,back:back+1,evicted:true,recreated:true,retained:true,providerDelta:end-start});}
return results;
}

export async function runReaderMotionQA(page,outputDir){
 await page.unrouteAll({behavior:'ignoreErrors'});await page.emulateMedia({reducedMotion:'no-preference'});
 const base='http://127.0.0.1:3018',assert=(v,m)=>{if(!v)throw Error(m);};
 await page.setViewportSize({width:1400,height:900});await page.request.post(base+'/__qa_reset');await page.goto(base+'/?case=animation');await page.evaluate(()=>localStorage.clear());await page.reload();
 await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await prepareReaderChrome(page,'appearance');await page.getByLabel('语义翻牌',{exact:true}).check();await prepareReaderChrome(page,'closed');await page.mouse.move(1390,700);await page.waitForTimeout(350);
 const point=()=>page.evaluate(()=>{const f=document.querySelector('iframe'),d=f.contentDocument,p=d.querySelector('#duplicates'),r=d.createRange();r.setStart(p.firstChild,0);r.setEnd(p.firstChild,3);const a=r.getBoundingClientRect(),fr=f.getBoundingClientRect();return {x:fr.left+a.left+a.width/2,y:fr.top+a.top+a.height/2};});
 const metrics=()=>page.evaluate(()=>({view:qa.metrics(),progress:qa.savedProgress(),text:document.querySelector('iframe').contentDocument.querySelector('#duplicates').textContent,rect:[...document.querySelector('iframe').contentDocument.querySelectorAll('p')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})}));
 let release;let mode='ok';const gate=new Promise(r=>release=r);
 await page.route('**/api/semantic-flip',async route=>{await gate;if(mode==='fail')return route.fulfill({status:503,body:'{}'});return route.fulfill({status:200,contentType:'application/x-ndjson',body:JSON.stringify({type:'start',requestId:'motion',cached:false})+'\n'+JSON.stringify({type:'complete',requestId:'motion',value:{replacement:'a feline animal',provider:'synthetic',model:'fixture'}})+'\n'});});
 const before=await metrics(),pt=await point();await page.mouse.click(pt.x,pt.y);
 await page.waitForFunction(()=>document.querySelector('iframe').contentDocument.querySelector('[data-semantic-state=pending]'));
 const pending=await page.evaluate(()=>{const f=document.querySelector('iframe'),s=f.contentDocument.querySelector('[data-semantic-state=pending] [data-semantic-slot]');return {animation:f.contentWindow.getComputedStyle(s).animationName,transform:f.contentWindow.getComputedStyle(s).transform,source:f.contentDocument.querySelector('#duplicates').textContent}});
 assert(pending.animation==='reader-word-wait'&&pending.transform!=='none','Pending motion not active '+JSON.stringify(pending));assert(JSON.stringify(await metrics())===JSON.stringify(before),'Waiting moved original layout');
 await page.waitForTimeout(500);if(outputDir)await page.screenshot({path:outputDir+'/animation-wait.png'});release();await page.waitForFunction(()=>qa.completed().length===1);
 const complete=await page.evaluate(()=>{const f=document.querySelector('iframe'),s=f.contentDocument.querySelector('[data-semantic-replacement] [data-semantic-slot]');return f.contentWindow.getComputedStyle(s).animationName;});assert(complete==='reader-word-turn','Completion is not 3D turn');assert(JSON.stringify(await metrics())===JSON.stringify(before),'Completion moved original layout');
 await page.waitForTimeout(200);await page.mouse.move(1390,700);await page.mouse.move(pt.x,pt.y);if(outputDir)await page.screenshot({path:outputDir+'/animation-done.png'});await page.mouse.click(pt.x,pt.y);await page.waitForFunction(()=>qa.completed().length===0);assert(await page.evaluate(()=>!!document.querySelector('iframe').contentDocument.querySelector('[data-semantic-state=restore]')),'Reverse motion absent');await page.waitForTimeout(180);assert(await page.evaluate(()=>!document.querySelector('iframe').contentDocument.querySelector('[data-semantic-state=restore]')),'Reverse presentation leaked');
 await page.emulateMedia({reducedMotion:'reduce'});await page.mouse.click(pt.x,pt.y);await page.waitForFunction(()=>qa.completed().length===1);
 assert(await page.evaluate(()=>{const f=document.querySelector('iframe'),s=f.contentDocument.querySelector('[data-semantic-slot]'),c=f.contentWindow.getComputedStyle(s);return c.animationName==='none'&&c.transform==='none'}),'Reduced motion still rotates');
 await page.mouse.click(pt.x,pt.y);await page.waitForFunction(()=>qa.completed().length===0);await page.waitForTimeout(180);mode='fail';await page.mouse.click(pt.x,pt.y);await page.waitForTimeout(250);assert(await page.evaluate(()=>!document.querySelector('iframe').contentDocument.querySelector('[data-semantic-pending]')&&qa.completed().length===0),'Failed call left waiting overlay');
 await page.unroute('**/api/semantic-flip');await page.emulateMedia({reducedMotion:'no-preference'});
 return {pending,complete,stableGeometry:true,reverse:true,reducedMotion:true,failureCleanup:true};
}


export async function runReaderReadabilityQA(page,outputDir){
 const base='http://127.0.0.1:3018',assert=(x,m)=>{if(!x)throw Error(m)},results=[];
 await page.unrouteAll({behavior:'ignoreErrors'});await page.emulateMedia({reducedMotion:'no-preference'});
 await page.route('**/api/semantic-flip',async r=>{const w=r.request().postDataJSON().targetWord;return r.fulfill({status:200,contentType:'application/x-ndjson',body:JSON.stringify({type:'start',requestId:'cjk',cached:false})+'\n'+JSON.stringify({type:'complete',requestId:'cjk',value:{replacement:({my:'我的',meet:'见他',important:'要紧'})[w]||'这是一个非常长的完整语境释义用于测试不会把正文隐藏',provider:'fixture',model:'fixture'}})+'\n'});});
 const cdp=await page.context().newCDPSession(page);
 for(const mobile of [false,true])for(const flow of ['paginated','vertical'])for(const theme of ['light','dark']){
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:1});await page.setViewportSize(mobile?{width:390,height:844}:{width:1400,height:900});
  const tag=`${mobile?'phone':'pc'}-${flow}-${theme}`;await page.goto(base+'/?case='+tag+'&theme='+theme);await page.evaluate(flow=>{localStorage.clear();localStorage.setItem('deepreader-reading:fixture-reader',JSON.stringify({version:1,preferences:{flow,semanticFlip:true,targets:{en:'zh',es:'en'}}}));},flow);await page.reload();
  await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await page.waitForTimeout(550);
  const metrics=()=>page.evaluate(()=>{const f=document.querySelector('iframe'),d=f.contentDocument,p=d.querySelector('#short-words'),n=p.firstChild,a=p.getBoundingClientRect();return {source:p.innerHTML,rect:[a.x,a.y,a.width,a.height],wordRects:['my','meet','important'].map(word=>{const r=d.createRange(),i=n.textContent.indexOf(word);r.setStart(n,i);r.setEnd(n,i+word.length);const a=r.getBoundingClientRect();return [a.x,a.y,a.width,a.height]}),view:qa.metrics(),progress:qa.savedProgress()};});
  const before=await metrics();
  const point=word=>page.evaluate(word=>{const f=document.querySelector('iframe'),d=f.contentDocument,p=d.querySelector('#short-words'),n=p.firstChild,r=d.createRange(),i=n.textContent.indexOf(word);r.setStart(n,i);r.setEnd(n,i+word.length);const a=r.getBoundingClientRect(),b=f.getBoundingClientRect();return {x:b.left+a.x+a.width/2,y:b.top+a.y+a.height/2};},word);
  for(const [i,word]of ['my','meet','important'].entries()){
   const p=await point(word);if(mobile){await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}else await page.mouse.click(p.x,p.y);
   await page.waitForFunction(n=>qa.completed().length===n,i+1);await page.waitForTimeout(240);
  }
  const checks=await page.evaluate(()=>{const f=document.querySelector('iframe'),d=f.contentDocument,css=f.contentWindow.getComputedStyle(d.querySelector('#short-words'));return {labels:[...d.querySelectorAll('[data-semantic-replacement]')].map(g=>{const s=g.querySelector('[data-semantic-slot]'),t=s.querySelector('[data-semantic-label]'),c=f.contentWindow.getComputedStyle(t),r=d.createRange();r.selectNodeContents(t);const ink=r.getBoundingClientRect();return {text:t.textContent,mode:g.dataset.semanticFit,width:s.clientWidth,natural:t.scrollWidth,size:parseFloat(c.fontSize),color:c.color,expectedColor:css.color,lineHeight:c.lineHeight,overflow:f.contentWindow.getComputedStyle(s).overflow,inkHeight:ink.height,visible:f.contentWindow.getComputedStyle(s).visibility};}),align:css.textAlign,compact:d.documentElement.dataset.readerCompact,edges:[...document.querySelectorAll('[data-reader-page-edge]')].map(e=>e.textContent)};});
  assert(JSON.stringify(before)===JSON.stringify(await metrics()),tag+' changed original layout or progress');assert(checks.labels.length===3,tag+' missing labels');
  for(const c of checks.labels){assert(c.mode==='inline'&&c.visible==='visible',tag+' short replacement hidden '+JSON.stringify(c));assert(c.natural<=c.width+1,tag+' label still cropped '+JSON.stringify(c));assert(c.size>=10&&c.color===c.expectedColor&&c.overflow==='visible',tag+' incorrect readable metrics '+JSON.stringify(c));}
  assert(flow==='vertical'?checks.edges.length===0:checks.edges.length===2&&checks.edges.every(t=>t===''),tag+' arrows present or edge missing');if(mobile)assert(checks.align==='start'&&checks.compact==='true',tag+' mobile justified');
  if(outputDir)await page.screenshot({path:outputDir+'/'+tag+'.png'});results.push({tag,checks});
 }
 await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach();await page.setViewportSize({width:1400,height:900});return results;
}

// Visual controls are overlays. Showing a long settings sheet must not move the line being read.
export async function runBookChromeDimensionsQA(page,outputDir){
 const base='http://127.0.0.1:3018',results=[];
 const position=()=>page.evaluate(()=>{
  const f=[...document.querySelectorAll('iframe')].find(f=>f.contentDocument?.querySelector('#short-words'));
  if(!f)throw Error('Missing real EPUB paragraph');
  const rect=f.contentDocument.querySelector('#short-words').getBoundingClientRect(),frame=f.getBoundingClientRect();
  return {x:rect.left+frame.left,y:rect.top+frame.top,w:rect.width,h:rect.height};
 });
 for(const width of [320,1280]){
  await page.setViewportSize({width,height:width===320?568:800});await page.goto(base+'/?case=book-controls-'+width);
  await page.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');
  const before=await position();await prepareReaderChrome(page,'bar');
  const group=page.getByRole('group',{name:'阅读快捷开关'}),actions=group.getByRole('button');
  const quick=await actions.evaluateAll(nodes=>nodes.map(node=>({name:node.textContent,rect:node.getBoundingClientRect().toJSON(),pressed:node.getAttribute('aria-pressed')})));
  const names=['意群阅读','语义翻牌','垂直阅读','笔记'];
  if(quick.length!==4||quick.some((b,i)=>b.name!==names[i]||!['true','false'].includes(b.pressed)||b.rect.width<44||b.rect.height<44||b.rect.left<0||b.rect.right>width+1||i>0&&b.rect.left<quick[i-1].rect.right))throw Error('Direct toggles clipped or inaccessible '+JSON.stringify(quick));
  const titleBox=await page.getByRole('heading',{name:'Reader QA — EPUB'}).boundingBox();
  if(!titleBox||titleBox.width<40||width===320&&quick[0].rect.top<titleBox.y+titleBox.height)throw Error('Direct toggles collided with book title');
  if(outputDir){await page.waitForTimeout(180);await page.screenshot({path:outputDir+'/book-shortcuts-'+width+'.png'});}
  await prepareReaderChrome(page,'appearance');
  const sheet=page.getByRole('region',{name:'字体与版式',exact:true});
  await sheet.waitFor(); const box=await sheet.boundingBox(),viewport=page.viewportSize();
  if(!box||box.x<0||box.y<0||box.x+box.width>viewport.width+.5||box.y+box.height>viewport.height+.5)throw Error('Aa clipped: '+JSON.stringify({width,box,viewport}));
  if(await page.getByRole('button',{name:'下一页',exact:true}).count())throw Error('Hidden progress controls receive input under settings');
  const geometry=await position();
  if(JSON.stringify(geometry)!==JSON.stringify(before))throw Error('Aa displaced prose '+JSON.stringify({width,before,geometry}));
  const buttons=await page.locator('[data-toolbar-surface] > div:first-child').locator('button,a').evaluateAll(nodes=>nodes.map(n=>({name:n.getAttribute('aria-label'),w:n.getBoundingClientRect().width,h:n.getBoundingClientRect().height})));
  if(buttons.some(b=>b.w<44||b.h<44))throw Error('Small toolbar touch target '+JSON.stringify(buttons));
  if(outputDir){await page.waitForTimeout(180);await page.screenshot({path:outputDir+'/book-chrome-'+width+'.png'});}
  await page.getByRole('button',{name:'关闭字体与版式',exact:true}).click();
  await page.mouse.move(width*.4,viewport.height*.5);
  await page.waitForTimeout(400);
  const next=page.getByRole('button',{name:'下一页',exact:true});
  if(!await next.isVisible())throw Error('Explicit controls vanished while travelling to the footer');
  await next.hover();
  await prepareReaderChrome(page,'closed'); const after=await position();
  if(JSON.stringify(after)!==JSON.stringify(before))throw Error('Closing chrome displaced prose');
  results.push({width,sheet:box,stableText:true,targets:buttons.length});
 }
 return results;
}
