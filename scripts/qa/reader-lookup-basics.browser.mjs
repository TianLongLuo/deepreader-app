/** Run against scripts/qa/reader-streaming.mjs. All books, accounts and responses are fixtures. */
export async function runLookupBasicsQA(page, base='http://127.0.0.1:4293', {scaledSpread=false}={}) {
 const origin=new URL(base); if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1')throw Error('Loopback fixture required');
 const results=[];
 const cases=scaledSpread?[['epub','es',1440]]:[['pdf','en',1400],['pdf','en',390],['epub','es',1400],['epub','es',390]];
 for(const [kind,language,width] of cases){
  const touch=width<500,height=820,ctx=await page.context().browser().newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'});
  const p=await ctx.newPage(),btn=name=>p.getByRole('button',{name,exact:true}),phase=()=>p.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');
  const toolbar=async()=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await btn('展开阅读工具栏').click();};
  const tap=async point=>{if(touch)await p.touchscreen.tap(point.x,point.y);else await p.mouse.click(point.x,point.y);};
  const check=(ok,message,details)=>{if(!ok)throw Error(message+' '+JSON.stringify(details));};
  const dictionaryRequests=[];
  // Range geometry, not computed font-size: native column content can use CSS zoom.
  const physicalGlyphHeight=before=>{
   const f=[...document.querySelectorAll('.epub-container iframe')].find(f=>f.contentDocument?.querySelector('p[id^=p]'));
   if(!f)return false;
   const node=f.contentDocument.querySelector('p[id^=p]').firstChild,range=f.contentDocument.createRange();
   range.setStart(node,0);range.setEnd(node,1);
   const height=range.getBoundingClientRect().height*f.getBoundingClientRect().height/f.offsetHeight;
   return before?height>0&&height<before*.98:height;
  };
  let baselineSize,finalSize;
  try{
   await p.route('**/api/reading-assistant',route=>route.fulfill({status:503,json:{error:'offline fixture'}}));
   await p.route('**/api/dictionary?*',route=>{
    const q=new URL(route.request().url()).searchParams,word=q.get('word'),lang=q.get('language');
    dictionaryRequests.push({word,lang});return route.fulfill({json:{word,meanings:[{partOfSpeech:'noun',definitions:[{definition:'Fixture definition: '+lang+' '+word}]}]}});
   });
   if(scaledSpread)await p.route('**/notebook',route=>route.fulfill({json:{markdown:'',revision:null}}));
   await p.goto(origin.origin+'/?'+new URLSearchParams({kind,lang:language,case:'basics-'+Date.now()}));await phase();
   if(kind==='pdf'){
    await toolbar();await btn('字体与版式').click();await p.getByLabel('阅读排版').selectOption('original');await p.locator('canvas').waitFor();
    await btn('学习本页').click();await p.locator('[data-pdf-text-scroll]').waitFor();await btn('关闭字体与版式').click();
   }else if(scaledSpread){
    await toolbar();await btn('字体与版式').click();await p.getByLabel('分页布局').selectOption('double');await btn('关闭字体与版式').click();
    await phase();baselineSize=await p.evaluate(physicalGlyphHeight,0);
    await p.getByRole('group',{name:'阅读快捷开关'}).getByRole('button',{name:'笔记',exact:true}).click();await p.locator('#reader-notebook').waitFor();await phase();
    await p.waitForFunction(physicalGlyphHeight,baselineSize,{timeout:6000});
    finalSize=await p.evaluate(physicalGlyphHeight,0);
   }
   const sample=await p.evaluate(({kind,scaledSpread})=>{
    const surface=document.querySelector('[data-reading-body]').getBoundingClientRect();
    const docList=kind==='epub'?[...document.querySelectorAll('.epub-container iframe')].map(f=>f.contentDocument).filter(Boolean):[document];
    let best,score=Infinity;
    for(const d of docList){
     const frame=d.defaultView.frameElement,fr=frame?.getBoundingClientRect(),sx=frame?fr.width/frame.offsetWidth:1,sy=frame?fr.height/frame.offsetHeight:1;
     const ox=(fr?.x??0)+(frame?.clientLeft??0)*sx,oy=(fr?.y??0)+(frame?.clientTop??0)*sy;
     for(const el of d.querySelectorAll(kind==='epub'?'p':'[data-pdf-selection-key]')){
      const walker=d.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      for(let n=walker.nextNode();n;n=walker.nextNode())for(const m of n.textContent.matchAll(kind==='epub'?/estación/gu:/station/gu)){
       const range=d.createRange();range.setStart(n,m.index);range.setEnd(n,m.index+m[0].length);
       const r=range.getBoundingClientRect(),u=r.x+r.width/2,v=r.y+r.height/2,x=ox+u*sx,y=oy+v*sy;
       const dist=Math.abs(x-(surface.left+surface.width*(scaledSpread ? .73 : .4)))+2*Math.abs(y-surface.height*.31);
       if(dist>=score||!(y>60&&y<surface.bottom-40&&x>surface.left+10&&x<surface.right-10))continue;
       if(frame&&document.elementFromPoint(x,y)!==frame||!el.contains(d.elementFromPoint(u,v)))continue;
       score=dist;best={word:m[0],x,y,left:ox+r.left*sx,right:ox+r.right*sx,top:oy+r.top*sy,bottom:oy+r.bottom*sy,scale:sx,across:(x-surface.left)/surface.width};
      }
     }
    }
    if(!best)throw Error('No unobstructed fixture token');return best;
   },{kind,scaledSpread});
   if(scaledSpread)check(finalSize<baselineSize*.98&&sample.across>.5,'Not the right side of a proportionally reduced spread',sample);
   await tap(sample);
   const panel=p.locator('[data-study-panel]');await panel.getByRole('heading',{name:sample.word,exact:true}).waitFor();
   await panel.getByText('Fixture definition: '+language+' '+sample.word,{exact:true}).waitFor();await panel.getByRole('alert').waitFor();
   const box=await panel.boundingBox(),gap=Math.min(Math.abs(box.y-sample.bottom),Math.abs(sample.top-box.y-box.height));
   check(gap>=4&&gap<=24&&box.x<sample.right&&box.x+box.width>sample.left,'Popup is not adjacent to the selected glyph', {sample,box,gap});
   const blank=()=>p.evaluate(()=>{
    const paper=document.querySelector('[data-reading-body]'),r=paper.getBoundingClientRect();
    for(let y=r.top+50;y<r.bottom-8;y+=9)for(let x=r.left+2;x<r.right-3;x+=10){
     const hit=document.elementFromPoint(x,y);if(!paper.contains(hit)||hit.closest('iframe,button,a,input,textarea,[data-reader-chrome],[data-pdf-selection-key],[data-study-panel],p,h1,h2,canvas'))continue;
     return {x,y};
    }
    throw Error('No clear paper outside popup');
   });
   await btn('固定浮窗').click();await tap(await blank());await panel.getByRole('heading',{name:sample.word,exact:true}).waitFor();
   await btn('取消固定').click();await tap(await blank());await panel.waitFor({state:'hidden',timeout:3000});
   results.push({kind,language,width,touch,pdfStudyPage:kind==='pdf',word:sample.word,effectiveFontScale:scaledSpread?finalSize/baselineSize:1,across:sample.across,gap,lookups:dictionaryRequests,aiOffline:true,pinnedAndDismissed:true});
  }catch(error){throw Error([kind,language,width].join('/')+': '+error.message);}finally{await ctx.close();}
 }
 return results;
}
