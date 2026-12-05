import type {ReadingFlow,ReadingSpread} from './reading-flow';
import type {BookFont,BookPageWidth} from './reading-preferences';
import {BOOK_PAPER_PALETTE,type ReaderTheme} from '@/lib/reader-theme';

/** Write one sheet per chapter. epub.js's named themes leave previous sheets
 * in the document, where an earlier choice can still win the cascade. */
export function applyEpubPaper(contents:{addStylesheetCss:(css:string,key:string)=>void},theme:ReaderTheme){
 const {background,foreground,scheme}=BOOK_PAPER_PALETTE[theme];
 contents.addStylesheetCss(`
  * {font-family:Inter,system-ui,-apple-system,sans-serif !important;line-height:1.8 !important;color:inherit !important;background-color:transparent !important;}
  p {font-size:1.05rem !important;margin-bottom:1.2em !important;}
  h1,h2,h3,h4,h5,h6 {font-family:Inter,system-ui,-apple-system,sans-serif !important;font-weight:700 !important;margin-top:1.5em !important;margin-bottom:.8em !important;}
  :root, :root body {background:${background} !important;color:${foreground} !important;color-scheme:${scheme} !important;}
 `,'reader-book-paper');
}

// Keep the empty navigation gutter outside the iframe and give phone prose more room.
export const epubReaderGutter='clamp(12px, 3vw, 50px)';
export const compactEpubCss=`
  html[data-reader-compact='true'] p,
  html[data-reader-compact='true'] li,
  html[data-reader-compact='true'] blockquote,
  html[data-reader-compact='true'] dd {
    text-align:start !important;
    word-spacing:normal !important;
    letter-spacing:normal !important;
  }
  html[data-reader-compact='true'][data-reader-flow='vertical'] body {
    padding-inline:20px !important;
  }
`;

/** An EPUB pagination iframe can span a whole chapter; use the outer viewport, not its width. */
export function installCompactEpubPresentation(doc:Document,viewport:Window,flow:ReadingFlow):()=>void{
 const root=doc.documentElement;
 const update=()=>{root.dataset.readerCompact=String(viewport.innerWidth<=600);};
 root.dataset.readerFlow=flow;update();viewport.addEventListener('resize',update);
 return ()=>{viewport.removeEventListener('resize',update);delete root.dataset.readerCompact;delete root.dataset.readerFlow;};
}

// Size the reader stage, not the chapter DOM: epub.js owns iframe width and column geometry.
// These measures include the publication's own margins; narrow viewports always retain their available width.
export const bookMeasurePixels = {narrow:640,comfortable:784,wide:960} as const;
export function bookSingleMeasure(width:BookPageWidth):string {return bookMeasurePixels[width]+'px';}
export function bookReaderGutter(width:BookPageWidth,spread:ReadingSpread,flow:ReadingFlow):string{
 const measure=flow==='vertical'||spread==='single'?bookSingleMeasure(width):2*bookMeasurePixels[width]+'px';
 return 'max('+epubReaderGutter+', calc((100% - '+measure+') / 2))';
}
export function bookFontFamily(font:BookFont):string{
 return font==='serif'?'ui-serif, "Iowan Old Style", "Palatino Linotype", Georgia, "Songti SC", serif':'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
}
export function bookTypographyCss({bookFont,fontSize,lineHeight}:{bookFont:BookFont;fontSize:number;lineHeight:number}):string{
 const size=Number.isFinite(fontSize)?Math.min(32,Math.max(14,fontSize)):18;
 const leading=Number.isFinite(lineHeight)?Math.min(2.4,Math.max(1.3,lineHeight)):1.8;
 return `
  :root body, :root body :where(p,li,blockquote,dd,dt,div,span,em,strong,b,i,a,q,cite,small), :root :is(h1,h2,h3,h4,h5,h6) {font-family:${bookFontFamily(bookFont)} !important;}
  :root body, :root body :where(p,li,blockquote,dd,dt) {font-size:${size}px !important;line-height:${leading} !important;}
  :root body :where(div,span,em,strong,b,i,a,q,cite,small) {line-height:inherit !important;}
  :root body :is(pre, code, kbd, samp), :root body :is(pre,code,kbd,samp) * {font-family:ui-monospace, monospace !important;}
 `;
}
