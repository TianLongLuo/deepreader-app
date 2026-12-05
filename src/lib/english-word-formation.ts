import type {WordFormationEvidence} from '@/types/reading-tools';

type Gloss = readonly [zh: string, en: string];
// Short, original teaching notes for combining forms and non-concatenative
// examples. Exact headwords only; these are not a suffix-stripping algorithm.
const teaching: ReadonlyMap<string, Gloss> = new Map<string, Gloss>([
  ['bonuses',['bonus（奖金） + -es（名词复数）','bonus (extra reward) + -es (noun plural)']],
  ['portable',['port（携带） + -able（可以…的）','port (carry) + -able (can be)']],
  ['predict',['pre-（预先） + dict（说）','pre- (before) + dict (say)']],
  ['inspect',['in-（向内） + spect（看）','in- (into) + spect (look)']],
  ['disrupt',['dis-（分开） + rupt（打破）','dis- (apart) + rupt (break)']],
  ['audible',['aud（听） + -ible（可以…的）','aud (hear) + -ible (can be)']],
  ['manuscript',['manu（手） + script（书写）','manu (hand) + script (write)']],
  ['transport',['trans-（跨越） + port（运送）','trans- (across) + port (carry)']],
  ['export',['ex-（向外） + port（运送）','ex- (out) + port (carry)']],
  ['import',['im-（向内） + port（运送）','im- (in) + port (carry)']],
  ['biology',['bio-（生命） + -logy（学科）','bio- (life) + -logy (study of)']],
  ['geology',['geo-（地球） + -logy（学科）','geo- (earth) + -logy (study of)']],
  ['geography',['geo-（地球） + -graphy（描写、记录）','geo- (earth) + -graphy (description)']],
  ['biography',['bio-（生命） + -graphy（书写）','bio- (life) + -graphy (writing)']],
  ['autobiography',['auto-（自己） + biography（传记）','auto- (self) + biography (life story)']],
  ['telegraph',['tele-（远距离） + -graph（书写、记录）','tele- (at a distance) + -graph (write)']],
  ['telephone',['tele-（远距离） + -phone（声音）','tele- (at a distance) + -phone (sound)']],
  ['telescope',['tele-（远距离） + -scope（观察仪器）','tele- (at a distance) + -scope (viewing instrument)']],
  ['microscope',['micro-（微小） + -scope（观察仪器）','micro- (small) + -scope (viewing instrument)']],
  ['microphone',['micro-（微小） + -phone（声音）','micro- (small) + -phone (sound)']],
  ['bicycle',['bi-（二） + cycle（轮）','bi- (two) + cycle (wheel)']],
  ['bilingual',['bi-（二） + lingu（语言） + -al（…的）','bi- (two) + lingu (language) + -al (relating to)']],
  ['submarine',['sub-（在…下面） + marine（海的）','sub- (under) + marine (of the sea)']],
  ['rewrite',['re-（重新） + write（写）','re- (again) + write']],
  ['unlikely',['un-（不） + likely（可能的）','un- (not) + likely']],
  ['unhappy',['un-（不） + happy（快乐的）','un- (not) + happy']],
  ['happiness',['happy（快乐的，y 变 i） + -ness（状态）','happy (y changes to i) + -ness (state)']],
  ['unhappiness',['unhappy（不快乐的，y 变 i） + -ness（状态）','unhappy (y changes to i) + -ness (state)']],
  ['beautiful',['beauty（美，y 变 i） + -ful（充满…的）','beauty (y changes to i) + -ful (full of)']],
]);

const prefixes: Record<string,Gloss> = {
  non:['非','not'], un:['否定或逆转','not or reverse'], mis:['错误地','wrongly'], pre:['在…之前','before'],
  re:['再、重新','again'], post:['在…之后','after'], over:['过度或在…之上','too much or above'],
  under:['不足或在…之下','too little or below'], inter:['在…之间','between'], sub:['下位、次一级或接近','under, secondary or near'],
};
const suffixes: Record<string,Gloss> = {
  ness:['性质、状态','quality or state'], less:['没有…的','without'], ful:['充满…的','full of'], ly:['构成副词','forms an adverb'],
  able:['可…的或具有…特性的','can be or has the quality of'], ism:['思想、做法或现象','doctrine, practice or phenomenon'], ist:['从事或信奉…的人','practitioner or adherent'],
  ment:['行为、状态或结果','action, state or result'], ship:['身份、关系或技能','status, relation or skill'],
  hood:['身份或时期','state or period'], ize:['使成、变成','make or become'], ise:['使成、变成','make or become'],
};
const forms: Record<Extract<WordFormationEvidence,{kind:'inflection'}>['form'], Gloss> = {
  plural:['名词复数','noun plural'], past:['过去式','past tense'], pastParticiple:['过去分词','past participle'],
  pastBoth:['过去式、过去分词','past tense and past participle'], ing:['-ing 形式','-ing form'],
  thirdPerson:['第三人称单数','third-person singular'],
};

export function englishWordFormation(raw:string, language:string, display:'zh'|'en', evidence?:WordFormationEvidence): string | null {
  if (language !== 'en') return null;
  const word=raw.trim().toLowerCase();
  if (!/^[a-z]{1,64}$/.test(word)) return null;
  const i = display === 'zh' ? 0 : 1;
  const local = teaching.get(word);
  if (local) return local[i];
  if (!evidence || evidence.word !== word || !/^[a-z]{1,64}$/.test(evidence.base)) return null;
  const glossed=(part:string, gloss:Gloss)=>display==='zh' ? part+'（'+gloss[0]+'）' : part+' ('+gloss[1]+')';
  const {base}=evidence;
  if (evidence.kind==='derivation') {
    const {type,affix}=evidence, prefix=type==='prefix', table=prefix?prefixes:suffixes;
    if (!Object.hasOwn(table,affix) || (prefix?affix+base:base+affix)!==word) return null;
    return prefix?glossed(affix+'-',table[affix])+' + '+base : base+' + '+glossed('-'+affix,table[affix]);
  }
  if (evidence.kind!=='inflection' || !Object.hasOwn(forms,evidence.form)) return null;
  const form=forms[evidence.form], suffix=word.startsWith(base)?word.slice(base.length):'';
  const candidates=evidence.form==='ing'?['ing']:['plural','thirdPerson'].includes(evidence.form)?['s','es']:['ed','d'];
  return candidates.includes(suffix)?base+' + '+glossed('-'+suffix,form):base+' → '+glossed(word,form);
}
