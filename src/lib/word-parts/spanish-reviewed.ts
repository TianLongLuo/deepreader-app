// Hand-reviewed modern word families (original bilingual teaching copy). Each line
// is ONE attested analysis, not a productive rule to run against unknown words.
import type {FamilyWord, Gloss, WordPart, WordPartsGuide} from './types';

const affixes: Record<string, Gloss> = {
  'des-':['反向；去除','undo or remove'], 'des-:not':['不；缺乏','not; lacking'],
  'in-':['不；非','not'], 'im-':['不；非','not'], 'ir-':['不；非','not'], 'i-':['不；非','not'],
  're-':['再；重新','again'], 'pre-':['事先','beforehand'], 'pos-':['之后','after'],
  'sub-':['下；次级','under or secondary'], 'sobre-':['过度','too much'], 'sobre-:above':['在上方','above'],
  'super-:large':['大型','large'], 'inter-':['在……之间','between'], 'anti-':['反对；防','against'],
  'a-':['非；不','not'], 'macro-':['大范围','large scale'], 'micro-':['小范围','small scale'],
  'hiper-':['超出','beyond'], 'tele-':['远程','at a distance'], '-ante':['行动者','one who acts'],
  'auto-':['自己','self'], 'co-':['共同','jointly'], 'contra-':['反；对抗','counter'],
  'multi-':['多','many'], 'semi-':['半','half'], 'mono-':['单一','one'], 'trans-':['跨越','across'],
  'bi-':['两个','two'], 'extra-':['在……之外','outside'],
  '-ación':['动作或结果','action or result'], '-ción':['动作或结果','action or result'],
  '-ión':['动作或结果','action or result'], '-cción':['动作或结果','action or result'],
  '-miento':['动作或结果','action or result'], '-imiento':['动作或结果','action or result'],
  '-imiento:state':['状态','state'], '-amiento':['动作或结果','action or result'],
  '-idad':['性质','quality'], '-dad':['性质','quality'], '-eza':['性质','quality'],
  '-ura':['性质或结果','quality or result'], '-anza':['行为或状态','action or state'],
  '-dor':['做此事的人或工具','doer or device'], '-ador':['做此事的人或工具','doer or device'],
  '-edor':['做此事的人或工具','doer or device'], '-idor':['做此事的人或工具','doer or device'],
  '-ado':['已……的','in the resulting state'],
  '-or':['做此事的人或工具','doer or device'],
  '-tor':['做此事的人','doer'], '-ero':['从业者','worker'], '-ería':['店铺或行业','shop or trade'],
  '-ista':['从事者；支持者','practitioner or supporter'], '-ismo':['思想或活动','movement or activity'],
  '-oso':['富有……的','full of'], '-al':['与……有关的','relating to'], '-ar':['与……有关的','relating to'],
  '-ino':['与……有关的','related to'], '-ano':['与……有关的','related to'],
  '-able':['可……的','can be'], '-ible':['可……的','can be'],
  '-izar':['使成为','make or turn into'], '-ificar':['使成为','make or turn into'],
  '-mente':['以……方式','in a manner'], '-ista:adj':['持此立场的','supporting'],
};

