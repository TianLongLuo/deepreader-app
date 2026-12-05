import type {WordFormationEvidence} from '@/types/reading-tools';
type Form = Extract<WordFormationEvidence,{kind:'inflection'}>['form'];
const guides: readonly [string,Form][] = [
 ['plural of ','plural'],['simple past and past participle of ','pastBoth'],
 ['simple past of ','past'],['past participle of ','pastParticiple'],
 ['present participle and gerund of ','ing'],['third-person singular simple present indicative of ','thirdPerson'],
];
// Read only explicit form-of records in our existing Wiktionary dictionary.
// Skip mixed senses and competing lemmas; a bare spelling is not evidence.
export function verifiedInflection(word:string, definitions:readonly string[]): WordFormationEvidence | undefined {
 if(!definitions.length || !/^[a-z]{1,64}$/.test(word)) return;
 let match: Extract<WordFormationEvidence,{kind:'inflection'}> | undefined;
 for(const text of definitions){
  const gloss=text.trim().replace(/\.$/,'');
  const guide=guides.find(([prefix])=>gloss.startsWith(prefix));
  if(!guide) return;
  const [prefix,form]=guide, base=gloss.slice(prefix.length);
  if(!/^[a-z]{1,64}$/.test(base)||base===word||(match&&(base!==match.base||form!==match.form))) return;
  match={word,kind:'inflection',form,base};
 }
 return match;
}
