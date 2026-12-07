// @vitest-environment jsdom
import {expect,it} from 'vitest';
import {wordLookupOccurrenceOffset} from '@/components/reader/word-lookup-occurrence';
import {createTextProjection} from '@/components/reader/text-projection';
import {originalText,registerOriginalText} from '@/components/reader/original-text';

function between(a:Node,start:number,b:Node,end:number){
 const range=a.ownerDocument!.createRange();range.setStart(a,start);range.setEnd(b,end);return range;
}

it('keeps exact UTF-16 offsets for the second accented occurrence across inline EPUB text nodes',()=>{
 const root=document.createElement('p');
 root.innerHTML='niño. \n  📚 Otro ni<em>ñ</em>o en el parque.';
 const prefix=root.firstChild!;
 const word=between(prefix,prefix.textContent!.lastIndexOf('ni'),root.lastChild!,1);
 expect(word.toString()).toBe('niño');
 expect(wordLookupOccurrenceOffset(root,word,root.textContent!,'niño')).toBe(root.textContent!.lastIndexOf('niño'));
});

it('preserves the original text offset if the mounted chapter has a transient text projection',()=>{
 const el=document.createElement('p');el.textContent='CAT after CAT.';document.body.appendChild(el);
 const projection=createTextProjection(el),unregister=registerOriginalText(projection);
 try{
   projection.apply({id:'first',originalRange:between(el.firstChild!,0,el.firstChild!,3),replacement:'un animal pequeño'});
   const visible=el.firstChild!,last=visible.textContent!.lastIndexOf('CAT');
   expect(last).toBeGreaterThan(10);
   expect(wordLookupOccurrenceOffset(el,between(visible,last,visible,last+3),originalText(el),'CAT')).toBe(10);
 }finally{projection.dispose();unregister();el.remove();}
});

it('handles a whitespace-trimmed range, but refuses substring-only and mismatched DOM context',()=>{
 const root=document.createElement('div');root.dataset.pdfSelectionKey='page-1';root.textContent='months, then   months. other months.';
 const text=root.firstChild!,last=text.textContent!.lastIndexOf('months');
 const selection=between(text,last-1,text,last+6);
 expect(wordLookupOccurrenceOffset(root,selection,root.textContent!,'months')).toBe(last);
 expect(wordLookupOccurrenceOffset(root,between(text,last+1,text,last+6),root.textContent!,'onths')).toBeUndefined();
 expect(wordLookupOccurrenceOffset(root,selection,'context changed '+root.textContent,'months')).toBeUndefined();
 expect(wordLookupOccurrenceOffset(document.body,selection,document.body.textContent!,'months')).toBeUndefined();
});