const families = `
@conectar|连接|connect
des- @conectar|断开连接|disconnect
re- @conectar|重新连接|reconnect
*conect -able|可连接的|connectable
*conect -or|连接器|connector
des- *conect -ado|断开连接的|disconnected

@posible|可能的|possible
im- @posible|不可能的|impossible
*posibil -idad|可能性|possibility
im- *posibil -idad|不可能性|impossibility

@decorar|装饰|decorate
*decor -ación|装饰|decoration
*decor -ador|装饰师|decorator
re- @decorar|重新装饰|redecorate

@igual|相同的；平等的|equal
des-:not @igual|不相等的|unequal
@igual -dad|平等|equality
des-:not @igual -dad|不平等|inequality

@mar|海|sea
@mar -ino|海洋的|marine
sub- @mar -ino|水下的；潜艇|underwater; submarine

@reversible|可逆的|reversible
ir- @reversible|不可逆的|irreversible
*reversibil -idad|可逆性|reversibility
ir- *reversibil -idad|不可逆性|irreversibility

@leer|读|read
re- @leer|重读|reread
*lect -or|读者|reader
*lect -ura|阅读|reading
re- *lect -ura|重读|rereading

@escribir|写|write
re- @escribir|重写|rewrite
*escrit -or|作家|writer
*escrit -ura|书写|writing
re- *escrit -ura|重写|rewriting

@hacer|做|do
des- @hacer|撤销；解开|undo
re- @hacer|重做|redo


@orden|秩序|order
des-:not @orden|混乱|disorder
@orden -amiento|整理；排列|ordering
re- @orden -amiento|重新排列|reordering

@organizar|组织|organize
re- @organizar|重组|reorganize
des- @organizar|打乱|disorganize
*organiz -ación|组织|organization
re- *organiz -ación|重组|reorganization
*organiz -ador|组织者|organizer

@formar|形成|form
*form -ación|形成；培养|formation; training
*form -ador|培训者|trainer

@usar|使用|use
*us -able|可使用的|usable
@uso|使用|use
des-:not @uso|停用|disuse

@utilizar|利用|use
re- @utilizar|再利用|reuse
*utiliz -ación|利用|use
re- *utiliz -ación|再利用|reuse
*utiliz -able|可利用的|usable

@educar|教育|educate
*educ -ación|教育|education
*educ -ador|教育者|educator
re- @educar|再教育|reeducate

@enseñar|教|teach
*enseñ -anza|教学|teaching

@trabajar|工作|work
*trabaj -ador|劳动者|worker

@investigar|研究；调查|research; investigate
*investig -ación|研究；调查|research; investigation
*investig -ador|研究者|researcher

@observar|观察|observe
*observ -ación|观察|observation
*observ -ador|观察者|observer
*observ -able|可观察的|observable

@comparar|比较|compare
*compar -ación|比较|comparison
*compar -able|可比较的|comparable
in- *compar -able|无可比拟的|incomparable

@preparar|准备|prepare
*prepar -ación|准备|preparation
*prepar -ador|教练；培训者|trainer

@programar|编程；安排|program; schedule
re- @programar|重新编程；改期|reprogram; reschedule
*program -ación|编程；节目安排|programming
*program -ador|程序员|programmer
*program -able|可编程的|programmable

@cargar|装载；充电|load; charge
des- @cargar|卸下；下载|unload; download
re- @cargar|重新装载；充电|reload; recharge
sobre- @cargar|使超载|overload
*carg -ador|装载者；充电器|loader; charger

@activar|使运作|activate
des- @activar|停用|deactivate
re- @activar|重新激活|reactivate
*activ -ación|激活|activation
des- *activ -ación|停用|deactivation
re- *activ -ación|重新激活|reactivation

@montar|装配|assemble
des- @montar|拆卸|dismantle
*mont -ador|装配工|assembler

@pagar|支付|pay
pre- @pagar|预付|pay in advance
*pag -ador|付款人|payer
im- *pag -able|贵得付不起的；无价的|unaffordable; priceless

@vender|卖|sell
re- @vender|转卖|resell
*vend -edor|卖家|seller
re- *vend -edor|转售商|reseller

@producir|生产|produce
sobre- @producir|生产过量|overproduce
*produc -ción|生产|production
sobre- *produc -ción|生产过剩|overproduction
*produc -tor|生产者|producer
co- *produc -ción|联合制作|coproduction

@construir|建造|build
re- @construir|重建|rebuild
*construc -ción|建设|construction
re- *construc -ción|重建|reconstruction
*construc -tor|建造者|builder

@visible|看得见的|visible
in- @visible|看不见的|invisible
*visibil -idad|可见度|visibility
in- *visibil -idad|不可见性|invisibility

@legal|合法的|legal
i- @legal|非法的|illegal
@legal -idad|合法性|legality
i- @legal -idad|违法性|illegality
@legal -izar|使合法化|legalize

@regular|规则的|regular
ir- @regular|不规则的|irregular
@regular -idad|规律性|regularity
ir- @regular -idad|不规则性|irregularity

@responsable|负责的|responsible
ir- @responsable|不负责任的|irresponsible
*responsabil -idad|责任|responsibility
ir- *responsabil -idad|不负责任|irresponsibility

@feliz|快乐的|happy
in- @feliz|不快乐的|unhappy
*felic -idad|幸福|happiness
in- *felic -idad|不幸|unhappiness

@útil|有用的|useful
in- @útil|无用的|useless
*util -idad|用处|usefulness
in- *util -idad|无用|uselessness

@capaz|有能力的|capable
in- @capaz|无能力的|incapable
*capac -idad|能力|capacity
in- *capac -idad|无能力|inability

@activo|活跃的|active
in- @activo|不活跃的|inactive
hiper- @activo|过度活跃的|hyperactive
*activ -idad|活动|activity
in- *activ -idad|不活动|inactivity

@seguro|安全的；有把握的|safe; sure
in- @seguro|不安全的；没把握的|unsafe; unsure
*segur -idad|安全|safety
in- *segur -idad|不安全；不确定|insecurity

@claro|清晰的|clear
*clar -idad|清晰|clarity
*clar -ificar|澄清|clarify

@real|真实的|real
ir- @real|不真实的|unreal
@real -idad|现实|reality
@real -ista|现实主义者|realist
@real -ismo|现实主义|realism

@rico|富有的|rich
*riqu -eza|财富|wealth
@pobre|贫穷的|poor
*pobr -eza|贫困|poverty
@triste|悲伤的|sad
*trist -eza|悲伤|sadness
@bello|美丽的|beautiful
*bell -eza|美|beauty

@nación|国家|nation
*nacion -al|国家的|national
inter- *nacion -al|国际的|international
multi- *nacion -al|跨国的|multinational
trans- *nacion -al|跨国界的|transnational
*nacion -al -idad|国籍|nationality
*nacion -al -ismo|民族主义|nationalism
*nacion -al -ista|民族主义者|nationalist

@cultura|文化|culture
*cultur -al|文化的|cultural
inter- *cultur -al|跨文化的|intercultural
multi- *cultur -al|多元文化的|multicultural

@social|社会的|social
anti- @social|反社会的|antisocial
@social -ismo|社会主义|socialism
@social -ista|社会主义者|socialist

@historia|历史|history
pre- @historia|史前时期|prehistory
@escolar|学校的|school-related
pre- @escolar|学龄前的|preschool
extra- @escolar|课外的|extracurricular
@mercado|市场|market
super-:large @mercado|超级市场|supermarket

@control|控制|control
auto- @control|自控|self-control
@control -able|可控制的|controllable
in- @control -able|不可控制的|uncontrollable

@estimar|估计；看重|estimate; value
sub- @estimar|低估|underestimate
sobre- @estimar|高估|overestimate
*estim -ación|估计；看重|estimate; esteem
@estima|尊重；珍视|esteem
auto- @estima|自尊|self-esteem

@valor|价值|value
@valor -ación|估价；评价|valuation
re- @valor -ación|重新评价|reassessment
sobre- @valorar|高估|overvalue
sub- @valorar|低估|undervalue

@autor|作者|author
co- @autor|合著者|coauthor
@ataque|攻击|attack
contra- @ataque|反击|counterattack

@final|决赛；结尾|final
semi- @final|半决赛|semifinal
semi- @final -ista|半决赛选手|semifinalist
@final -ista|决赛选手|finalist

@color|颜色|color
multi- @color|多色的|multicolored
bi- @color|双色的|two-colored
mono- @color|单色的|single-colored

@peligro|危险|danger
*peligr -oso|危险的|dangerous
@fama|名声|fame
*fam -oso|著名的|famous
@lluvia|雨|rain
*lluvi -oso|多雨的|rainy
@ruido|噪声|noise
*ruid -oso|吵闹的|noisy
@montaña|山|mountain
*montañ -oso|多山的|mountainous

@flor|花|flower
@flor -ista|花商|florist
@jardín|花园|garden
*jardin -ero|园丁|gardener
*jardin -ería|园艺|gardening
@zapato|鞋|shoe
*zapat -ero|鞋匠|shoemaker
*zapat -ería|鞋店|shoe shop
@libro|书|book
*libr -ero|书商|bookseller
*libr -ería|书店|bookshop
@arte|艺术|art
*art -ista|艺术家|artist
@deporte|体育运动|sport
*deport -ista|运动员|athlete

@comprender|理解|understand
*comprens -ible|可理解的|understandable
in- *comprens -ible|难以理解的|incomprehensible
*comprens -ión|理解|understanding
in- *comprens -ión|不理解|lack of understanding

@interpretar|解释；诠释|interpret
re- @interpretar|重新诠释|reinterpret
*interpret -ación|解释；演绎|interpretation
re- *interpret -ación|重新诠释|reinterpretation
*interpret -able|可作解释的|interpretable

@perdonar|原谅|forgive
*perdon -able|可原谅的|forgivable
im- *perdon -able|不可原谅的|unforgivable

@aceptar|接受|accept
*acept -able|可接受的|acceptable
in- *acept -able|不可接受的|unacceptable
*acept -ación|接受|acceptance

@admitir|准许；承认|admit
*admis -ible|可接受的；可采纳的|admissible
in- *admis -ible|不可接受的|inadmissible
*admis -ión|接纳；准入|admission

@explicar|解释|explain
*explic -ación|解释|explanation
*explic -able|能解释的|explainable
in- *explic -able|难以解释的|inexplicable

@medir|测量|measure
*medi -ción|测量|measurement
*med -idor|计量器|meter

@traducir|翻译|translate
*traduc -ción|翻译|translation
*traduc -tor|译者|translator
*traduc -ible|可翻译的|translatable
in- *traduc -ible|不可翻译的|untranslatable

@votar|投票|vote
*vot -ación|投票表决|voting
*vot -ante|投票者|voter
@visitar|访问|visit
*visit -ante|访客|visitor
@participar|参加|take part
*particip -ante|参与者|participant
*particip -ación|参与|participation
@esperar|期待|hope
*esper -anza|希望|hope
des-:not *esper -anza|绝望|hopelessness

@memoria|记忆|memory
*memor -izar|记住|memorize
*memoriz -ación|记忆；熟记|memorization

@personal|个人的|personal
inter- @personal|人际的|interpersonal
im- @personal|非个人的|impersonal
@personal -idad|个性|personality
@personal -izar|使个性化|personalize

@normal|正常的|normal
a- @normal|不正常的|abnormal
@normal -idad|正常状态|normality
@normal -izar|使恢复正常|normalize

@consciente|有意识的|conscious
in- @consciente|无意识的|unconscious
@dependiente|依赖的|dependent
in- @dependiente|独立的|independent
inter- @dependiente|相互依赖的|interdependent
@dependencia|依赖|dependence
in- @dependencia|独立|independence
inter- @dependencia|相互依赖|interdependence

@económico|经济的|economic
macro- @económico|宏观经济的|macroeconomic
micro- @económico|微观经济的|microeconomic
@economía|经济；经济学|economy; economics
macro- @economía|宏观经济学|macroeconomics
micro- @economía|微观经济学|microeconomics
@texto|文本|text
hiper- @texto|超文本|hypertext


@visión|视觉|vision
tele- @visión|电视|television
@trabajo|工作|work
tele- @trabajo|远程工作|remote work
@medicina|医学；医疗|medicine
tele- @medicina|远程医疗|telemedicine


@ciudad|城市|city
@ciudad -ano|市民；公民|citizen
@territorio|领土；区域|territory
*territori -al|领土的；区域的|territorial
extra- *territori -al|领土之外的|extraterritorial
@continente|大陆|continent
*continent -al|大陆的|continental
inter- *continent -al|洲际的|intercontinental
trans- *continent -al|横跨大陆的|transcontinental

@guerra|战争|war
pos- @guerra|战后时期|postwar period
anti- @guerra|反战的|antiwar
@individual|个体的|individual
@individual -ismo|个人主义|individualism
@individual -ista|个人主义者|individualist
@violencia|暴力|violence
anti- @violencia|反暴力的|anti-violence
@virus|病毒|virus
anti- @virus|防病毒的；杀毒软件|antivirus

`.trim();

