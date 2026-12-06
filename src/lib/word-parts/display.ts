import type {WordPart,WordPartsGuide} from './types';

export type PartsLanguage='en'|'es';
const nominal:Record<PartsLanguage,ReadonlySet<string>>={
 en:new Set(['-ion','-tion','-ation','-ition','-ment','-ity','-ness']),
 es:new Set(['-ión','-cción','-ura','-anza','-ción','-ación','-ición','-sión','-idad','-dad','-ez','-eza','-miento','-amiento','-imiento']),
};
export const isNominalPart=(p:WordPart,lang:PartsLanguage)=>p.kind==='suffix'&&nominal[lang].has(p.text);

// Shared by the popover and the offline coverage report: a bare grammatical
// label never counts as a visible piece of semantic teaching.
export function hasSemanticCue(guide:WordPartsGuide|undefined|null,lang:PartsLanguage):boolean {
 if(!guide?.parts.length)return false;
 const modifiers=guide.parts.filter(p=>p.kind==='suffix'||p.kind==='prefix');
 const routine=lang==='en'?/^-?(s|es|ed|d|ing|ly)$/i:/^-?(s|es)$/i;
 if(modifiers.length&&modifiers.every(p=>p.kind==='suffix'&&routine.test(p.text))&&!guide.parts.some(p=>p.kind==='root')) return false;
 return Boolean(guide.meaning||guide.parts.some(p=>(p.kind==='base'||p.kind==='root')&&(p.gloss||p.family?.length))
   ||!modifiers.length||!modifiers.every(p=>isNominalPart(p,lang)));
}
