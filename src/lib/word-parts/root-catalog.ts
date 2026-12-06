import type { FamilyWord, Gloss, WordPart, WordPartsGuide } from './types';
import { rootEntries, type RootEntry } from './root-entries';
import { additionalRootEntries } from './root-entries-extra';
import { rootFamilies } from './root-families';

const lexicon = new Map<string, RootEntry>();
for (const row of [...rootEntries, ...additionalRootEntries]) {
  if (lexicon.has(row[0])) throw new Error('Duplicate editorial headword: ' + row[0]);
  lexicon.set(row[0], row);
}

// These keys are chosen explicitly in each entry. In particular, negative in-
// and directional in- are NOT inferred from the spelling of a user's word.
const components: Record<string, Gloss> = {
  'at-':['向；朝（ad- 的变体）','toward (a form of ad-)'],
  'auto-':['自己；亲自','self'], 'bi-':['二；双','two'], 'centi-':['百分之一','one hundredth'],
  'com-':['共同；一起','together'], 'con-':['共同；一起','together'],
  'con-:intensive':['这里加强动词意义','here it strengthens the verb'],
  'contra-':['相反；相对','against; opposite'], 'de-:out':['偏离原状','out of the usual state'],
  'de-:complete':['彻底','thoroughly'], 'de-:remove':['除去','remove'], 'de-:undo':['拆除；逆转','undo; take apart'],
  'di-':['分开；转开','apart; aside'], 'dis-':['分开；离开','apart; away'],
  'dis-:not':['不','not'], 'en-':['使成为；使实行','put into effect'], 'dis-:undo':['取消；失去','reverse; take away'], 'e-':['向外（ex- 的变体）','out (a form of ex-)'],
  'endo-':['内部','inside'], 'ex-':['向外','out; outward'], 'homo-':['相同','same'],
  'im-:in':['进入（in- 的变体）','in; into'], 'im-:on':['在…之上','on; upon'],
  'in-':['向内；进入','in; into'], 'in-:not':['不；非','not'], 'infra-':['在…之下','below'],
  'inter-':['在…之间','between'], 'intro-':['向内','inward'], 'ir-':['不（in- 在 r 前的变体）','not (in- before r)'],
  'kilo-':['千','one thousand'], 'mega-':['大；强','large; strong'], 'mis-':['错误地','wrongly'],
  'mono-':['一；单一','one'], 'multi-':['多','many'], 'op-':['对着；反对（ob- 的变体）','against (a form of ob-)'],
  'over-':['过度','too much'], 'over-:replace':['在原有内容上覆盖','over existing material'],
  'peri-':['环绕；绕过','around'], 'post-':['在…之后','after'], 'pre-':['提前','before'],
  'pro-':['向前','forward'], 're-':['重新；再','again'], 're-:back':['回；向后','back'],
  'retro-':['往回；向后','backward'], 'sub-':['在…之下','under'], 'sub-:away':['从中减去','away from'],
  'sup-':['向下（sub- 的变体）','down (a form of sub-)'], 'super-':['在…上方','over; above'],
  'sym-':['一起（syn- 的变体）','together (a form of syn-)'], 'syn-':['一起；同时','together'],
  'trans-':['跨越；从一处到另一处','across; from one place to another'],
  'tri-':['三','three'], 'un-':['不','not'], 'uni-':['一；同一','one'],
  '-ability':['可…的性质（-able 的名词形式）','ability or quality (noun form of -able)'],
  '-able':['可…的','able to be'], '-al':['与…有关的','relating to'], '-ar':['具有…特点的','having the character of'],
  '-ary':['具有…性质的','having the character of'], '-ate':['构成动词','forms a verb'],
  '-ation':['过程或结果','process or result'], '-ator':['做…的人','a person who does'],
  '-ence':['状态；集合或结果','state, group, or result'], '-ent':['做…的事物','something that does'],
  '-er':['做…的人或工具','person or thing that does'],
  '-ibility':['可…的性质（-ible 的名词形式）','ability or quality (noun form of -ible)'],
  '-ible':['可…的','able to be'], '-ic':['与…有关的','relating to'], '-ical':['与…有关的','relating to'],
  '-ile':['具有…特性的','having the quality of'], '-ility':['性质（-ile 的名词形式）','quality (noun form corresponding to -ile)'],
  '-ity':['性质','quality'], '-ion':['动作；过程或结果','action, process, or result'], '-ist':['从事…的人','a person who does or studies'],
  '-ition':['行为或结果','action or result'], '-ive':['有…作用的；倾向…的','serving or tending to'],
  '-ivity':['性质（-ive 的名词形式）','quality (noun form corresponding to -ive)'],
  '-ize':['使成为；使发生','make or bring about'], '-ful':['充满…的；有…的','full of; having'], '-ness':['状态或性质','state or quality'], '-less':['没有…的','without'], '-ment':['行为或结果','action or result'],
  '-or':['做…的人或物','person or thing that does'], '-orium':['用于…的场所','a place for'],
  '-ory':['用于…的；与…相关的','serving for; relating to'], '-ous':['具有…特点的','having the quality of'],
  '-ual':['与…有关的','relating to'], '-ulous':['倾向于…的','inclined to'], '-ure':['行为、状态或结果','action, state, or result'],
  '-y':['状态或结果','state or result'],

  '-ism':['做法或观念','practice or belief'], '-logist':['研究…的专业人员','specialist in a field of study'],
  '-iatry':['医学治疗；医学专科','medical treatment or specialty'],
  claustro:['封闭的空间','enclosed space'], arachno:['蜘蛛','spider'], acro:['高处','height'],
  techno:['技术','technology'], xeno:['外来的；陌生的','foreign; unfamiliar'],
  analysis:['分析','analysis'], active:['起作用的','acting on or affecting'],
  aque:['水（aqua 的变体）','water (a form of aqua)'], aqui:['水','water'], baro:['压力','pressure'],
  giver:['给予者','someone who gives'], free:['没有…的；不受…约束的','free from'], team:['团队','team'], place:['场所','place'],
  book:['书','book'], chip:['芯片','chip'], conference:['会议','meeting'], coni:['球果','cone'],
  copy:['复制；副本','copy'], degradable:['可降解的','able to break down'], diversity:['多样性','variety'],
  dynamics:['动力学','the study of forces and change'], eco:['生物与环境','organisms and their environment'],
  electric:['电的','relating to electricity'], hand:['手','hand'], manu:['手','hand'], motor:['马达；发动机','engine'],
  organism:['生物；有机体','living thing'], pedo:['脚；步行','foot; walking'], physics:['物理学','physics'],
  power:['动力','power'], sensitive:['敏感的','sensitive'], ship:['船','ship'], speedo:['速度（speed + 连接元音 o）','speed (with linking o)'],
  sphere:['球；范围','sphere; region'], stat:['使保持稳定的装置','a device that holds something steady'],
  stetho:['胸部','chest'], synthesis:['合成','putting together'], therapy:['治疗','treatment'], type:['打字','type'],
  via:['道路','road'], zoo:['动物','animal'],
};

