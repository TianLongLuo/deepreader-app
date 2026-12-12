import type {ViewportRect} from './reading-flow';
import { EpubCFI } from 'epubjs';

type Content = {document: Document; cfiFromRange:(range: Range)=>string};

// A page may start with the tail of the previous section. An explicitly
// requested heading must still be on screen; preloaded columns never count.
function visibleHeading(marker: Element, visible:ViewportRect, requested:boolean){
  const frame=marker.ownerDocument.defaultView?.frameElement as HTMLElement|null;
  if(!frame)return false;
  const box=frame.getBoundingClientRect(), rect=marker.getClientRects()[0];
  if(!rect||!box.width||!box.height)return false;
  const x=box.left+rect.left*(box.width/(frame.offsetWidth||box.width));
  const y=box.top+rect.top*(box.height/(frame.offsetHeight||box.height));
  if(x<visible.left||x>=visible.right||y<visible.top||y>=visible.bottom)return false;
  return requested || (x<visible.left+(visible.right-visible.left)/2 && y<visible.top+(visible.bottom-visible.top)/3);
}

// Read the confirmed start CFI, not the last link pressed or the next preloaded frame.
export function currentChapter<T extends {href:string}>(
  items:T[], location:string|number, contents:Content[],
  indexFor:(path:string)=>number|undefined,
  visible?:ViewportRect, requestedHref?:string,
): T|null {
  try {
    const cfi = typeof location==='string' && location.startsWith('epubcfi(') ? new EpubCFI(location) : null;
    const index = cfi ? cfi.spinePos : typeof location==='number' ? location : indexFor(String(location));
    if (index===undefined || index<0) return null;
    let start:Range|undefined;
    if (cfi) for (const content of contents) {
      try {
        const probe=content.document.createRange();
        probe.selectNodeContents(content.document.body);
        probe.collapse(true);
        if (new EpubCFI(content.cfiFromRange(probe)).spinePos!==index) continue;
        start=cfi.toRange(content.document);
        start.collapse(true);
        break;
      } catch { /* Frame is being replaced. */ }
    }
    const doc=start?.startContainer.ownerDocument;
    let best:T|null=null, bestIndex=-1;
    let lastMarker:Element|null=null;
    let first:T|null=null, leading:T|null=null;
    for(const item of items) {
      try {
        const [path,hash]=item.href.split('#');
        const section=indexFor(path||item.href);
        if (section===undefined || section>index || section<bestIndex) continue;
        if(section<index) {
          if(section>bestIndex || !hash) {best=item; bestIndex=section;}
          continue;
        }
        first??=item;
        if(item.href===location) return item;
        if(!hash) {
          if(bestIndex!==index) {best=item;bestIndex=index;}
          continue;
        }
        const id=decodeURIComponent(hash);
        const marker=doc?.getElementById(id) || doc?.getElementsByName(id)[0];
        if (!start || !marker) continue;
        const requested=requestedHref===item.href;
        const later=start.comparePoint(marker,0)>0;
        if(visible && (requested || (later&&!leading)) && visibleHeading(marker,visible,requested)){
          if(requested)return item;
          leading=item;
        }
        if(later)continue;
        // Use document order even if nested navigation entries are out of order.
        if(lastMarker && !(lastMarker.compareDocumentPosition(marker)&4)) continue;
        best=item; bestIndex=index; lastMarker=marker;
      } catch { /* A malformed TOC entry should not disable the rest. */ }
    }
    return leading??(bestIndex===index ? best : first??best);
  } catch { return null; }
}
