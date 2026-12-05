// A real EPUB with direct body text, relative-sized siblings and no synthetic wrapper around the text.
import {createRequire} from 'node:module';
const JSZip=createRequire(import.meta.url)('jszip');
export async function runUnwrappedSpreadQA(page,base){
 const url=new URL(base);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1')throw Error('Use the loopback EPUB fixture');
 const ctx=await page.context().browser().newContext({viewport:{width:1450,height:820},reducedMotion:'reduce'}),p=await ctx.newPage();
 try{
  await p.addInitScript(()=>localStorage.setItem('deepreader-reading:fixture-reader',JSON.stringify({version:1,preferences:{spread:'double',flow:'paginated',semanticFlip:false,targets:{en:'en',es:'en'}}})));
  await p.route('**/raw',async route=>{
   const zip=await JSZip.loadAsync(await (await route.fetch()).body());
   const key='OEBPS/c1.xhtml',source=await zip.file(key).async('text');
   zip.file(key,source.replace('<p id="short-words">','Unwrapped source passage. <div id="relative" style="font-size:1.5em">Relative heading</div><p id="short-words">'));
   await route.fulfill({contentType:'application/epub+zip',body:await zip.generateAsync({type:'nodebuffer'})});
  });
  await p.route('**/notebook',r=>r.fulfill({json:{markdown:'',revision:null}}));
  await p.goto(url.origin+'/?lang=es&case=bare-prose-'+Date.now());
  const ready=()=>p.waitForFunction(()=>document.querySelector('[data-reading-phase=ready]')&&qa.savedProgress()?.location);
  const btn=name=>p.getByRole('button',{name,exact:true});
  const notebook=async()=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await btn('展开阅读工具栏').press('Enter');await btn('笔记').click();};
  const sample=()=>p.evaluate(()=>{
   const d=[...document.querySelectorAll('.epub-container iframe')].map(f=>f.contentDocument).find(d=>d?.getElementById('relative'));
   const raw=[...d.body.childNodes].find(n=>n.nodeType===3&&n.textContent.includes('Unwrapped source')),heading=d.getElementById('relative'),para=d.querySelector('#short-words');
   if(!raw)throw Error('A source body node was removed or wrapped');
   const h=n=>{const r=d.createRange();r.setStart(n,0);r.setEnd(n,3);return r.getBoundingClientRect().height;};
   return {raw:h(raw),heading:h(heading.firstChild),para:h(para.firstChild),scale:Number(d.documentElement.style.getPropertyValue('--book-content-scale')||1),
    cfi:qa.canonicalWordCFI('Unwrapped',0,'qa-chapter-1'),styles:[heading.getAttribute('style'),para.getAttribute('style')],progress:qa.savedProgress().location};
  });
  const settled=async()=>{await ready();await p.waitForTimeout(450);await ready();return sample();};
  const before=await settled(),check=(ok,name,details)=>{if(!ok)throw Error(name+' '+JSON.stringify(details));};
  const verify=(s,name,baseline=before)=>{check(s.cfi===before.cfi&&!!s.cfi&&s.progress===before.progress,'source CFI changed',{before,s});
   for(const key of ['raw','heading','para'])check(Math.abs(s[key]-baseline[key]*s.scale)<=2,name+' '+key,{s,baseline});};
  await notebook();let shrunk=await settled();check(shrunk.scale<.9,'no shrink',shrunk);verify(shrunk,'normal split');
  await p.getByRole('separator',{name:'调整笔记宽度'}).press('End');const widest=await settled();verify(widest,'widest notebook');
  await p.setViewportSize({width:390,height:820});const mobile=await settled();check(mobile.scale===1,'mobile must restore natural size',mobile);verify(mobile,'mobile');
  await p.setViewportSize({width:1450,height:820});verify(await settled(),'back on desktop');
  await notebook();const closed=await settled();verify(closed,'close');check(closed.scale===1 && JSON.stringify(closed.styles)===JSON.stringify(before.styles),'author styles changed',{before,closed});
  // A reader can change type while the note and its proportional paper remain open.
  await notebook();await p.getByRole('separator',{name:'调整笔记宽度'}).press('Home');await settled();
  if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await btn('展开阅读工具栏').click();
  await btn('字体与版式').click();
  for(let i=0;i<5;i++)await btn('增大字号').click();
  await btn('关闭字体与版式').click();const largerSplit=await settled();await notebook();const larger=await settled();
  check(larger.raw>before.raw+2&&larger.heading>before.heading+2,'type change did not apply',{before,larger});
  verify(largerSplit,'larger type',larger);
  return {before,shrunk,widest,mobile,closed,largerSplit,larger};
 }finally{await ctx.close();}
}
