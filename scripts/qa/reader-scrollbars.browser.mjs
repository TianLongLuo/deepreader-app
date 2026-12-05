/** Chromium/real epub.js stage, only synthetic loopback books. */
export async function runReaderScrollbarQA(page,base='http://127.0.0.1:3018'){
  const origin=new URL(base);if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1')throw Error('Loopback fixture only');
  const out=[];
  for(const width of [1280,390]){
    const ctx=await page.context().browser().newContext({viewport:{width,height:700}}),p=await ctx.newPage();
    try{
      await ctx.addInitScript(()=>{if(window.top!==window)return;localStorage.setItem('deepreader-reading:fixture-reader',JSON.stringify({version:1,preferences:{flow:new URL(location.href).searchParams.get('flow')||'vertical',semanticFlip:false,targets:{en:'en',es:'es'}}}));});
      const ready=()=>p.waitForSelector('[data-reading-phase="ready"]',{timeout:12000});
      const styles=el=>{const s=getComputedStyle(el);return {width:s.scrollbarWidth,webkit:getComputedStyle(el,'::-webkit-scrollbar').display,gutter:s.scrollbarGutter,
        reserved:el.offsetWidth-el.clientWidth-(parseFloat(s.borderLeftWidth)||0)-(parseFloat(s.borderRightWidth)||0),overflow:s.overflowY};};
      const assert=(ok,msg,v)=>{if(!ok)throw Error(msg+' '+JSON.stringify(v));};
      const check=async(selector,scroll)=>{
        const node=p.locator(selector),s=await node.evaluate(styles);
        assert(s.width==='none'&&s.webkit==='none'&&s.reserved===0&&s.gutter==='auto'&&['auto','scroll'].includes(s.overflow),'Wrong scroll owner or gutter',s);
        const pt=await node.boundingBox(),before=await node.evaluate(el=>el.scrollTop);
        await p.mouse.move(pt.x+pt.width/2,pt.y+pt.height/2);await p.mouse.wheel(0,scroll);
        await p.waitForFunction(({selector,before})=>document.querySelector(selector).scrollTop>before+35,{selector,before},{timeout:4500});
        return s;
      };
      const key='hiddenbar-'+width+'-'+Date.now(),url=origin.origin+'/?case='+key;
      await p.goto(url+'&lang=es');await ready();await p.waitForFunction(()=>window.qa?.savedProgress?.()?.location,null,{timeout:8000});
      const before=await p.evaluate(()=>qa.savedProgress().location);
      const stage='[data-book-paper][data-paper-flow="vertical"] .epub-container';
      const epub=await check(stage,445);
      await p.waitForFunction(before=>qa.savedProgress().location!==before,before,{timeout:6000});
      const y=await p.locator(stage).evaluate(el=>el.scrollTop);
      // Send a genuine keyboard next-screen from the visible chapter, without making
      // the browser scroll a previously focused offscreen EPUB element into view.
      await p.evaluate(()=>{const frame=document.elementFromPoint(innerWidth/2,innerHeight/2);const d=frame?.contentDocument;if(!d)throw Error('No visible chapter');d.body.tabIndex=-1;d.body.focus({preventScroll:true});});
      await p.keyboard.press('ArrowRight');await p.waitForFunction(y=>document.querySelector('.epub-container').scrollTop>y+80,y,{timeout:3500});
      await p.goto(url+'-pages&flow=paginated');await ready();const paged=await p.locator('[data-book-paper][data-paper-flow="paginated"] .epub-container').evaluate(styles);
      assert(paged.width!=='none','Leaked to paginated EPUB',paged);
      await p.goto(url+'&kind=pdf');await ready();const pdf=await check('[data-pdf-text-scroll]',330);
      out.push({width,epub,pdf,paginatedWidth:paged.width,keyboardAndCfi:true});
    }finally{await ctx.close();}
  }return out;
}
