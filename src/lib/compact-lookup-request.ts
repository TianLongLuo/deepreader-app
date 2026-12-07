import {readingExplanationLanguage,readingExplanationLanguageMatches} from './reading-language';
import {compactWordLookupContext} from './word-lookup-context';

type LookupLanguageInput=Parameters<typeof readingExplanationLanguage>[0];
type ContextInput=LookupLanguageInput&{targetOffset?:number};

export function isCompactChineseWordLookup(input:LookupLanguageInput):boolean{
 return input.mode==='word'&&readingExplanationLanguage(input)==='zh';
}

export function isThreeLineChineseWordLookup(input:LookupLanguageInput):boolean{
 return input.definitionMode==='bilingual'&&isCompactChineseWordLookup(input);
}

export function compactChineseWordSource<T extends ContextInput>(input:T):T{
 if(!isCompactChineseWordLookup(input))return input;
 const {text,previousText,nextText,targetOffset}=compactWordLookupContext(input);
 return {...input,text,previousText,nextText,targetOffset};
}

/** Keep the old excerpt limits and preferences for non-Chinese word lookup. */
export function prepareReaderWordRequest<T extends ContextInput>(input:T):T{
 return isCompactChineseWordLookup(input)?compactChineseWordSource(input):{
  ...input,targetOffset:undefined,text:input.text.slice(0,24000),
  previousText:input.previousText?.slice(0,6000),nextText:input.nextText?.slice(0,6000),
 };
}

export function finalReadingLanguageMatches(answer:string,input:ContextInput):boolean{
 // A bare Chinese dictionary gloss may be just one character (e.g. 狗).
 // Only accept it after the entire JSON is complete, not as proof that
 // a partial, potentially foreign-language continuation can be displayed.
 return (isCompactChineseWordLookup(input)&&/^\p{Script=Han}[。！？]?$/u.test(answer.trim()))
  || readingExplanationLanguageMatches(answer,input);
}
