/** Synthetic loopback EPUB only. Test rendered paper pixels, not just the state of a theme button. */
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),sharp=require('sharp'),JSZip=require('jszip');
const colors={light:'252,252,250',sepia:'245,239,223',dark:'23,23,23'};
const inks={light:'36,36,36',sepia:'67,59,44',dark:'232,232,229'};
const labels={light:'日间',sepia:'暖纸',dark:'夜间'};
export async function runReaderThemeQA(page,base='http://127.0.0.1:4293',{screenshotDir}={}){
 const origin=new URL(base);if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1')throw Error('Synthetic loopback fixture required');
 const ctx=await page.context().browser().newContext({viewport:{width:1450,height:870},deviceScaleFactor:1,reducedMotion:'reduce'}),p=await ctx.newPage(),result=[];
 const ready=()=>p.waitForFunction(()=>document.querySelector('[data-reading-phase=ready]')&&window.qa?.savedProgress?.()?.location);
 const btn=name=>p.getByRole('button',{name,exact:true}),bar=async()=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await btn('展开阅读工具栏').click();};
 const appearance=async()=>{await bar();await btn('字体与版式').click();};
 const choose=async type=>{await appearance();await btn(labels[type]).click();await btn('关闭字体与版式').click();};
 const mostCommon=async(bytes,point)=>{
  const {data,info}=await sharp(bytes).extract({left:point.x-12,top:point.y-12,width:25,height:25}).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const counts=new Map();
  for(let i=0;i<data.length;i+=info.channels){const key=[data[i],data[i+1],data[i+2]].join(',');counts.set(key,(counts.get(key)??0)+1);}
  return [...counts].sort((a,b)=>b[1]-a[1])[0][0];
 };
 async function inspect(step,theme){
  await ready();
  const snap=await p.evaluate(()=>{
   const paper=document.querySelector('[data-book-paper]'),w=paper.getBoundingClientRect(),stage=paper.querySelector('.epub-container').getBoundingClientRect();
   const inside={x:Math.round(stage.left+stage.width*.38),y:Math.round(stage.top+stage.height*.61)};
   const outside={x:Math.round(w.left+Math.max(13,(stage.left-w.left)/2)),y:inside.y};
   const f=document.elementFromPoint(inside.x,inside.y);
   const edgeHit=document.elementFromPoint(outside.x,outside.y);
   if(f?.tagName!=='IFRAME'||(!paper.contains(edgeHit)&&!edgeHit?.closest('[data-reader-page-edge]')))throw Error('Paper sample hidden by another control '+JSON.stringify({inside,outside,frameHit:f?.outerHTML.slice(0,230),outerHit:document.elementFromPoint(outside.x,outside.y)?.outerHTML.slice(0,220),paper:[w.x,w.y,w.width,w.height],stage:[stage.x,stage.y,stage.width,stage.height]}));
   const d=f.contentDocument,win=f.contentWindow,body=d.body,prose=d.querySelector('p');
   const root=document.querySelector('[data-book-notebook-open]'),reading=document.querySelector('[data-reading-body]').getBoundingClientRect();
   let band=null;
   // The letterbox is outside the scaled paper, so the left gutter alone cannot detect a gray band.
   for(const [a,b] of [[w.bottom,reading.bottom],[reading.top,w.top]]){
    if(b-a<32)continue;
    for(const ratio of [.35,.6,.2]){
     const pt={x:Math.round(reading.left+reading.width*ratio),y:Math.round((a+b)/2)};
     const hit=document.elementFromPoint(pt.x,pt.y);
     if(hit&&root.contains(hit)&&!paper.contains(hit)&&!hit.closest('button,a,[data-reader-chrome],#reader-notebook,[data-study-panel]')){band=pt;break;}
    }
    if(band)break;
   }
   return {inside,outside,band,rootPaper:getComputedStyle(root).backgroundColor,chapter:body.dataset.chapter,themeClass:body.className,body:win.getComputedStyle(body).backgroundColor,
    ink:win.getComputedStyle(prose).color,styles:[...d.querySelectorAll('style[id]')].map(s=>s.id),
    notebook:!!document.querySelector('#reader-notebook'),flow:qa.geometry()?.axis,location:qa.savedProgress()?.location};
  });
  const image=await p.screenshot(screenshotDir?{path:screenshotDir+'/theme-'+step+'.png'}:{});
  const inner=await mostCommon(image,snap.inside),outer=await mostCommon(image,snap.outside);
  const bandColor=snap.band?await mostCommon(image,snap.band):null;
  const rootColor=snap.rootPaper.match(/\d+(?:\.\d+)?/g)?.slice(0,3).join(',');
  const row={step,theme,inner,outer,bandColor,...snap};result.push(row);
  const actualInk=snap.ink.match(/\d+(?:\.\d+)?/g)?.slice(0,3).join(',');
  if(inner!==colors[theme]||outer!==colors[theme]||rootColor!==colors[theme]||(bandColor!==null&&bandColor!==colors[theme])||actualInk!==inks[theme])throw Error('EPUB inner page or ink did not follow the paper: '+JSON.stringify(row));
  return row;
 }
 try{
  await p.route('**/notebook',r=>r.fulfill({json:{markdown:'',revision:null}}));
  // Ordinary publisher CSS in the original XHTML should not defeat an explicit reading paper.
  await p.route('**/raw',async r=>{const zip=await JSZip.loadAsync(await(await r.fetch()).body());
   for(const i of [1,2,3]){const key='OEBPS/c'+i+'.xhtml',html=await zip.file(key).async('text');
    zip.file(key,html.replace('</style>',' body {background:#191919;color:#f2f2f2;} p {color:#eee;} </style>'));}
   await r.fulfill({contentType:'application/epub+zip',body:await zip.generateAsync({type:'nodebuffer'})});});
  await p.goto(origin.origin+'/?lang=es&case=paper-theme-'+Date.now());await ready();
  await bar();await btn('笔记').click();await p.locator('#reader-notebook').waitFor();await ready();
  // Visit all sheets once, then choose already visited sheets on the very same document.
  await inspect('initial','light');await choose('sepia');await inspect('first-warm','sepia');
  await choose('dark');const dark=await inspect('night','dark');
  const darkDocument=await p.evaluateHandle(point=>document.elementFromPoint(point.x,point.y).contentDocument,dark.inside);
  await choose('sepia');const warm=await inspect('revisit-warm','sepia');
  const same=await p.evaluate(({original,point})=>document.elementFromPoint(point.x,point.y)?.contentDocument===original,{original:darkDocument,point:warm.inside});
  await darkDocument.dispose();if(!same)throw Error('Replaced the chapter document to change only its paper color');
  if(!warm.band)throw Error('Scaled-spread warm-paper check did not sample a visible top or bottom band');
  if(!warm.notebook||warm.location!==dark.location)throw Error('Theme change lost notebook or reading location');
  await choose('light');await inspect('revisit-day','light');
  await choose('sepia');
  // The fixture explicitly seeds its initial theme from the URL on each boot.
  // Test refresh painting independently of cross-chapter progress-write timing.
  await p.evaluate(()=>{const u=new URL(location.href);u.searchParams.set('theme','sepia');history.replaceState(null,'',u);});
  await p.reload();await ready();await inspect('refresh-warm','sepia');
  await appearance();await p.getByLabel('阅读方式').selectOption('vertical');await ready();await btn('关闭字体与版式').click();
  await inspect('vertical-warm','sepia');await bar();await btn('打开目录与书签').click();await btn('qa-chapter-2').click();
  await p.waitForFunction(()=>qa.savedProgress()?.location.startsWith('epubcfi(/6/4!')&&document.querySelector('[data-reading-phase=ready]'));
  const second=await inspect('second-chapter','sepia');if(second.chapter!=='qa-chapter-2')throw Error('New chapter not painted');
  return result;
 }finally{await ctx.close();}
}
