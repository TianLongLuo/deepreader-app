/** Run in the standalone reader-streaming fixture only, never on personal books or a live account. */
export async function runBookExperienceQA(page,base='http://127.0.0.1:3047'){
 const u=new URL(base);if(u.hostname!=='127.0.0.1'||u.protocol!=='http:')throw Error('Loopback fixture only');
 const result=[];
 const check=(v,m)=>{if(!v)throw Error(m);};
 for(const phone of [false,true]){
  const ctx=await page.context().browser().newContext({viewport:phone?{width:390,height:844}:{width:1440,height:900},hasTouch:phone,isMobile:phone});
  const r=await ctx.newPage(),ready=()=>r.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready',null,{timeout:14000});
  const stats=()=>r.evaluate(()=>{const f=[...document.querySelectorAll('iframe')].find(f=>f.contentDocument?.querySelector('p'));const d=f.contentDocument,b=d.body,p=d.querySelector('p'),cs=d.defaultView.getComputedStyle(p);return {font:cs.fontFamily,size:cs.fontSize,column:parseFloat(d.defaultView.getComputedStyle(d.documentElement).columnWidth),frame:f.getBoundingClientRect().width,geometry:qa.geometry().visible,axis:qa.geometry().axis,location:qa.savedProgress()?.location,viewport:innerWidth,chrome:document.querySelector('[data-reader-toolbar]').dataset.readerToolbar};});
  const button=name=>r.getByRole('button',{name,exact:true});
  const appearance=async()=>{if(!await button('字体与版式').isVisible()||await r.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await button('展开阅读工具栏').click();if(!await r.getByLabel('正文字体',{exact:true}).isVisible())await button('字体与版式').click();};
  const interact=async(x,y)=>{if(phone)await r.touchscreen.tap(x,y);else await r.mouse.click(x,y);};
  let stage="initial";
  try{
   await r.goto(base+'/?lang=es&case=books-'+(phone?'phone':'desktop')+'-'+Date.now());await ready();const before=await stats();check(/serif/i.test(before.font)&&before.chrome==='hidden','initial paper/chrome');
   stage='chrome';
   await appearance();const shown=await stats();check(JSON.stringify(before.geometry)===JSON.stringify(shown.geometry)&&before.location===shown.location,'chrome pushed text or changed position');
   stage='font';
   await r.getByLabel('正文字体',{exact:true}).selectOption('system');await ready();check((await stats()).font.includes('system-ui'),'font did not apply');
   stage='width';
   await r.getByLabel('页宽',{exact:true}).selectOption('narrow');await ready();await r.getByLabel('分页布局',{exact:true}).selectOption('single');await ready();
   const single=await stats();check(single.location===before.location,'appearance changed saved anchor');if(!phone)check(single.geometry.right-single.geometry.left<=642,'single page width was not applied');
   stage='size';
   await button('增大字号').click();await ready();check((await stats()).size==='19px','type size');
   stage='paper';
   await button('夜间').click();check(await r.locator('[data-reader-paper-theme]').getAttribute('data-reader-paper-theme')==='dark','paper tone');
   stage='turn style';
   await r.getByLabel('翻页效果',{exact:true}).selectOption('none');await button('关闭字体与版式').click();
   stage='next page';
   await button('下一页').click();await r.waitForFunction(cfi=>qa.savedProgress()?.location!==cfi,before.location,{timeout:6500});const next=(await stats()).location;
   stage='flow';
   await appearance();await r.getByLabel('阅读方式',{exact:true}).selectOption('vertical');await ready();const vertical=await stats();
   check(vertical.axis==='vertical'&&vertical.location===next,'switch to scroll lost the reading anchor');
   check(await r.locator('[data-reader-page-edge]').count()===0&&!await r.getByLabel('翻页效果',{exact:true}).count(),'unavailable controls in scroll mode');
   await button('关闭字体与版式').click();
   stage='locate blank';
   const blank=await r.evaluate(()=>{
    const v=qa.geometry().visible;
    for(let y=Math.max(110,v.top+20);y<v.bottom-40;y+=5)for(let x=v.left+12;x<v.right-12;x+=19){
     const f=document.elementFromPoint(x,y);if(f?.tagName!=='IFRAME')continue;const b=f.getBoundingClientRect(),d=f.contentDocument,t=d.elementFromPoint(x-b.left,y-b.top);
     if(t&&['html','body','section','div'].includes(t.tagName.toLowerCase()))return {x,y};
    }return null;
   });check(blank,'no blank region in fixture');
   // Always start closed, then test actual pointer/touch inside iframe.
   await r.evaluate(()=>window.dispatchEvent(new CustomEvent('deepreader:reading-controls',{detail:'hide'})));
   stage='tap blank to open';
   await interact(blank.x,blank.y);await r.waitForFunction(()=>document.querySelector('[data-reader-toolbar]').dataset.readerToolbar==='visible',null,{timeout:6500});
   stage='tap blank to close';
   await interact(blank.x,blank.y);await r.waitForFunction(()=>document.querySelector('[data-reader-toolbar]').dataset.readerToolbar==='hidden',null,{timeout:6500});
   stage='reload';
   await r.reload();await ready();const reopened=await stats();
   check(reopened.axis==='vertical'&&reopened.font.includes('system-ui')&&reopened.size==='19px','saved preferences');
   result.push({device:phone?'phone':'desktop',chromeNoShift:true,sourceAnchorKept:true,blankToggles:true,fontAndModePersist:true,singleWidth:single.geometry.right-single.geometry.left});
  }catch(err){throw new Error((phone?'phone':'desktop')+' '+stage+': '+err.message+' '+JSON.stringify(await stats()));}finally{await ctx.close();}
 }
 return result;
}
