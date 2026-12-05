/** Synthetic book + deterministic notebook endpoint, no account or model call. The persistence
 * and ZIP routes are independently tested against SQLite in book-notebook-api.test.ts. */
export async function runNotebookQA(page,base='http://127.0.0.1:3067'){
 if(new URL(base).hostname!=='127.0.0.1')throw Error('loopback only');
 const results=[];
 for(const width of [1440,900,390]){
  const ctx=await page.context().browser().newContext({viewport:{width,height:820},isMobile:width<500,hasTouch:width<500});
  const p=await ctx.newPage();
  // One account already has old, rich Markdown. A plain editor must never reserialize it on open.
  const original=width===900?'## 原有摘要\n\n- [ ] volver\n> _una cita_\n\n经费  ·  €5':'';
  let book={markdown:original,revision:original?'older':null},writes=0;
  try{
   await p.route('**/api/documents/*/notebook',async r=>{
    if(r.request().method()==='PUT'){const v=r.request().postDataJSON();if(v.revision!==book.revision)return r.fulfill({status:409,json:{error:'conflict',current:book}});book={markdown:v.markdown,revision:'n'+(++writes)};}
    return r.fulfill({json:book});
   });
   const check=(v,msg)=>{if(!v)throw Error(width+': '+msg);};
   const btn=(name)=>p.getByRole('button',{name,exact:true});
   const ready=()=>p.waitForFunction(()=>document.querySelector('[data-reading-phase]')?.dataset.readingPhase==='ready'&&window.qa?.savedProgress()?.location);
   const chrome=async()=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await btn('展开阅读工具栏').click();};
   const toggle=async()=>{await chrome();await p.getByRole('group',{name:'阅读快捷开关'}).getByRole('button',{name:'笔记',exact:true}).click();};
   await p.goto(base+'/?lang=es&case=notebook-'+width+'-'+Date.now());await ready();await chrome();
   const anchor=await p.evaluate(()=>qa.savedProgress()?.location);await toggle();
   const pane=p.locator('#reader-notebook'),field=pane.getByRole('textbox',{name:'笔记正文',exact:true});
   await field.waitFor({timeout:3000});check(await field.isEditable() && await pane.getByRole('textbox').count()===1,'expected one editable surface');
   for(const label of ['块编辑','Markdown 源码','写第一段笔记','插入笔记块'])check(!(await pane.getByRole('button',{name:label,exact:true}).count()),'unexpected editor chrome: '+label);
   check(await field.inputValue()===original && writes===0,'opened note modified its content');
   const geometries=await p.evaluate(()=>{const box=sel=>{const r=document.querySelector(sel).getBoundingClientRect();return [r.x,r.y,r.right,r.bottom]};return {paper:box('[data-reading-body]'),note:box('#reader-notebook'),noteToggle:box('[aria-controls="reader-notebook"]')};});
   check(width<800?geometries.note[1]>180:geometries.paper[2]<=geometries.note[0]+1,'note placement '+JSON.stringify(geometries));
   check(geometries.noteToggle[0]>=0&&geometries.noteToggle[2]<=width,'notebook control outside window');
   // Exercise the native textarea's default paste path without touching the host clipboard:
   // dispatch paste with a synthetic text/plain payload, and insert it only if the editor
   // did not intercept the event (untrusted events do not execute the browser default).
   await field.click();await field.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
   if(original)await field.press('Enter');
   await p.keyboard.type('Viaje al mar');await field.press('Enter');
   const pasted='# día 2\n- [ ] Viajar\n\n> 海边；  dos espacios.';
   const accepted=await field.evaluate((el,text)=>{const data=new DataTransfer();data.setData('text/plain',text);return el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));},pasted);
   if(accepted)await p.keyboard.insertText(pasted);
   const expected=(original?original+'\n':'')+'Viaje al mar\n'+pasted;
   check(await field.inputValue()===expected,'multiline input or paste was altered');
   await p.getByRole('status').filter({hasText:'已同步'}).waitFor();
   check(book.markdown===expected && writes>0,'autosave changed text');
   await field.press('Control+s');await btn('关闭书籍笔记').click();await ready();await p.waitForFunction(a=>qa.savedProgress()?.location===a,anchor,{timeout:7000});
   await p.reload();await ready();await toggle();await field.waitFor();check(await field.inputValue()===expected,'reloaded note differs from original plain text');
   results.push({width,layout:width<800?'sheet':'right-pane',directEdit:true,pastedMultiline:true,oldMarkdown:!!original,savedAfterReload:true,originalAnchor:true,writes});
  }finally{await ctx.close();}
 }
 return results;
}
