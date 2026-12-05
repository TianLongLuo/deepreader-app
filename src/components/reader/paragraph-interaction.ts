/** An opted-in chapter may decorate paragraphs; ordinary reading has no extra
 * focus stops, boxes, or pseudo-elements. Word lookup uses its own hit test. */
const enabledRoot = "html[data-reader-paragraph-analysis='on']";
const paragraph = enabledRoot + " [data-reader-interactive='true']";
export const EPUB_PARAGRAPH_INTERACTION_CSS = `
  ::highlight(reader-hover-word) {background-color:#c7dfff;color:#12243b;}
  ${paragraph} {
    position: relative;
    border-radius: 14px;
    transition: background-color 160ms ease, box-shadow 160ms ease;
  }
  ${paragraph}[data-reader-hovered='true'] {
    background: rgba(0,122,255,.10) !important;
    box-shadow: inset 0 0 0 1px rgba(0,122,255,.22);
  }
  ${paragraph}[data-reader-active='true'] {
    background: rgba(0,122,255,.16) !important;
    box-shadow: inset 0 0 0 1px rgba(0,122,255,.32), 0 8px 24px rgba(0,52,110,.08);
  }
  ${paragraph}::before {
    content: "≡"; position:absolute; right:100%; top:0;
    padding:0 4px; font-size:12px; opacity:0; cursor:pointer;
  }
  ${paragraph}:hover::before, ${paragraph}:focus-visible::before {opacity:.6;}
  ${enabledRoot} .reader-sentence-dim {color:rgba(154,52,18,.42) !important;}
  @media (prefers-reduced-motion:reduce) { ${paragraph} {transition:none;} }
`;

type OriginalAttributes = {title:string|null; tabIndex:string|null};
const chapters = new WeakMap<Document,Map<HTMLElement,OriginalAttributes>>();
export function paragraphAnalysisEnabled(doc:Document) {
  return doc.documentElement.dataset.readerParagraphAnalysis === 'on';
}

function writeAttr(el:HTMLElement,name:string,value:string|null) {
  if(el.getAttribute(name)===value) return;
  if(value===null) el.removeAttribute(name);
  else el.setAttribute(name,value);
}

function present(el:HTMLElement,original:OriginalAttributes,on:boolean) {
  if(!on) {
    // Only release a tab stop that we introduced. Never blur an authored link
    // or clear the reader's native text selection while switching tools.
    if(original.tabIndex===null && el.hasAttribute('tabindex') && el.ownerDocument.activeElement===el && el.ownerDocument.getSelection()?.isCollapsed!==false) el.blur();
    if(el.dataset.readerHovered==='true') el.dataset.readerHovered='false';
    if(el.dataset.readerActive==='true') el.dataset.readerActive='false';
  }
  writeAttr(el,'tabindex',on?'0':original.tabIndex);
  writeAttr(el,'title',on?'点击单词查词；点击段落边缘或按 Enter 分析整段':original.title);
}

export function registerParagraphAnalysis(el:HTMLElement) {
  const doc=el.ownerDocument;
  let list=chapters.get(doc);
  if(!list) {list=new Map();chapters.set(doc,list);}
  if(list.has(el)) return ()=>{};
  const original={title:el.getAttribute('title'),tabIndex:el.getAttribute('tabindex')};
  list.set(el,original);
  present(el,original,paragraphAnalysisEnabled(doc));
  return ()=>{
    if(!list.delete(el))return;
    present(el,original,false);
  };
}

/** Pass the *effective* flag: explicit opt-in AND semantic flip off. */
export function syncParagraphAnalysis(doc:Document,enabled:boolean) {
  const state=enabled?'on':'off';
  if(doc.documentElement.dataset.readerParagraphAnalysis===state)return;
  doc.documentElement.dataset.readerParagraphAnalysis=state;
  chapters.get(doc)?.forEach((original,el)=>present(el,original,enabled));
}
