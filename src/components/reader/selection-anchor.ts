import {originalRange,projectionFor,projectedRanges} from './original-text';
import type {StudyAnchor} from './floating-study-layout';
export type AnchorHandle={measure:()=>StudyAnchor|null;focus:()=>void;dispose:()=>void};
type Point={x:number;y:number};

/** Both word geometry and pointer events are in chapter-local CSS pixels. Map
 * once to the reader viewport. Browser zoom already applies to both; only an
 * embedded frame's border and actual CSS transform need compensating. */
function inReaderViewport(rect:StudyAnchor,doc:Document):StudyAnchor{
 let {left,right,top,bottom}=rect;
 while(doc!==globalThis.document){
  const frame=doc.defaultView?.frameElement as HTMLElement|null;
  if(!frame)break;
  const box=frame.getBoundingClientRect();
  const sx=frame.offsetWidth?box.width/frame.offsetWidth:1,sy=frame.offsetHeight?box.height/frame.offsetHeight:1;
  const x=box.left+(frame.clientLeft||0)*sx,y=box.top+(frame.clientTop||0)*sy;
  left=x+left*sx;right=x+right*sx;top=y+top*sy;bottom=y+bottom*sy;
  if(!frame.ownerDocument)break;
  doc=frame.ownerDocument;
 }
 return {left,right,top,bottom};
}

function rangeFragments(source:Range){
 const boxes:DOMRect[]=[];
 for(const range of projectedRanges(source)){
  const pieces=Array.from(range.getClientRects?.()??[]).filter(r=>r.width>0&&r.height>0);
  if(pieces.length){boxes.push(...pieces);continue;}
  const box=range.getBoundingClientRect?.();
  if(box&&box.width>0&&box.height>0)boxes.push(box);
 }
 return boxes;
}
function nearestFragment(boxes:DOMRect[],point?:Point){
 if(!point)return 0;
 const distance=(b:DOMRect)=>Math.max(b.left-point.x,point.x-b.right,0)**2+Math.max(b.top-point.y,point.y-b.bottom,0)**2;
 return boxes.reduce((best,b,i)=>distance(b)<distance(boxes[best])?i:best,0);
}

export function createAnchorHandle(initial:HTMLElement,range?:Range,findReplacement?:()=>HTMLElement|null,point?:Point):AnchorHandle{
 let disposed=false,fragment:number|undefined;
 let start=0,end=0;
 if(range){
  const canonical=originalRange(range),root=projectionFor(initial)?.canonicalNode(initial)??initial;
  const prefix=root.ownerDocument!.createRange();prefix.selectNodeContents(root);prefix.setEnd(canonical.startContainer,canonical.startOffset);
  start=prefix.toString().length;end=start+canonical.toString().length;
 }
 const element=()=>initial.isConnected?initial:findReplacement?.()??null;
 return {measure:()=>{
  if(disposed)return null;const el=element();if(!el)return null;
  if(!range){
   const box=el.getBoundingClientRect();
   return box.width&&box.height?inReaderViewport(box,el.ownerDocument):null;
  }
  const root=projectionFor(el)?.canonicalNode(el)??el,doc=root.ownerDocument!;
  const walker=doc.createTreeWalker(root,4),current=doc.createRange();let node:Node|null,offset=0,begun=false;
  while((node=walker.nextNode())){
   const length=node.textContent?.length??0;
   if(!begun&&start<offset+length){current.setStart(node,Math.max(0,start-offset));begun=true;}
   if(begun&&end<=offset+length){
    current.setEnd(node,Math.max(0,end-offset));
    const boxes=rangeFragments(current);
    if(!boxes.length)return null;
    // A hyphenated or split word can span columns. Keep the originally
    // activated fragment on remeasurement instead of jumping to the next line.
    fragment??=nearestFragment(boxes,point);
    return inReaderViewport(boxes[Math.min(fragment,boxes.length-1)],el.ownerDocument);
   }
   offset+=length;
  }
  return null;
 },focus:()=>{element()?.scrollIntoView({block:'nearest'});element()?.focus({preventScroll:true});},dispose:()=>{disposed=true;}};
}

export function wordLookupAnchor(element:HTMLElement,range:Range,point?:Point,findReplacement?:()=>HTMLElement|null){
 const anchorHandle=createAnchorHandle(element,range,findReplacement,point);
 const anchor=anchorHandle.measure()??(point?inReaderViewport({left:point.x,right:point.x,top:point.y,bottom:point.y},element.ownerDocument):undefined);
 return {anchor,anchorHandle};
}
