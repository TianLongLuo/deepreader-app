import {originalRange,projectionFor} from './original-text';
import {wordSpanAtOffset} from './study-interaction';

/** An optional UTF-16 hint for the specific clicked token, not a replacement
 * for the full original context. Never search for another occurrence on a
 * mismatch; the short-context lookup can still run without an exact hint. */
export function wordLookupOccurrenceOffset(
 block:Element,range:Range,contextText:string,word:string,
):number|undefined{
 if(!contextText||contextText.length>100_000||range.collapsed)return;
 const source=projectionFor(block)?.canonicalNode(block)??block;
 // EPUB may split/normalize text for visual word hit-testing; PDF supplies the
 // raw extracted paragraph. Only pass an offset into the exact input string.
 if(source.textContent!==contextText)return;
 try{
  const selected=originalRange(range);
  if(!source.contains(selected.startContainer)||!source.contains(selected.endContainer))return;
  const raw=selected.toString(),target=raw.trim();
  if(!target||target!==word.trim())return;
  const prefix=selected.cloneRange();
  prefix.selectNodeContents(source);
  prefix.setEnd(selected.startContainer,selected.startOffset);
  const offset=prefix.toString().length+raw.length-raw.trimStart().length;
  const span=wordSpanAtOffset(contextText,offset);
  if(span?.start===offset&&span.word===target)return offset;
 }catch{
  // A detached or stale projection must not prevent dictionary lookup.
 }
}