const baseLabels: Readonly<Record<string, Gloss>> = {
  abandon:['抛下','leave behind'], adjust:['调节','alter to fit'], accomplish:['完成','carry out'],
  accessible:['进得去、用得上','reachable; usable'], hesitate:['犹豫','hold back'], displace:['挪开','move out of place'],
  encourage:['鼓劲','give courage'], recruit:['招募','enlist'],
  tone:['音调','tone'], deaf:['听不见的','unable to hear'],
  volunteer:['志愿者；自愿参与','volunteer; offer freely'], voluntary:['自愿的','done by choice'],
  spectacle:['景象；这里含词根 spect（看）','striking sight; contains spect (look)'],
  structure:['结构（含 struct，建造）','structure (struct: build)'], position:['位置（pos：放置）','position (pos: place)'],
  credit:['信誉；信任（cred：相信）','trust or standing (cred: believe)'],
  audio:['声音；音频','sound; recorded sound'], visual:['视觉的','relating to sight'], vision:['视觉','sight'],
  fragment:['碎片；片段','a broken piece'], contact:['接触','physical contact'], linguist:['语言学家','a language scholar'],
  chronology:['时间顺序','time order'], cycle:['轮；循环','wheel; cycle'], read:['阅读','read'],
  write:['写','write'], build:['建造','build'], form:['形状；使成形','shape; give shape to'], press:['压','press'],
};
const otherBases = new Set('analysis active believe care use help hope act work giver free team place book chip conference copy degradable diversity dynamics electric hand motor organism physics power sensitive ship sphere synthesis therapy type'.split(' '));
const families = new Map<string, { gloss: Gloss; examples: readonly FamilyWord[] }>();
for (const [forms, gloss, headwords] of rootFamilies) {
  const examples = headwords.split(' ').map(word => {
    const row = lexicon.get(word);
    if (!row) throw new Error('Missing root family example: ' + word);
    return {word, gloss: [row[2], row[3]] as Gloss};
  });
  for (const form of forms.split(' ')) {
    if (families.has(form)) throw new Error('Duplicate root family label: ' + form);
    families.set(form, {gloss, examples});
  }
}

