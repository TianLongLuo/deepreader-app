// Synthetic Chromium EPUB. Verify actual line geometry on both leaves, not the stored preference.
export async function runNotebookSpreadQA(page,base){
 if(new URL(base).hostname!=='127.0.0.1')throw Error('Loopback fixture only');
 const result=[];
 for(const spread of ['double','auto','single']){
  const ctx=await page.context().browser().newContext({viewport:{width:1450,height:820},reducedMotion:'reduce'}),p=await ctx.newPage();
  const assert=(ok,label,data)=>{if(!ok)throw Error(label+' '+JSON.stringify(data));};
  try{
   await p.addInitScript(s=>localStorage.setItem('deepreader-reading:fixture-reader',JSON.stringify({version:1,preferences:{spread:s,flow:'paginated',semanticFlip:false,targets:{en:'en',es:'en'}}})),spread);
   await p.route('**/api/documents/*/notebook',r=>r.fulfill({json:{markdown:'',revision:null}}));
   await p.goto(base+'/?lang=es&case=book-spread-'+spread+'-'+Date.now());
   const ready=()=>p.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready' && qa.savedProgress()?.location);
   const toggle=async()=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await p.getByRole('button',{name:'展开阅读工具栏'}).click();await p.getByRole('group',{name:'阅读快捷开关'}).getByRole('button',{name:'笔记',exact:true}).click();};
   const sample=()=>p.evaluate(()=>{
    const box=document.querySelector('.epub-container').getBoundingClientRect();
    const f=Array.from(document.querySelectorAll('.epub-container iframe')).find(f=>f.contentDocument?.querySelector('p[id]')&&f.getBoundingClientRect().right>box.left&&f.getBoundingClientRect().left<box.right);
    if(!f)return null;const d=f.contentDocument,fr=f.getBoundingClientRect(),lines=[];
    for(const el of d.querySelectorAll('p[id]')){const r=d.createRange(),text=d.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode();if(!text?.length)continue;r.setStart(text,0);r.setEnd(text,1);for(const v of r.getClientRects()){const x=fr.left+v.left,y=fr.top+v.top;if(x>=box.left-2&&x<box.right-10&&y>=box.top-2&&y<box.bottom-5)lines.push({x,y,h:v.height,id:el.id});}}
    const right=lines.filter(l=>l.x>box.left+box.width*.44),left=lines.filter(l=>l.x<box.left+box.width*.33);
    return {width:box.width,height:box.height,left:left[0],right:right[0],wordHeight:left[0]?.h,location:qa.savedProgress()?.location};
   });
   await ready();let before=await sample();assert(before?.left&&!!before?.right===(spread!=='single'),'baseline column count',before);
   await toggle();await p.locator('#reader-notebook').waitFor();await ready();
   const grip=p.getByRole('separator',{name:'调整笔记宽度'});
   await grip.press('End');
   await p.waitForTimeout(900);await ready();
   const after=await sample();assert(after?.left&&!!after?.right===(spread!=='single'),'lost spread after notebook resize',{spread,before,after});
   if(spread!=='single'){
    const ratio=after.width/before.width;
    assert(Math.abs(after.height/before.height-ratio)<.045&&Math.abs(after.wordHeight/before.wordHeight-ratio)<.13,'not proportional',{before,after,ratio});
    assert(after.location===before.location,'saved location moved',{before,after});
   }
   await toggle();await p.waitForTimeout(450);await ready();const closed=await sample();
   assert(Math.abs(closed.width-before.width)<2 && closed.location===before.location,'did not restore original paper',{before,closed});
   result.push({spread,before,after,closed});
  }finally{await ctx.close();}
 }
 result.push(await runDeepNotebookSpreadQA(page,base));
 return result;
}

