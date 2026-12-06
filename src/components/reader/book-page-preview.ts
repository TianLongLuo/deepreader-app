/** A short-lived ink proof of ONE already-typeset neighbouring viewport. No rendering
 * session, scroll, chapter clone, canvas bitmap, network request or persisted text. */
type Box={left:number;top:number;right:number;bottom:number};
const meets=(a:Box,b:Box)=>a.right>b.left+.1&&a.left<b.right-.1&&a.bottom>b.top+.1&&a.top<b.bottom-.1;
const complex='img,svg,math,canvas,video,object,table,ruby,li,pre,input,textarea,[data-semantic-occurrence],[data-semantic-replacement]';

export function projectAdjacentPage(surface:HTMLElement,dir:-1|1,limits:{maxRuns?:number;budgetMs?:number}={}):HTMLElement|null {
  const stage=surface.querySelector<HTMLElement>('.epub-container');
  if(!stage)return null;
  const start=performance.now(),deadline=start+(limits.budgetMs??10);
  const outer=surface.ownerDocument,hostBox=surface.getBoundingClientRect(),box=stage.getBoundingClientRect(),step=box.width;
  if(step<1||box.height<1||stage.dir==='rtl')return null;
  const desired={left:box.left+dir*step,right:box.right+dir*step,top:box.top,bottom:box.bottom};
  // Do not stitch across unloaded chapter boundaries or guess about two-page spreads.
  const frames=stage.getElementsByTagName('iframe');
  if(frames.length>16)return null;
  for(const frame of frames){
    const f=frame.getBoundingClientRect();
    if(f.left>desired.left+1||f.right<desired.right-1||f.top>box.top+1||f.bottom<box.bottom-1)continue;
    const book=frame.contentDocument,win=book?.defaultView;
    if(!book?.body||!win||frame.style.visibility==='hidden'||book.getSelection()?.toString())return null;
    const columns=parseFloat(book.body.style.columnWidth);
    if(columns>0&&columns<step*.65)return null;
    // CSS Highlight ranges or painted replacements do not belong to ordinary text:
    // keep the neutral paper back rather than present an incorrect approximation.
    const registry=(win as Window & {CSS?:{highlights?:{size:number}}}).CSS?.highlights;
    if(registry?.size||book.body.querySelector('[data-reader-bilingual-active="on"]'))return null;
    const target={left:desired.left-f.left,right:desired.right-f.left,top:box.top-f.top,bottom:box.bottom-f.top};
    const preview=outer.createElement('div');preview.dataset.bookPagePreview='';preview.setAttribute('aria-hidden','true');preview.inert=true;
    Object.assign(preview.style,{position:'absolute',inset:0,overflow:'hidden',pointerEvents:'none',contain:'strict',userSelect:'none'});
    let exhausted=false,runs=0,visits=0;const cap=limits.maxRuns??230;
    const insideBudget=()=>!exhausted&&(exhausted=++visits>1200||performance.now()>deadline)===false;
    const range=book.createRange();
    function text(node:Text,first:number,last:number,style:CSSStyleDeclaration){
      if(first>=last||!insideBudget())return;
      range.setStart(node,first);range.setEnd(node,last);
      const rects=range.getClientRects();
      let visible=false;for(const r of rects){if(meets(r,target)){visible=true;break;}}
      if(!visible)return;
      if(rects.length>1&&last-first>1){
        let mid=(first+last)>>>1;
        // Prefer a word boundary so Arabic shapes and Latin ligatures do not get cut.
        const space=node.data.slice(mid,Math.min(last-1,mid+12)).search(/\s/u);
        if(space>=0)mid+=space+1;
        text(node,first,mid,style);text(node,mid,last,style);return;
      }
      const r=rects[0],value=node.data.slice(first,last);
      if(!r||!value.trim()||r.width<.1||r.height<.1)return;
      if(++runs>cap||style.direction==='rtl'||(style.writingMode&&style.writingMode!=='horizontal-tb')){exhausted=true;return;}
      const ink=outer.createElement('span');ink.textContent=value;
      Object.assign(ink.style,{position:'absolute',left:`${r.left+f.left-dir*step-hostBox.left}px`,top:`${r.top+f.top-hostBox.top}px`,
        whiteSpace:'pre',lineHeight:`${r.height}px`,fontFamily:style.fontFamily,fontSize:style.fontSize,fontWeight:style.fontWeight,
        fontStyle:style.fontStyle,fontVariant:style.fontVariant,color:style.color,letterSpacing:style.letterSpacing,wordSpacing:style.wordSpacing,
        textTransform:style.textTransform,textDecoration:style.textDecoration,backgroundColor:style.backgroundColor});
      preview.append(ink);
    }
    function walk(parent:Element){
      let style:CSSStyleDeclaration|undefined;
      for(let node=parent.firstChild;node&&insideBudget();node=node.nextSibling){
        if(node.nodeType===1){
          const element=node as Element;
          if(!meets(element.getBoundingClientRect(),target))continue;
          if(element.matches(complex)){exhausted=true;return;}
          walk(element);
        }else if(node.nodeType===3){
          const t=node as Text;if(!t.data.trim())continue;
          if(t.length>32_768){exhausted=true;return;} // Pathological publisher markup.
          style??=win!.getComputedStyle(parent);
          if(style.visibility==='hidden'||style.opacity==='0')continue;
          text(t,0,t.length,style);
        }
      }
    }
    walk(book.body);
    return !exhausted&&performance.now()<=deadline&&runs>0?preview:null;
  }
  return null;
}