const stories: Readonly<Record<string, Gloss>> = {
  // AHD entries for devastate/vast/waste and Collins (devastate: intensive de-).
  // https://www.ahdictionary.com/word/search.html?q=devastate
  // https://www.collinsdictionary.com/us/dictionary/english/devastate
  devastation:['拉丁语 vastus 指荒芜；现代 vast 通常指广阔。','Latin vastus meant desolate; modern vast usually means immense.'],
  devastate:['这里的 vast 保留拉丁语「荒芜」的旧义。现代 vast 指「广阔的」；devastate 也可形容感情上受到重创。','This root recalls desolate land, not the modern sense of vast (immense). Devastate can also mean to shatter someone emotionally.'],
  // https://dictionary.cambridge.org/dictionary/english/tone-deaf
  'tone-deaf':['字面是分不清音高；比喻察觉不到他人的感受或当下的气氛。','Literally about pitch; figuratively, insensitive to how others feel or what the situation calls for.'],
  // Cf. Latin spectaculum and its spectacul- stem: https://logeion.uchicago.edu/spectaculum
  // and https://www.etymonline.com/word/spectacular . Our examples/notes are editorial.
  spectacular:['词基是 spectacle（引人注目的景象）。在 -ar 前用拉丁词干形式 spectacul-；不是 spect 加上一个通用的 -acular。','The base is spectacle, a striking sight. Before -ar it takes the Latin stem form spectacul-; -acular is not a general suffix to reuse.'],
  irreversible:['从 reverse 到 reversible，末尾的 e 脱落。ir- 是否定前缀 in- 在 r 前的形式：不能逆转。','Reverse loses its final e before -ible. Negative in- takes the form ir- before r: not reversible.'],
  reversible:['reverse 去掉末尾的 e，再接 -ible，表示可以反转或恢复。','Reverse drops its final e before -ible: able to be reversed or undone.'],
  incredible:['既可表示字面上的「难以相信」，也常作赞叹语，表示好到令人惊叹。','The literal sense is hard to believe; in praise, it often just means amazingly good.'],
  introduce:['同一个「引导」词根在 introduce 中写作 duc（词尾为 duce），在 introduction 中写作 duct。','The lead/bring root appears as duc (word-final duce) here and as duct in introduction.'],
  introduction:['introduce 中的 duc 在 introduction 里写成 duct；这里的「引入」可以是把人、事物或话题介绍进来。','Compare introduce with introduction: the duc stem has the form duct in this noun.'],
  transcribe:['动词 transcribe 用 scrib（词尾为 scribe），名词 transcription 用同族形式 script；词根和 trans- 共用一个 s。','Trans- and the root share the written s. The writing root is scrib (word-final scribe) in this verb and script in transcription.'],
  prescription:['比较 prescribe（开处方）和 prescription（处方）：相同的书写词根有 scrib 和 script 两种形式。','Compare prescribe and prescription: the writing root changes from scrib to script.'],
  postpone:['和 position 中的 pos 一样，pon 表示「放置」。把事情放到较后的时间，就是推迟。','Pon and the pos in position both point to placing: put something at a later time.'],
  conduct:['动词可指引导、指挥或传导；名词 conduct 还指「行为举止」，不按「输送」直译。','The verb can refer to directing or carrying through. The noun can mean behavior, rather than anything being carried.'],
  unbelievable:['believe 接 -able 时去掉词尾不发音的 e；un- 否定的是整个 believable。','Believe drops final e before -able; un- negates the whole adjective believable.'],
  believable:['believe 接 -able 时去掉词尾不发音的 e。','Believe drops its silent final e before -able.'],
  reusable:['reuse 接 -able 时去掉词尾不发音的 e。','Reuse drops final e before -able.'],
  transcript:['trans- 和 script 在这个词里共用一个 s；不另加第二个 s。','Trans- and script share a single written s at their boundary in this word.'],
  transmitter:['transmit 接 -er 时要双写最后的 t。','Transmit doubles its final t before -er.'],
  writer:['write 接 -er 时去掉最后的 e。','Write drops its final e before -er.'],
  typewriter:['write 接 -er 时去掉最后的 e；typewriter 指机器，而非打字的人。','Write drops its final e before -er; a typewriter is the machine, not the typist.'],
  structural:['structure 接 -al 时去掉词尾的 e。','Structure drops its final e before -al.'],
  chronology:['chronology 既能指年代学，也常指一件事发生的先后顺序。','Chronology can mean the study of dates or, more commonly, a sequence of events in time.'],
  voluntariness:['voluntary 接 -ness 时，词尾 y 变成 i。','Voluntary changes final y to i before -ness.'],
  xenophobia:['这里的 -phobia 表示对外来者的排斥或敌意，不是临床诊断。','Here -phobia refers to hostility toward outsiders rather than a clinical diagnosis.'],
  chronological:['chronology 变成形容词时，词末 y 被 -ical 取代。','In forming this adjective from chronology, final y is replaced by -ical.'],
};

function partFor(key: string, lemma: string): WordPart {
  const text = key.split(':')[0];
  const family = families.get(key);
  const gloss = baseLabels[key] ?? components[key] ?? family?.gloss;
  if (!gloss) throw new Error('Unknown editorial component: ' + key);
  const kind = text.startsWith('-') ? 'suffix' : text.endsWith('-') ? 'prefix'
    : Object.hasOwn(baseLabels, key) || otherBases.has(key) ? 'base' : 'root';
  return family ? {text, kind, gloss, family: family.examples.filter(x => x.word !== lemma).slice(0, 5)}
    : {text, kind, gloss};
}

// Use exact reviewed headwords only: sport is not s- + port, and a historical
// relationship to a root need not explain a word's everyday meaning. The caller
// resolves independently attested inflections before asking for a base guide.
export function lookupRootGuide(lemma: string): WordPartsGuide | null {
  const row = lexicon.get(lemma);
  if (!row || !row[1]) return null;
  const story = stories[lemma];
  return {lemma, parts: row[1].split(' ').map(key => partFor(key, lemma)), meaning: [row[2], row[3]],
    source: 'editorial', ...(story ? {story} : {})};
}
