import { originalRange } from './original-text';
import type { ViewportRect } from './reading-flow';

type Box = ViewportRect;
type PdfRun = Box & {text:string};
const pdfPages = new WeakMap<HTMLCanvasElement,{page:number;width:number;height:number;runs:PdfRun[]}>();
const limit = 2000;
const usable = (r:Box) => [r.top,r.right,r.bottom,r.left].every(Number.isFinite) && r.left<r.right && r.top<r.bottom;
const intersects = (a:Box,b:Box) => a.top<b.bottom && a.bottom>b.top && a.left<b.right && a.right>b.left;
const contains = (a:Box,b:Box) => a.top<=b.top && a.bottom>=b.bottom && a.left<=b.left && a.right>=b.right;
function intersection(a:Box,b:Box):Box|null {
  const r={top:Math.max(a.top,b.top),left:Math.max(a.left,b.left),bottom:Math.min(a.bottom,b.bottom),right:Math.min(a.right,b.right)};
  return usable(r)?r:null;
}

/** A weak registration belongs to the actual rendered canvas, not the selected book or a remembered page. */
export function registerPdfContext(canvas:HTMLCanvasElement,page:number,width:number,height:number,runs:PdfRun[]) {
  const entry={page,width,height,runs};
  pdfPages.set(canvas,entry);
  return ()=>{if(pdfPages.get(canvas)===entry)pdfPages.delete(canvas);};
}

/** pdf.js runs have PDF-space baselines. Accept horizontal runs with known orientation only.
 * Rotated pages are handled by the viewport's PDF→canvas transform. Omit ambiguous runs. */
export function pdfContextRuns(items:readonly unknown[],convert:(x:number,y:number)=>number[]):PdfRun[] {
  const runs:PdfRun[]=[];
  for(const item of items){
    const run=item as {str?:string;dir?:string;transform?:number[];width?:number;height?:number};
    if(!run.str?.trim()||!run.transform||!run.width||!run.height||run.dir==='ttb')continue;
    const [a,b,c,d,x,y]=run.transform;
    if(!(a>0&&d>0)||Math.abs(b)+Math.abs(c)>0.01)continue;
    const [x0,y0]=convert(x,y-run.height*.25),[x1,y1]=convert(x+run.width,y+run.height);
    const r={left:Math.min(x0,x1),top:Math.min(y0,y1),right:Math.max(x0,x1),bottom:Math.max(y0,y1),text:run.str};
    if(usable(r))runs.push(r);
  }
  return runs;
}

const skip='script,style,noscript,svg,canvas,iframe,nav,button,input,textarea,select,template,rt,[hidden],[aria-hidden="true"],[role="doc-noteref"],[data-reader-utility],[data-semantic-flip-layer]';
const blocks='p,div,h1,h2,h3,h4,h5,h6,li,td,th,section,article,blockquote,pre,body,[data-pdf-selection-key]';
/** Intersect each Range fragment; an intersecting paragraph may span many columns/pages.
 * Binary subdivision is restricted to partially visible fragments, not whole chapters. */
function appendVisible(root:Element,visible:Box,starting:string) {
  let out=starting,lastBlock:Element|null=null;
  const doc=root.ownerDocument,range=doc.createRange();
  const walker=doc.createTreeWalker(root,1|4,{acceptNode(node){
    if(node.nodeType!==1)return 1;
    const el=node as HTMLElement;
    if(el.matches(skip))return 2;
    const style=doc.defaultView?.getComputedStyle(el);
    if(style?.display==='none'||style?.visibility==='hidden'||style?.visibility==='collapse'||style?.opacity==='0')return 2;
    if(el.matches(blocks)){
      const pieces=Array.from(el.getClientRects()).filter(usable);
      if(pieces.length&&!pieces.some(r=>intersects(r,visible)))return 2;
    }
    return 1;
  }});
  let n:Node|null;
  while(out.length<limit&&(n=walker.nextNode())){
    if(n.nodeType!==3)continue;
    const node=n as Text;
    if(!node.length)continue;
    const block=node.parentElement?.closest(blocks)??root;
    function scan(lo:number,hi:number){
      if(hi<=lo||out.length>=limit)return;
      range.setStart(node,lo);range.setEnd(node,hi);
      const pieces=Array.from(range.getClientRects?.()??[]).filter(usable);
      if(!pieces.some(r=>intersects(r,visible)))return;
      if(pieces.every(r=>contains(visible,r)) || hi-lo===1){
        if(hi-lo===1&&!pieces.some(r=>{
          const x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
          return x>=visible.left&&x<visible.right&&y>=visible.top&&y<visible.bottom;
        }))return;
        const text=originalRange(range).toString().replace(/\s+/g,' ');
        if(text){if(out&&lastBlock!==block&&!out.endsWith(' '))out+=' ';out+=text.slice(0,limit-out.length);lastBlock=block;}
        return;
      }
      const mid=lo+Math.floor((hi-lo)/2);
      scan(lo,mid);scan(mid,hi);
    }
    scan(0,node.length);
  }
  return out;
}

