/** Read links already attested in shipped dictionary entries. We never make a
 * candidate by removing a suffix (or by dropping a Spanish accent). */
type Language = 'en' | 'es';
const headword = /^[\p{Script=Latin}\p{M}]+(?:['-][\p{Script=Latin}\p{M}]+)*$/u;
const normalize = (s:string) => s.normalize('NFC').replaceAll('’',"'");

function uniqueLemma(surface:string, definitions:readonly string[], parse:(gloss:string)=>string|undefined) {
 const clicked = normalize(surface.trim()).toLowerCase();
 if(!clicked || clicked.length>64 || !headword.test(clicked) || !definitions.length) return;
 let found:string|undefined;
 for(const raw of definitions){
  // A single independent meaning or competing lemma makes this a homograph,
  // not evidence that we can substitute that lemma's dictionary meanings.
  const candidate = parse(normalize(raw.trim()));
  if(!candidate || candidate.length>64 || !headword.test(candidate) ||
     candidate!==candidate.toLowerCase() || candidate===clicked || (found && candidate!==found)) return;
  found=candidate;
 }
 return found;
}

const enForm = /^(?:plural|simple past(?: and past participle)?|past participle|present participle(?: and gerund)?|gerund|(?:second|third)-person singular simple present indicative|comparative form|superlative form)$/;
const esNominalForm = /^(?:(?:masculine|feminine) (?:singular|plural)|plural)$/;
const esVerbForm = /^(?:inflection|infinitive|gerund|past participle|(?:first|first\/third|second|third)-person (?:singular|plural) (?:voseo )?(?:(?:present|present\/preterite|preterite|imperfect|future) (?:indicative|subjunctive)|imperative|conditional))$/;
const clitics = /^ combined with (?:me|te|se|lo|la|le|nos|os|los|las|les|indirect object (?:me|te|se|le|nos|os|les) and direct object (?:lo|la|los|las))$/;

export function verifiedDictionaryLemma(surface:string, language:Language, definitions:readonly string[]):string|undefined {
 return uniqueLemma(surface,definitions,gloss=>{
  // Glosses can start with a region/register qualifier, e.g. "(UK) simple past of …".
  const relation=gloss.replace(/^\([^()]{1,100}\)\s+/,'').replace(/\.$/,'');
  const at=relation.indexOf(' of ');
  if(at<0) return;
  const form=relation.slice(0,at), target=relation.slice(at+4);
  if(language==='en'?!enForm.test(form):!(esVerbForm.test(form)||esNominalForm.test(form)||form==='apocopic form'))return;
  const match=/^([\p{Script=Latin}\p{M}'-]+)(.*)$/u.exec(target);
  if(!match) return;
  const [,word,tail]=match;
  if(!tail) return word;
  if(language==='es' && ((form==='inflection' && tail===':') || (esVerbForm.test(form) && clitics.test(tail))))return word;
  if(language==='en' && ((form==='comparative form' && tail===': more '+word) ||
    (form==='superlative form' && tail===': most '+word)))return word;
 });
}

// Simplify the small grammatical vocabulary only, never the target headword.
const han:Record<string,string>={稱:'称',單:'单',數:'数',複:'复',陽:'阳',陰:'阴',時:'时',現:'现',過:'过',來:'来',將:'将',陳:'陈',虛:'虚',擬:'拟',條:'条',詞:'词',簡:'简',動:'动',與:'与',級:'级',較:'较',變:'变',態:'态'};
const simplifyFormLabel=(label:string)=>label.replace(/[稱單數複陽陰時現過來將陳虛擬條詞簡動與級較變態]/g,ch=>han[ch]);
const zhEsPerson = /^第[一二三]人称(?:\/第[一二三]人称)?(?:单数|复数)(?:voseo)?(?:(?:现在时(?:\/简单过去时)?|简单过去时|过去未完成时|将来时)(?:直陈式|虚拟式)|条件式|命令式)$/;
const zhEsForm = /^(?:(?:阴性|阳性)(?:单数|复数)|复数|过去(?:时)?分词|动名词)$/;
// These labels are grammar only. After a colon accept only the attested
// prenominal usage note: other trailing text can contain the actual meaning.
const zhEsApocope = /^(?:短尾形式|省尾形|词尾省略形式)(?:[：:]用在阳性单数名词前的简写形式)?$/;
const zhEnForm = /^(?:复数(?:形式)?|过去式(?:和过去分词)?|过去分词|现在分词|第三人称单数(?:现在式|形式)?|比较级|最高级)$/;

// ECDICT contains some misspelled degree-form headwords (e.g. "hareiest",
// labelled as the superlative of hardy). Only veto evidence; never derive a
// lemma from a spelling or apply this regularity to irregular plurals/verbs.
function plausibleDegree(clicked:string,base:string,superlative:boolean){
 const word=normalize(clicked.trim()).toLowerCase(), ending=superlative?'est':'er';
 if(word===base+ending || (base.endsWith('e')&&word===base.slice(0,-1)+ending) ||
    (base.endsWith('y')&&word===base.slice(0,-1)+'i'+ending) ||
    (/[aeiou][bdgklmnprstz]$/.test(base)&&word===base+base.slice(-1)+ending)) return true;
 const exceptions:Readonly<Record<string,readonly [string,string][]>>={
  good:[['better','best']], well:[['better','best']], bad:[['worse','worst']], badly:[['worse','worst']],
  many:[['more','most']], much:[['more','most']], little:[['less','least']],
  far:[['farther','farthest'],['further','furthest']], old:[['elder','eldest']],
 };
 return Object.hasOwn(exceptions,base) && exceptions[base].some(pair=>pair[superlative?1:0]===word);
}

export function verifiedChineseGlossLemma(surface:string, language:Language, definitions:readonly string[]):string|undefined{
 return uniqueLemma(surface,definitions,gloss=>{
  const match=/^(?:(?:n|v|vt|vi|adj|adv|pron|det|num)\.\s*)?([\p{Script=Latin}\p{M}'-]+)\s*的\s*([^\n。]+)[。.]?$/u.exec(gloss);
  if(!match)return;
  const [,word,suffix]=match;
  const form=simplifyFormLabel(suffix.replace(/\.$/,''));
  if(language==='en' && (form==='比较级'||form==='最高级') && !plausibleDegree(surface,word,form==='最高级'))return;
  if(language==='es'?zhEsForm.test(form)||zhEsPerson.test(form)||zhEsApocope.test(form):zhEnForm.test(form))return word;
 });
}

// Some exact English glosses for Spanish apocopes already contain both the
// grammar and the intended sense. Splitting these is safer than inheriting
// *all* the senses of a lemma whose independent meanings might not apply.
export function separateEnglishApocopeGloss(surface:string,language:Language,gloss:string):{definition:string;formNote:string}|undefined {
 if(language!=='es') return;
 const raw=normalize(gloss.trim());
 const match=/^((?:\([^()\r\n]{1,100}\) )?apocopic form of ([\p{Script=Latin}\p{M}'-]+))(?:; +(.+)| \(“([^“”()\r\n]+)”\))$/u.exec(raw);
 if(!match) return;
 const [,formNote,lemma,afterSemicolon,inQuotes]=match;
 // Reuse the relation validator for grammar, language, clicked headword and
 // reference spelling, including normalization and no self-references.
 if(verifiedDictionaryLemma(surface,language,[formNote])!==lemma) return;
 const definition=(afterSemicolon??inQuotes).trim();
 if(!definition||!/[a-z]/i.test(definition)) return;
 return {definition,formNote};
}

export function separateChineseApocopeGloss(surface:string,language:Language,gloss:string):{definition:string;formNote:string}|undefined {
 if(language!=='es') return;
 const match=/^([\p{Script=Latin}\p{M}'-]+)\s+\(“([^“”()\r\n]+)”\)\s*的\s*(短尾形式|省尾形|[词詞]尾省略形式)$/u.exec(normalize(gloss.trim()));
 if(!match) return;
 const [,lemma,quoted,form]=match;
 const formNote=lemma+'的'+form,definition=quoted.trim();
 if(!/\p{Script=Han}/u.test(definition)||verifiedChineseGlossLemma(surface,language,[formNote])!==lemma) return;
 return {definition,formNote};
}


/** Parse one already attested Spanish relation without globally picking a lemma.
 * Never treat lexical text, an apocope, or letters alone as a synonym. */
export function spanishFormReference(surface:string,gloss:string,language:'en'|'zh'){
 const lemma=(language==='zh'?verifiedChineseGlossLemma:verifiedDictionaryLemma)(surface,'es',[gloss]);
 if(!lemma)return;
 const raw=normalize(gloss.trim());
 const label=language==='zh'
  ?simplifyFormLabel(raw.slice(raw.indexOf('的')+1).trim().replace(/[。.]$/,''))
  :raw.replace(/^\([^()]{1,100}\)\s+/,'').split(' of ')[0];
 const nominal=language==='zh'?/^(?:(?:阴性|阳性)(?:单数|复数)|复数)$/.test(label):esNominalForm.test(label);
 const verb=language==='zh'?zhEsPerson.test(label)||/^(?:过去(?:时)?分词|动名词)$/.test(label):esVerbForm.test(label);
 if(!nominal&&!verb)return;
 return {lemma,label,kind:verb?'verb' as const:'nominal' as const};
}
