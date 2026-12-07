import {readContextualWordLines} from '@/lib/contextual-word-lines';
import {readingExplanationLanguageMatches} from '@/lib/reading-language';
import type {ReadingRequest} from './service';

export function isLegacyWordJson(text:string):boolean{
 return /^(?:\{|\x60\x60\x60(?:json)?\s*\{)/i.test(text.trimStart());
}

// A single Han gloss may carry a short source lemma or phrasal-verb anchor.
const singleHanGloss=/^\p{Script=Han}(?:\s*[（(][\p{Script=Latin}\p{M}'’-]+(?: [\p{Script=Latin}\p{M}'’-]+){0,2}[）)])?[。！？]?$/u;

export function contextualWordPrefix(text:string,input:ReadingRequest,final=false,legacy=false):string{
 let end=0;
 for(const row of readContextualWordLines(text)){
  if(row.label==='点拨')break; // Never publish the old third row.
  // An unfinished optional row can still drift into a foreign definition.
  // Publish the gloss immediately, then validate later rows when they close.
  if(row.label!=='词义'&&!row.closed&&!final)break;
  // Labels themselves are not Chinese explanatory content. Accept a one-Han
  // gloss after its line ends, so even "狗" need not wait for subsequent rows.
  const oneCharacter=row.label==='词义'&&(row.closed||final)&&singleHanGloss.test(row.body);
  if(!oneCharacter&&!readingExplanationLanguageMatches(row.body,input))break;
  end=row.end;
 }
 if(end)return text.slice(0,end).trimStart();
 if((!final&&!legacy)||/^\s*(?:词义|语境|点拨)\s*(?:[:：]|$)/u.test(text))return '';
 // Some compatible models omit the wire labels. Salvage a valid standalone
 // gloss at EOF rather than putting arbitrary extra lines in the popup.
 const first=text.trimStart().split(/\r?\n/u,1)[0].trimEnd();
 if((final&&singleHanGloss.test(first))||readingExplanationLanguageMatches(first,input))return first;
 return '';
}
