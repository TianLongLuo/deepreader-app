/** Synthetic book + deterministic notebook endpoint, no account or model call. The persistence
 * and ZIP routes are independently tested against SQLite in book-notebook-api.test.ts. */
export async function runNotebookQA(page,base='http://127.0.0.1:3067'){
 if(new URL(base).hostname!=='127.0.0.1')throw Error('loopback only');
 const results=[];
 for(const width of [1440,900,390]){
  const ctx=await page.context().browser().newContext({viewport:{width,height:820},isMobile:width<500,hasTouch:width<500});
  const p=await ctx.newPage();let book={markdown:'',revision:null},writes=0;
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
   const anchor=await p.evaluate(()=>qa.savedProgress()?.location);await toggle();await btn('写第一段笔记').waitFor();
   const geometries=await p.evaluate(()=>{const box=sel=>{const r=document.querySelector(sel).getBoundingClientRect();return [r.x,r.y,r.right,r.bottom]};return {paper:box('[data-reading-body]'),note:box('#reader-notebook'),noteToggle:box('[aria-controls="reader-notebook"]')};});
   check(width<800?geometries.note[1]>180:geometries.paper[2]<=geometries.note[0]+1,'note placement '+JSON.stringify(geometries));
   check(geometries.noteToggle[0]>=0&&geometries.noteToggle[2]<=width,'notebook control outside window');
   await btn('写第一段笔记').click();let field=p.getByRole('textbox',{name:'编辑笔记块'});await field.fill('# Viaje');await field.press('End');await field.press('Enter');await field.fill('- [ ] Visitar el museo');await field.press('Escape');
   const tick=p.getByRole('checkbox',{name:'Visitar el museo'});await tick.check();await p.getByRole('status').filter({hasText:'已同步'}).waitFor();
   check(book.markdown==='# Viaje\n- [x] Visitar el museo','saved exact Markdown');
   await btn('Markdown 源码').click();const raw=p.getByRole('textbox',{name:'Markdown 源码'});await raw.fill(book.markdown+'\n> 海边');await raw.press('Control+s');await btn('关闭书籍笔记').click();await ready();await p.waitForFunction(a=>qa.savedProgress()?.location===a,anchor,{timeout:7000});
   await p.reload();await ready();await toggle();await p.getByRole('heading',{name:'Viaje'}).waitFor();check((await p.locator('#reader-notebook blockquote').innerText())==='海边','quote persisted across reopen');
   results.push({width,layout:width<800?'sheet':'right-pane',savedAfterReload:true,originalAnchor:true,writes});
  }finally{await ctx.close();}
 }
 return results;
}
