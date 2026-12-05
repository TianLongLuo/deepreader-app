/** Real Chromium/EPUB, with only a synthetic book and a loopback notebook endpoint.
 * Run against scripts/qa/reader-streaming.mjs. Exercise the actual pointer path into an iframe. */
export async function runNotebookWidthQA(page, base='http://127.0.0.1:3091') {
  const origin=new URL(base);
  if(origin.protocol!=='http:' || origin.hostname!=='127.0.0.1') throw Error('Loopback only');
  const ctx=await page.context().browser().newContext({viewport:{width:1440,height:820}});
  const p=await ctx.newPage(), results={};
  let book={markdown:'',revision:null},saves=0,rawLoads=0;
  const check=(condition,msg,details)=>{if(!condition)throw Error(msg+' '+JSON.stringify(details));};
  const ready=()=>p.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready'&&window.qa?.savedProgress?.()?.location,null,{timeout:16000});
  const btn=name=>p.getByRole('button',{name,exact:true});
  const quick=async(name)=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await btn('展开阅读工具栏').click();await p.getByRole('group',{name:'阅读快捷开关'}).getByRole('button',{name,exact:true}).click();};
  const toggle=()=>quick('笔记');
  const grip=p.getByRole('separator',{name:'调整笔记宽度'}), note=p.locator('#reader-notebook');
  const width=async()=>Math.round((await note.boundingBox()).width);
  const point=async()=>{const b=await grip.boundingBox();if(!b)throw Error('No desktop resize grip');return {x:b.x+b.width/2,y:b.y+b.height/2};};
  const release=async(distance,cancel=false,inspect=null)=>{const c=await point();await p.mouse.move(c.x,c.y);await p.mouse.down();await p.mouse.move(c.x-distance,c.y,{steps:8});if(inspect)await inspect();if(cancel)await p.keyboard.press('Escape');await p.mouse.up();};
  const inView=()=>p.evaluate(()=>qa.visibleUnits().map(e=>/^Screen (\d+\.\d+)\./.exec(e.key)?.[1]).filter(Boolean));
  const waitWidth=value=>p.waitForFunction(w=>Math.abs(document.querySelector('#reader-notebook').getBoundingClientRect().width-w)<1.5,value,{timeout:2500});
  // Each visible line of each source paragraph must fit, including its last glyph.
  const assertNoClipping=async(mode)=>{
    const m=await p.evaluate(()=>{
      const stage=document.querySelector('.epub-container').getBoundingClientRect(),g=qa.geometry();
      let lines=0,clipped=null;
      for(const f of document.querySelectorAll('.epub-container iframe')){
        const fr=f.getBoundingClientRect(),d=f.contentDocument;
        if(!d || fr.bottom<=stage.top || fr.top>=stage.bottom)continue;
        for(const el of d.querySelectorAll('p[id^=p]')){
          const range=d.createRange();range.selectNodeContents(el);
          for(const r of range.getClientRects()){
            const x=fr.x+r.left,right=fr.x+r.right,y=fr.y+r.top;
            if(y<stage.top || y+r.height>stage.bottom || right<=stage.left+2 || x>=stage.right-2)continue;
            lines++;if(x<stage.left-2 || right>stage.right+2)clipped??={id:el.id,left:x-stage.left,right:right-stage.right};
          }
        }
      }
      return {lines,clipped,axis:g.axis,step:g.screenStep,width:stage.width};
    });check(m.lines>0&&!m.clipped,'clipped visible line: '+mode,m);return m;
  };
  try {
    p.on('request',r=>{if(new URL(r.url()).pathname.endsWith('/raw'))rawLoads++;});
    await p.route('**/api/documents/*/notebook',async r=>{
      if(r.request().method()==='PUT'){const data=r.request().postDataJSON();if(data.revision!==book.revision)return r.fulfill({status:409,json:{error:'fixture conflict',current:book}});book={markdown:data.markdown,revision:'r'+(++saves)};}await r.fulfill({json:book});
    });
    await p.addInitScript(()=>{if(window===window.top && !localStorage.getItem('deepreader-reading:fixture-reader'))localStorage.setItem('deepreader-reading:fixture-reader',JSON.stringify({version:1,preferences:{flow:'vertical',semanticFlip:false,targets:{en:'en',es:'en'}}}));});
    await p.goto(origin.origin+'/?lang=es&case=width-'+Date.now());await ready();await toggle();await p.getByRole('textbox',{name:'笔记正文',exact:true}).waitFor();await grip.waitFor({timeout:1600});await ready();
    await p.waitForFunction(()=>qa.geometry()?.axis==='vertical');
    // Place the cursor in a real draft first. Opening a pane can itself reflow the book;
    // verify a confirmed, deep location before testing the subsequent pointer resize.
    const draft=p.getByRole('textbox',{name:'笔记正文',exact:true}), markdown='# Notas\nLa lectura continúa.';
    await draft.fill(markdown);await draft.evaluate(el=>el.setSelectionRange(8,11));
    const targetScroll=()=>p.evaluate(()=>{const box=document.querySelector('.epub-container'),frame=Array.from(box.querySelectorAll('iframe')).find(f=>f.contentDocument?.getElementById('p32'));
      if(!frame)throw Error('Missing generated EPUB paragraph');const s=box.getBoundingClientRect(),r=frame.contentDocument.getElementById('p32').getBoundingClientRect();
      return {x:s.x+s.width/2,y:s.y+s.height/2,delta:frame.getBoundingClientRect().top+r.top-s.top-30};});
    const wheel=await targetScroll();await p.mouse.move(wheel.x,wheel.y);await p.mouse.wheel(0,Math.round(wheel.delta));
    await p.waitForFunction(()=>/\[p3[12]\]/.test(qa.savedProgress()?.location)&&qa.visibleUnits().some(v=>v.key.startsWith('Screen 1.32.')),null,{timeout:6500});
    const initial=await width(),initialLoads=rawLoads,old=await inView(),anchor=await p.evaluate(()=>qa.savedProgress().location);
    await release(168,false,async()=>{await waitWidth(initial+168);check(await p.locator('[data-notebook-resizing]').count()===1,'width did not change during drag');});
    const enlarged=initial+168;await waitWidth(enlarged);await ready();await p.waitForTimeout(500);
    const now=await inView(),afterAnchor=await p.evaluate(()=>qa.savedProgress().location);
    // The top source passage itself must remain visible, not just its chapter.
    check(old.includes('1.32') && now.includes(old[0]) && now.includes('1.32'),'current passage lost',{old,now,anchor,afterAnchor});
    check(rawLoads===initialLoads,'book downloaded again',{initialLoads,rawLoads});
    check(await draft.inputValue()===markdown,'lost note during resize');
    check(await draft.evaluate(el=>el.selectionStart===8&&el.selectionEnd===11),'lost note selection');
    const align=await p.evaluate(()=>({paper:document.querySelector('[data-study-layout]').getBoundingClientRect().right,note:document.querySelector('#reader-notebook').getBoundingClientRect().left}));
    check(Math.abs(align.paper-align.note)<=2,'notebook overlaps paper',align);
    await release(-50,true,()=>waitWidth(enlarged-50));await waitWidth(enlarged);check(!await p.locator('[data-notebook-resize-preview]').count(),'cancel left a pointer shield');
    await grip.press('ArrowRight');await waitWidth(enlarged-16);
    await grip.dblclick();await waitWidth(initial);
    await grip.press('Home');await waitWidth(Number(await grip.getAttribute('aria-valuemin')));
    await grip.press('End');const max=Number(await grip.getAttribute('aria-valuemax'));await waitWidth(max);check(max===1440-320,'resize should leave only the minimum readable paper width',{max});
    await grip.press('ArrowRight');const chosen=max-16;await waitWidth(chosen);
    await p.setViewportSize({width:900,height:820});await p.waitForFunction(()=>document.querySelector('#reader-notebook').getBoundingClientRect().width<=580);
    await p.waitForTimeout(450);await ready();results.verticalNarrow=await assertNoClipping('900px vertical');
    await p.setViewportSize({width:1440,height:820});await waitWidth(chosen);
    await btn('关闭书籍笔记').click();await toggle();await waitWidth(chosen);
    await p.reload();await ready();await toggle();await waitWidth(chosen);await draft.waitFor();
    check(await draft.inputValue()===markdown,'note lost after reopening');
    results.desktop={initial,enlarged,restored:chosen,passage:old[0],singleBookLoad:initialLoads===1,draftAndSelection:true,cancelAndKeys:true};
    await p.setViewportSize({width:390,height:820});await p.waitForFunction(()=>document.querySelector('#reader-notebook').getBoundingClientRect().width===innerWidth);
    check(!(await grip.isVisible()),'narrow sheet exposed mouse separator');const mobile=await note.boundingBox();check(mobile.y>150&&Math.abs(mobile.y+mobile.height-820)<=1,'sheet not at bottom',mobile);
    check(await draft.inputValue()===markdown,'responsive transition lost note');results.mobile={width:mobile.width,layout:'bottom sheet',draft:true};
    await p.setViewportSize({width:900,height:820});await grip.waitFor();await ready();await quick('垂直阅读');
    await p.waitForFunction(()=>qa.geometry()?.axis==='horizontal'&&document.querySelector('[data-reading-phase]').dataset.readingPhase==='ready');
    const target=await p.evaluate(()=>qa.canonicalWordCFI('Screen',32,'qa-chapter-1'));
    await p.evaluate(cfi=>qa.jump(cfi),target);await ready();await p.waitForFunction(()=>qa.visibleUnits().some(v=>v.key.startsWith('Screen 1.32.')));
    const beforePage=await inView(),loadsAtPage=rawLoads;
    await release(-140);await ready();await p.waitForTimeout(550);await ready();const paged=await inView();
    const keptCFI=await p.evaluate(()=>qa.savedProgress().location);check(paged.includes('1.32') && keptCFI===target,'pagination lost chosen passage',{beforePage,paged,target,keptCFI});
    await assertNoClipping('900px paginated / narrow notebook');await grip.press('End');await p.waitForTimeout(600);await ready();
    const m=await assertNoClipping('900px paginated / wide notebook');
    // Consecutive keyboard commits may land while epub.js still settles the preceding one.
    for(let i=0;i<5;i++)await grip.press('ArrowRight');
    await p.waitForTimeout(650);await ready();await assertNoClipping('after consecutive keyboard commits');
    check((await inView()).includes('1.32') && (await p.evaluate(()=>qa.savedProgress().location))===target,'rapid commits lost selected source');
    check(rawLoads===loadsAtPage,'EPUB refetched for a paginated drag');
    results.paginatedNarrow={...m,passage:'1.32'};
    return results;
  }finally{await ctx.close();}
}
