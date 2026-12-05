/** Trusted input into a synthetic EPUB iframe and text PDF. No real book, user or model. */
export async function runParagraphOptInQA(page,base='http://127.0.0.1:3097') {
  const url=new URL(base);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1')throw Error('Loopback only');
  const results=[];
  for(const kind of ['epub','pdf']){
    const ctx=await page.context().browser().newContext({viewport:{width:1400,height:870},reducedMotion:'reduce'});
    const p=await ctx.newPage();p.setDefaultTimeout(5000);let step='start';
    const calls={word:0,paragraph:0,flip:0};
    p.on('request',r=>{const u=new URL(r.url()).pathname;if(u==='/api/dictionary')calls.word++;if(u==='/api/explain-text'||u.endsWith('/explain'))calls.paragraph++;if(u==='/api/semantic-flip')calls.flip++;});
    const check=(v,msg,data)=>{if(!v)throw Error(msg+' '+JSON.stringify(data));};
    const btn=name=>p.getByRole('button',{name,exact:true}),paragraph=p.getByRole('region',{name:'段落结构与语法'}),lookup=p.getByRole('region',{name:'语境查词 · 阅读工具'});
    const body=()=>kind==='epub'?p.frameLocator('iframe').first().locator('#short-words'):p.locator('[data-pdf-selection-key]').first();
    const ready=async()=>{await p.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready');await body().waitFor();};
    const aa=async()=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')!=='visible')await btn('展开阅读工具栏').press('Enter');const a=btn('字体与版式');if(await a.getAttribute('aria-expanded')!=='true')await a.click();};
    const option=()=>p.getByLabel('整段分析',{exact:true});
    const set=async(name,on)=>{await aa();const item=p.getByLabel(name,{exact:true});await item.setChecked(on);await btn('关闭字体与版式').click();};
    const getPoints=()=>body().evaluate(el=>{
      const d=el.ownerDocument,f=d.defaultView.frameElement?.getBoundingClientRect(),dx=f?.left||0,dy=f?.top||0,b=el.getClientRects()[0];
      const w=d.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;
      while(n=w.nextNode()){
        const m=/\b(?:message|waited)\b/.exec(n.textContent||'');if(!m)continue;
        const rr=(a,z)=>{const r=d.createRange();r.setStart(n,a);r.setEnd(n,z);return r.getBoundingClientRect();},r=rr(m.index,m.index+m[0].length);
        const first=rr(0,1),third=rr(m.index+m[0].length-1,m.index+m[0].length);
        return {edge:{x:b.left+dx+1,y:b.top+dy+1},word:{x:r.left+dx+r.width/2,y:r.top+dy+r.height/2},begin:{x:first.left+dx+.2,y:first.top+dy+first.height/2},end:{x:third.right+dx-.2,y:third.top+dy+third.height/2}};
      }throw Error('No fixture words');
    });
    const move=async pos=>p.mouse.move(pos.x,pos.y),click=async pos=>p.mouse.click(pos.x,pos.y);
    const ink=()=>body().evaluate(el=>{const win=el.ownerDocument.defaultView,style=win.getComputedStyle(el),pseudo=win.getComputedStyle(el,'::before');return {background:style.backgroundColor,shadow:style.boxShadow,tip:el.title,tab:el.tabIndex,hover:el.dataset.readerHovered,active:el.dataset.readerActive,
      painted:!['rgba(0, 0, 0, 0)','transparent'].includes(style.backgroundColor)||!['none','rgba(0, 0, 0, 0) 0px 0px 0px 0px'].includes(style.boxShadow),
      marker:pseudo.content!=='none'&&pseudo.content!=='normal'&&Number(pseudo.opacity)>0};});
    const hover=async()=>{const {word}=await getPoints();await p.mouse.move(2,860);await move(word);await p.waitForTimeout(195);return ink();};
    const quiet=async()=>{const v=await hover();check(!v.painted&&!v.marker&&v.hover!=='true'&&v.active!=='true'&&!v.tip.includes('分析整段'),'unexpected paragraph affordance',v);};
    const noParagraph=async()=>{await p.waitForTimeout(120);check(!await paragraph.isVisible()&&!calls.paragraph,'automatic paragraph explanation',{calls});};
    try{
      await p.goto(url.origin+'/?lang=en&kind='+kind+'&case=paragraph-'+Date.now());await ready();
      step='default hover and edge';await quiet();check(kind!=='pdf'||!await btn('分析本段结构与语法').count(),'PDF reveals disabled paragraph button');await click((await getPoints()).edge);await noParagraph();
      // Send a genuine Enter from the reading surface; also verify disabled paragraphs are not keyboard shortcuts.
      check((await ink()).tab<0,'unexpected paragraph tab stop',await ink());await p.keyboard.press('Enter');await noParagraph();
      step='default native selection';const pt=await getPoints();
      // CDP buttons=1 AND button=left on moves models native selection and avoids Playwright's Chromium drag-interception path in a book iframe.
      const dev=await ctx.newCDPSession(p);
      const mouse=(type,x,y,buttons)=>dev.send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'&&!buttons?'none':'left',buttons,clickCount:1});
      await mouse('mouseMoved',pt.begin.x+3,pt.begin.y,0);await mouse('mousePressed',pt.begin.x+3,pt.begin.y,1);
      for(let j=1;j<=8;j++)await mouse('mouseMoved',pt.begin.x+3+(pt.end.x-pt.begin.x-3)*j/8,pt.end.y,1);
      await mouse('mouseReleased',pt.end.x,pt.end.y,0);await dev.detach();await noParagraph();
      const text=await body().evaluate(el=>el.ownerDocument.getSelection()?.toString());check(text&&text.trim().includes(' '),'multiword selection was cleared',text);
      await body().evaluate(el=>el.ownerDocument.getSelection().removeAllRanges());
      step='default word lookup';await click((await getPoints()).word);await lookup.waitFor();check(calls.word>0,'lookup did not request dictionary',calls);await btn('关闭学习面板').click();
      step='Aa enable';await aa();check(!await option().isChecked(),'fresh profile not off');await option().check();await btn('关闭字体与版式').click();
      step='enabled affordance and click';let v=await hover();check(v.painted||v.marker,'paragraph affordance missing when enabled',v);if(kind==='epub'){const a=(await getPoints()).edge;await click({x:a.x-7,y:a.y+12});}else await btn('分析本段结构与语法').first().click();await paragraph.waitFor();
      step='disable visible paragraph';const live=await body().elementHandle();
      await btn('固定浮窗').click();await set('整段分析',false);await paragraph.waitFor({state:'hidden'});await quiet();
      check(await live.evaluate(el=>el.isConnected),'analysis toggle reloaded the existing reading page');await live.dispose();
      step='reload opt-in';await set('整段分析',true);await p.reload();await ready();await aa();check(await option().isChecked(),'opt-in not remembered');await btn('关闭字体与版式').click();
      step='enabled keyboard';await body().focus();await p.keyboard.press('Enter');await paragraph.waitFor();await btn('关闭学习面板').click();
      step='flip priority';await set('语义翻牌',true);await quiet();const count=calls.paragraph;await click((await getPoints()).edge);await p.keyboard.press('Enter');check(!await paragraph.isVisible(),'flip opened a paragraph panel');await click((await getPoints()).word);
      await p.waitForFunction(()=>[document,...Array.from(document.querySelectorAll('iframe'),f=>f.contentDocument).filter(Boolean)].some(d=>d.querySelector('[data-semantic-replacement]')));
      check(calls.flip>0&&count===calls.paragraph&&!await lookup.isVisible(),'flip launched a lookup/paragraph',calls);
      step='restore prior opt-in';await set('语义翻牌',false);v=await hover();check(v.painted||v.marker,'flip destroyed previous opt-in',v);
      await set('整段分析',false);await p.reload();await ready();await aa();check(!await option().isChecked(),'disable not remembered');await btn('关闭字体与版式').click();await quiet();
      results.push({kind,defaultOff:true,ordinaryLookup:true,nativeSelection:true,keyboardAndEdge:true,persistedBothWays:true,flipTakesPriority:true});
    }catch(e){throw Error(kind+' '+step+': '+e.message);}finally{await ctx.close();}
  }return results;
}