export function visibleNoteContext(root:HTMLElement|null,mode:'epub'|'pdf-text'|'pdf-original',page?:number):string {
  if(!root)return '';
  try{
    const body=root.querySelector('[data-reading-body]'),win=root.ownerDocument.defaultView;
    if(!win||!body)return '';
    let clip=intersection(body.getBoundingClientRect(),{left:0,top:0,right:win.innerWidth,bottom:win.innerHeight});
    if(!clip)return '';
    // A bottom sheet or a side pane may overlay the reading surface rather than reflow it.
    const note=root.querySelector('#reader-notebook')?.getBoundingClientRect();
    if(note&&usable(note)&&intersects(note,clip)){
      if(note.left<=clip.left+1&&note.right>=clip.right-1)clip={...clip,bottom:Math.min(clip.bottom,note.top)};
      else if(note.top<=clip.top+1&&note.bottom>=clip.bottom-1)clip={...clip,right:Math.min(clip.right,note.left)};
      if(!usable(clip))return '';
    }
    let out='';
    if(mode==='epub'){
      const paper=body.querySelector('[data-book-paper]');if(!paper)return '';
      clip=intersection(clip,paper.getBoundingClientRect());if(!clip)return '';
      for(const frame of paper.querySelectorAll('iframe')){
        const r=frame.getBoundingClientRect(),scroller=frame.closest('.epub-container');
        const viewport=scroller?intersection(clip,scroller.getBoundingClientRect()):clip;
        const part=viewport&&intersection(r,viewport);
        if(!part)continue;
        let chapter:HTMLElement|null=null;
        try{chapter=frame.contentDocument?.body??null;}catch{continue;}
        if(!chapter)continue;
        const sx=frame.offsetWidth?r.width/frame.offsetWidth:1,sy=frame.offsetHeight?r.height/frame.offsetHeight:1;
        const x=r.left+frame.clientLeft*sx,y=r.top+frame.clientTop*sy;
        out=appendVisible(chapter,{left:(part.left-x)/sx,right:(part.right-x)/sx,top:(part.top-y)/sy,bottom:(part.bottom-y)/sy},out);
        if(out.length>=limit)break;
      }
    }else if(mode==='pdf-text'){
      const scroll=body.querySelector('[data-pdf-text-scroll]');if(!scroll)return '';
      const part=intersection(scroll.getBoundingClientRect(),clip);if(!part)return '';
      for(const el of scroll.querySelectorAll('[data-pdf-selection-key]')){
        const r=el.getBoundingClientRect();
        if(usable(r)&&!intersects(r,part))continue;
        out=appendVisible(el,part,out);if(out.length>=limit)break;
      }
    }else{
      const scroll=body.querySelector('[data-pdf-canvas-scroll]'),canvas=scroll?.querySelector('canvas');
      const data=canvas&&pdfPages.get(canvas);if(!scroll||!canvas||!data||data.page!==page)return '';
      const part=intersection(clip,scroll.getBoundingClientRect()),r=canvas.getBoundingClientRect();
      if(!part||!usable(r)||!data.width||!data.height)return '';
      const sx=r.width/data.width,sy=r.height/data.height;
      for(const run of data.runs){
        if(!contains(part,{left:r.left+sx*run.left,right:r.left+sx*run.right,top:r.top+sy*run.top,bottom:r.top+sy*run.bottom}))continue;
        out+=(out?' ':'')+run.text.slice(0,limit-out.length);if(out.length>=limit)break;
      }
    }
    return out.replace(/\s+/g,' ').trim().slice(0,limit).replace(/[\uD800-\uDBFF]$/,'');
  }catch{return '';} // Missing layout, a recycled iframe, or image-only content is not a source.
}
