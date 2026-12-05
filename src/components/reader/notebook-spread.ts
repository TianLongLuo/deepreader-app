import type {BookPageWidth} from './reading-preferences';
import {paginatedSpreadThreshold,type ReadingSpread} from './reading-flow';
import {bookMeasurePixels} from './epub-reader-presentation';

/** Compare with the paper before splitting (not screen.width). Never promote a single leaf on a phone. */
export function companionSpread(full:number,space:number,viewport:number,width:BookPageWidth,spread:ReadingSpread){
 const threshold=paginatedSpreadThreshold(spread);
 const gap=Math.max(Math.min(50,Math.max(12,viewport*.03)),(full-2*bookMeasurePixels[width])/2);
 if(spread==='single'||viewport<800||full-2*gap<threshold||space<=0||space>=full)return null;
 const scale=space/full;
 return {scale,gutter:gap*scale};
}

// epub.js owns the column boxes/scroll coordinates. Scale the contents of each column,
// not its containing iframe: the engine, native selection, CFI proofs and hit tests then
// all continue to use the same physical CSS pixels.
export const companionProseCss=`
 html[data-reader-spread-fit] body > :not(style,script,link,meta) {zoom:var(--book-content-scale);}
 html[data-reader-spread-fit] body {padding-block:calc(20px * var(--book-content-scale)) !important;}
`;
// Anonymous text boxes are not matched by "body > *". On the uncommon chapters
// that contain them, resize the body's em and preserve each direct element's
// natural em before its own zoom applies. Keep all compensation in the existing
// reader stylesheet (never wrap text, edit source styles or change CFI indexes).
// Called when installing typography, not for each viewport size or drag event.
export function chapterCompanionCss(doc:Document):string{
 const body=doc.body,win=doc.defaultView;
 if(!body||!win||!Array.from(body.childNodes).some(n=>n.nodeType===3&&n.textContent?.trim()))return companionProseCss;
 const html=doc.documentElement,fit=html.getAttribute('data-reader-spread-fit');
 if(fit!==null)html.removeAttribute('data-reader-spread-fit');
 try{
  const size=(el:Element)=>{const px=win.getComputedStyle(el).fontSize;return /^\d+(?:\.\d+)?px$/.test(px)?px:null;};
  const font=size(body);if(!font)return companionProseCss;
  const scope='html[data-reader-spread-fit] body';
  const groups=new Map<string,string[]>();
  Array.from(body.children).forEach((el,i)=>{
   if(el.matches('script,style,link,meta'))return;
   const px=size(el);if(!px)return;
   const group=groups.get(px)??[];group.push(':nth-child('+(i+1)+')');groups.set(px,group);
  });
  const keepChildren=Array.from(groups,([px,selectors])=>scope+' > :is('+selectors.join(',')+') {font-size:'+px+' !important;}');
  return [companionProseCss,scope+' {font-size:calc('+font+' * var(--book-content-scale)) !important;}',...keepChildren].join('\n');
 }finally{if(fit!==null)html.setAttribute('data-reader-spread-fit',fit);}
}
export function setCompanionScale(doc:Document,scale:number){
 const html=doc.documentElement;
 if(scale===1){delete html.dataset.readerSpreadFit;html.style.removeProperty('--book-content-scale');}
 else if(!html.hasAttribute('data-reader-spread-fit')||html.style.getPropertyValue('--book-content-scale')!==String(scale)){html.dataset.readerSpreadFit='';html.style.setProperty('--book-content-scale',String(scale));}
}
