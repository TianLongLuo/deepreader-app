import {readOriginalSelection} from './original-text';

const selector='[data-pdf-selection-key]';
type Quote={text:string;location:string};
function blockOf(node:Node) {
  return (node.nodeType===1 ? node as Element : node.parentElement)?.closest<HTMLElement>(selector);
}

/** A PDF's DOM also contains page headings and controls. Only copy prose, with
 * the start paragraph as its return address even for a backwards selection. */
export function selectedPdfPassage(root:HTMLElement): Quote|null {
  const selection=root.ownerDocument.getSelection();
  if(!selection?.rangeCount || selection.isCollapsed)return null;
  const range=selection.getRangeAt(0),first=blockOf(range.startContainer),last=blockOf(range.endContainer);
  if(!first?.dataset.pdfSelectionKey || !last || !root.contains(first) || !root.contains(last))return null;
  let text:string;
  if(first===last) text=readOriginalSelection(range).trim();
  else {
    const container=range.commonAncestorContainer as Element;
    const parts:string[]=[];
    for(const block of container.querySelectorAll<HTMLElement>(selector)){
      if(!range.intersectsNode(block))continue;
      const part=range.cloneRange();part.selectNodeContents(block);
      if(block===first) part.setStart(range.startContainer,range.startOffset);
      if(block===last) part.setEnd(range.endContainer,range.endOffset);
      const value=readOriginalSelection(part).trim();if(value)parts.push(value);
    }
    text=parts.join('\n');
  }
  // A selected single word stays with the normal dictionary click flow.
  return /\s/u.test(text)?{text,location:first.dataset.pdfSelectionKey}:null;
}

export function observePdfPassages(root:HTMLElement,accept:(quote:Quote)=>void){
  let timer:ReturnType<typeof setTimeout>|undefined;
  const finish=()=>{
    clearTimeout(timer);
    const quote=selectedPdfPassage(root);
    if(quote)accept(quote);
  };
  // Mobile native selection handles and keyboard/caret selection may emit no
  // click at all. Coalesce handle moves rather than scanning on each change.
  const change=()=>{clearTimeout(timer);timer=setTimeout(finish,85);};
  root.ownerDocument.addEventListener('selectionchange',change);
  root.addEventListener('pointerup',finish);
  root.addEventListener('keyup',finish);
  return ()=>{
    clearTimeout(timer);
    root.ownerDocument.removeEventListener('selectionchange',change);
    root.removeEventListener('pointerup',finish);
    root.removeEventListener('keyup',finish);
  };
}
