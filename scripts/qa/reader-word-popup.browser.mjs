/** Run against scripts/qa/reader-streaming.mjs only. No real books or AI calls. */
export async function runWordPopupQA(page,base='http://127.0.0.1:3132') {
 const url=new URL(base);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1')throw Error('Synthetic loopback fixture required');
 const results=[];
 for(const [width,height] of [[1400,870],[390,740]])for(const [kind,flow] of [['epub','paginated'],['epub','vertical'],['pdf','vertical']]){
  const touch=width<500,ctx=await page.context().browser().newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,reducedMotion:'reduce'}),p=await ctx.newPage();
  const panel=p.locator('[data-study-panel]'),button=name=>p.getByRole('button',{name,exact:true});
  const check=(condition,msg,value)=>{if(!condition)throw Error(msg+' '+JSON.stringify(value));};
  try{
   await p.goto(url.origin+'/?kind='+kind+'&lang=en&case=popup-'+Date.now());
   const ready=()=>p.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');
   await ready();
   if(kind==='epub'&&flow==='vertical'){
    await button('展开阅读工具栏').click();await button('字体与版式').click();await p.getByLabel('阅读方式').selectOption('vertical');await ready();await button('关闭字体与版式').click();
   }
   if(flow==='vertical'){
    const wheelAt=await p.locator('[data-reading-body]').boundingBox();
    await p.mouse.move(wheelAt.x+wheelAt.width/2,wheelAt.y+wheelAt.height/2);await p.mouse.wheel(0,340);
    await p.waitForFunction(()=>Array.from(document.querySelectorAll('[data-pdf-text-scroll],.epub-container')).some(e=>e.scrollTop>60));
    await p.waitForTimeout(260); // Continuous EPUB pagination settles after the trusted wheel.
   }
   // Find an actual visible word, excluding margins, iframe clips and words hidden by a popup.
   const near=(x,y,exclude='')=>p.evaluate(({kind,x,y,exclude})=>{
    let best=null,score=Infinity;
    const docs=kind==='epub'?Array.from(document.querySelectorAll('iframe')).map(f=>f.contentDocument).filter(Boolean):[document];
    for(const d of docs){
     const frame=d.defaultView.frameElement,fb=frame?.getBoundingClientRect(),sx=frame?fb.width/frame.offsetWidth:1,sy=frame?fb.height/frame.offsetHeight:1;
     const ox=fb?.left||0,oy=fb?.top||0;
     for(const block of d.querySelectorAll(kind==='epub'?'p':'[data-pdf-selection-key]')){
      const visible=Array.from(block.getClientRects()).some(r=>ox+r.right*sx>14&&ox+r.left*sx<innerWidth-14&&oy+r.bottom*sy>18&&oy+r.top*sy<innerHeight-18);if(!visible)continue;
      const walk=d.createTreeWalker(block,NodeFilter.SHOW_TEXT);
      for(let node;(node=walk.nextNode());)for(const m of node.data.matchAll(/\b[a-zA-Z]{3,}\b/g)){
       if(m[0].toLowerCase()===exclude.toLowerCase())continue;
       const range=d.createRange();range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);
       for(const r of range.getClientRects()){
        const u=r.left+r.width/2,v=r.top+r.height/2,cx=ox+u*sx,cy=oy+v*sy,dist=Math.abs(cx-x)+2*Math.abs(cy-y);
        if(!r.width||cx<12||cx>innerWidth-12||cy<18||cy>innerHeight-18||dist>=score)continue;
        if(frame&&document.elementFromPoint(cx,cy)!==frame)continue;
        if(!block.contains(d.elementFromPoint(u,v)))continue;
        score=dist;best={word:m[0],x:cx,y:cy,left:ox+r.left*sx,right:ox+r.right*sx,top:oy+r.top*sy,bottom:oy+r.bottom*sy};
       }
      }
     }
    }
    if(!best)throw Error('No unobscured fixture word');return best;
   },{kind,x,y,exclude});
   const open=async word=>{
    if(touch)await p.touchscreen.tap(word.x,word.y);else await p.mouse.click(word.x,word.y);
    await p.waitForFunction(w=>document.querySelector('[data-study-panel] h2')?.textContent.trim().toLowerCase()===w.toLowerCase(),word.word,{timeout:5000});
    await panel.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
    return await panel.boundingBox();
   };
   const audit=(word,box,where)=>{
    const v={word,box,where},right=box.x+box.width,bottom=box.y+box.height;
    check(box.x>=-1&&box.y>=-1&&right<=width+1&&bottom<=height+1,'popup outside viewport',v);
    const gap=where==='below'?box.y-word.bottom:word.top-bottom;
    check(gap>=4&&gap<=24,'popup not close to word on expected side',v);
    check(box.x<=word.right+16&&right>=word.left-16,'popup horizontally separated from word',v);
    return Math.round(gap);
   };
   const upper=await near(width*.40,height*.17),a=await open(upper);
   const lower=await near(width*.93,height*.91,upper.word);
   check(lower.top>height*.70,'no bottom-edge sample',{upper,lower});
   const firstGap=audit(upper,a,'below'),b=await open(lower),secondGap=audit(lower,b,'above');
   await button('固定浮窗').click();const pinned=await panel.boundingBox(),third=await near(width*.14,height*.16,lower.word),c=await open(third);
   check(['x','y','width','height'].every(k=>Math.abs(pinned[k]-c[k])<=2),'pinned lookup moved',{pinned,c});
   await button('取消固定').click();await button('关闭学习面板').click();
   results.push({kind,flow,width,firstGap,secondGap,pinned:true,samePanelUpdates:true,scrolled:flow==='vertical',touch});
  }catch(e){throw Error([kind,flow,width].join('/')+': '+e.message);}finally{await ctx.close();}
 }
 return results;
}