// Seed real saved progress mid-chapter; walk the toolbar, not qa.jump(), for the actual round trip.
export async function runDeepNotebookSpreadQA(page, base) {
 const origin=new URL(base);
 if(origin.protocol!=='http:' || origin.hostname!=='127.0.0.1')throw Error('Loopback fixture only');
 const ctx=await page.context().browser().newContext({viewport:{width:1450,height:820},reducedMotion:'reduce'}),p=await ctx.newPage();
 const id='deep-spread-'+Date.now(),url=origin.origin+'/?lang=es&case='+id;
 const api=origin.origin+'/api/documents/fixture-epub-'+id+'-es/reading';
 const btn=name=>p.getByRole('button',{name,exact:true}),drawer=p.getByRole('region',{name:'目录与书签'});
 const check=(condition,msg,data)=>{if(!condition)throw Error(msg+' '+JSON.stringify(data));};
 const ready=()=>p.waitForFunction(()=>document.querySelector('[data-reading-phase=ready]') && qa.savedProgress()?.location);
 const chrome=async()=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await btn('展开阅读工具栏').press('Enter');};
 const toggle=async()=>{await chrome();await btn('笔记').click();};
 const snapshot=()=>p.evaluate(()=>{
  const stage=document.querySelector('.epub-container').getBoundingClientRect(),center=stage.left+stage.width/2;
  const leaves=[[],[]];let clipped=null;
  for(const f of document.querySelectorAll('.epub-container iframe')){
   const d=f.contentDocument,fr=f.getBoundingClientRect();if(!d ||fr.right<=stage.left||fr.left>=stage.right)continue;
   for(const el of d.querySelectorAll('p[id^="p"], p#long')){
    const range=d.createRange();range.selectNodeContents(el);
    for(const r of range.getClientRects()){
     const l=fr.left+r.left,right=fr.left+r.right,t=fr.top+r.top,b=fr.top+r.bottom;
     if(right<=stage.left+2||l>=stage.right-2||t<stage.top-1||b>stage.bottom+1)continue;
     if(l<stage.left-2 || right>stage.right+2)clipped={id:el.id,left:l-stage.left,right:right-stage.right};
     const key=d.body.dataset.chapter+':'+el.id;
     const leaf=leaves[(l+right)/2<center?0:1];
     if(leaf.at(-1)!==key)leaf.push(key);
    }
   }
  }
  return {leaves,clipped,progress:qa.savedProgress()?.location,range:qa.locationRange(),width:stage.width};
 });
 const settled=async()=>{await ready();await p.waitForTimeout(500);await ready();return snapshot();};
 const expectDeep=async(name,src)=>{const s=await settled();check(s.leaves.every(leaf=>leaf.length) && s.leaves.flat().includes('qa-chapter-1:p32') && !s.clipped && s.progress===src,name,s);return s;};
 try{
  await p.addInitScript(()=>localStorage.setItem('deepreader-reading:fixture-reader',JSON.stringify({version:1,preferences:{spread:'double',flow:'paginated',semanticFlip:false}})));
  await p.route('**/api/documents/*/notebook',r=>r.fulfill({json:{markdown:'',revision:null}}));
  await p.goto(url);await ready();
  const target=await p.evaluate(()=>qa.canonicalWordCFI('Screen',32,'qa-chapter-1'));
  await p.goto(origin.origin+'/__qa_stats');
  const seeded=await ctx.request.patch(api,{data:{location:target,percentage:24}});check(seeded.ok(),'seed failed',seeded.status());
  await p.goto(url);await ready();const full=await expectDeep('deep reopen on full spread',target);
  await toggle();await p.locator('#reader-notebook').waitFor();await expectDeep('open notebook at deep CFI',target);
  const grip=p.getByRole('separator',{name:'调整笔记宽度'});await grip.press('End');const shrunk=await expectDeep('widest note preserves deep CFI',target);
  await chrome();await btn('下一页').click();const forward=await settled();
  check(forward.progress!==target && forward.leaves.every(leaf=>leaf.length) && !forward.clipped &&
    JSON.stringify(forward.leaves)!==JSON.stringify(shrunk.leaves),'next did not advance both leaves', {shrunk,forward});
  await chrome();await btn('上一页').click();const back=await settled();
  check(JSON.stringify(back.leaves)===JSON.stringify(shrunk.leaves) && !back.clipped,'previous did not return to the same two source leaves',{shrunk,back});
  const bookmark=await Promise.all([p.waitForResponse(r=>r.url()===api&&r.request().method()==='POST'),(async()=>{await chrome();await btn('更多阅读操作').click();await btn('添加书签').click();})()]).then(async([r])=>(await r.json()).item);
  const marker=bookmark.location.match(/\[(p\d+)\]/)?.[1];
  check(marker && back.leaves.flat().includes('qa-chapter-1:'+marker),'bookmark was not on the shrunken spread',{bookmark,back});
  await btn('关闭目录与书签').press('Enter');await chrome();await btn('下一页').click();await settled();await chrome();await btn('下一页').click();const away=await settled();
  check(!away.leaves.flat().includes('qa-chapter-1:'+marker),'book did not move away from bookmark',away);
  // Synchronize on the real periodic persistence write instead of re-opening the book at the bookmark.
  await p.waitForFunction(async({api,location})=>(await (await fetch(api)).json()).progress?.location===location,{api,location:away.progress});
  await p.reload();await ready();const reopened=await settled();
  check(!reopened.leaves.flat().includes('qa-chapter-1:'+marker),'re-open unexpectedly at bookmark',reopened);
  await chrome();await btn('打开目录与书签').click();
  await drawer.getByRole('button').filter({has:p.getByText(bookmark.text,{exact:true})}).click();await ready();
  const restored=await settled();check(restored.progress===bookmark.location && restored.leaves.flat().includes('qa-chapter-1:'+marker),'bookmark missed after re-open',restored);
  await toggle();await grip.waitFor();await grip.press('Home');const resized=await settled();
  check(resized.progress===bookmark.location && resized.leaves.every(leaf=>leaf.length) && !resized.clipped && resized.leaves.flat().includes('qa-chapter-1:'+marker),'resize lost bookmarked source',resized);
  const edgeVisible=(chapter,prefix)=>p.evaluate(({chapter,prefix})=>{
   const s=document.querySelector('.epub-container').getBoundingClientRect();
   return [...document.querySelectorAll('.epub-container iframe')].some(f=>{
    const d=f.contentDocument;if(d?.body.dataset.chapter!==chapter)return false;
    const el=[...d.querySelectorAll('p')].find(e=>e.textContent.startsWith(prefix));if(!el?.firstChild)return false;
    const r=d.createRange();r.setStart(el.firstChild,0);r.setEnd(el.firstChild,1);
    const c=r.getBoundingClientRect(),b=f.getBoundingClientRect();
    return c.width>0&&b.left+c.right>s.left&&b.left+c.left<s.right&&b.top+c.bottom>s.top&&b.top+c.top<s.bottom;
   });
  },{chapter,prefix});
  const ends=[];
  for(const [chapter,word,prefix,control] of [[1,'The','The message','上一页'],[3,'waited','She waited','下一页']]){
   if (chapter===3) {
    await chrome();await btn('打开目录与书签').click();await drawer.getByRole('button',{name:'qa-chapter-3',exact:true}).click();
    await p.waitForFunction(()=>qa.loadedChapterIds().includes('qa-chapter-3') && document.querySelector('[data-reading-phase=ready]'));
    await toggle();await grip.waitFor(); await grip.press('End');await settled();
   }
   const edge=await p.evaluate(({word,chapter})=>qa.canonicalWordCFI(word,0,'qa-chapter-'+chapter),{word,chapter});
   await p.evaluate(cfi=>qa.jump(cfi),edge);const at=await settled();
   check(await edgeVisible('qa-chapter-'+chapter,prefix),'expected physical book endpoint on screen',{chapter,edge,at});
   await chrome();await btn(control).click();const beyond=await settled();
   check(await edgeVisible('qa-chapter-'+chapter,prefix) && JSON.stringify(at.leaves)===JSON.stringify(beyond.leaves),'turned past physical book endpoint',{chapter,at,beyond});ends.push(chapter);
  }
  return {spread:'deep-double',target,bookmark:bookmark.location,previousAndNextMatch:true,reopened:true,startAndEnd:ends,full:full.leaves,shrunk:shrunk.leaves,forward:forward.leaves,restored:restored.leaves,resized:resized.leaves};
 }finally{await ctx.close();}
}