type Family = {anchor: FamilyWord; rows: {word:string; gloss: Gloss; pieces: string[]}[]};
function buildIndex(): ReadonlyMap<string, WordPartsGuide> {
  const groups: Family[] = [];
  for (const line of families.split('\n')) {
    if (!line) continue;
    const [pattern, zh, en] = line.split('|');
    if (pattern.startsWith('@') && !pattern.includes(' ')) {
      groups.push({anchor:{word:pattern.slice(1),gloss:[zh,en]}, rows:[]});
      continue;
    }
    const pieces = pattern.split(' ');
    const word = pieces.map(token => token.split(':')[0].replace(/^[@*-]|-$/g, '')).join('');
    groups[groups.length - 1].rows.push({word,gloss:[zh,en],pieces});
  }
  const result = new Map<string, WordPartsGuide>();
  for (const {anchor, rows} of groups) {
    const family = [anchor, ...rows.map(({word,gloss}) => ({word,gloss}))];
    for (const {word,gloss,pieces} of rows) {
      if (result.has(word)) throw new Error('Duplicate reviewed headword: ' + word);
      const parts: WordPart[] = pieces.map(token => {
        if (token.startsWith('*') || token.startsWith('@')) {
          return {text:token.slice(1),kind:token[0] === '*' ? 'root' : 'base',gloss:anchor.gloss,
            family:family.filter(member => member.word !== word).slice(0,5)};
        }
        const affix = affixes[token];
        if (!affix) throw new Error('Missing reviewed affix gloss: ' + token);
        return {text:token.split(':')[0],kind: token[0] === '-' ? 'suffix' : 'prefix',gloss:affix};
      });
      result.set(word,{lemma:word,parts,meaning:gloss,source:'editorial'});
    }
  }
  return result;
}
const exact = buildIndex();
const headwords = Object.freeze(Array.from(exact.keys()).sort());
export function spanishReviewedHeadwords(): readonly string[] { return headwords; }
/** Exact entries only; the evidence resolver owns attested lemma traversal. */
export function lookupSpanishReviewed(raw: string): WordPartsGuide | null {
  return exact.get(raw.normalize('NFC').trim().toLowerCase()) ?? null;
}
