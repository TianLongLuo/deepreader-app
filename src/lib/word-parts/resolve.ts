import {lookupRootGuide} from './root-catalog';
import {guideForVerifiedEdge} from './affixes';
import type {Gloss,WordPart,WordPartsGuide,WordPartsOptions} from './types';

const part=(kind:WordPart['kind'],text:string,zh:string,en:string):WordPart=>({kind,text,gloss:[zh,en]});
const prefix=(text:string,zh:string,en:string)=>part('prefix',text,zh,en);
const suffix=(text:string,zh:string,en:string)=>part('suffix',text,zh,en);
const base=(text:string,zh:string,en:string)=>part('base',text,zh,en);
const un=prefix('un-','不','not'), able=suffix('-able','可以…的','can be'), ness=suffix('-ness','状态','state');
const believe=base('believe','相信','accept as true');
const local:ReadonlyMap<string,readonly WordPart[]>=new Map([
 ['unbelievable',[un,believe,able]],['believable',[believe,able]],
 ['disappear',[prefix('dis-','反向','reverses the meaning'),base('appear','出现','come into view')]],
 ['misguided',[prefix('mis-','错误地','wrongly'),base('guided','被引导的','guided')]],
 ['unemployment',[un,base('employment','就业','having a job')]],
 ['impractical',[prefix('im-','不','not'),base('practical','切实可行的','practical')]],
 ['impossibility',[prefix('im-','不','not'),base('possibility','可能性','possibility')]],
 ['irresistible',[prefix('ir-','不','not'),base('resist','抵抗','resist'),suffix('-ible','可…的','able to be')]],
 ['unthinkable',[un,base('think','想','think'),able]],
 ['deactivate',[prefix('de-','解除','undo'),base('activate','激活','activate')]],
 ['deactivation',[prefix('de-','解除','undo'),base('activation','激活','activation')]],
 ['uncharacteristic',[un,base('characteristic','典型的','typical')]],
 ['misunderstand',[prefix('mis-','错误地','wrongly'),base('understand','理解','understand')]],
 ['bilingual',[prefix('bi-','双','two'),part('root','lingu','语言','language'),suffix('-al','…的','relating to')]],
 ['submarine',[prefix('sub-','在…下面','under'),base('marine','海的','of the sea')]],
 ['rewrite',[prefix('re-','重新','again'),base('write','写','write')]],
 ['unhappy',[un,base('happy','快乐','happy')]],['unlikely',[un,base('likely','可能的','probable')]],
 ['happiness',[base('happy','快乐，y 变 i','happy; y changes to i'),ness]],
 ['unhappiness',[un,base('happy','快乐，y 变 i','happy; y changes to i'),ness]],
 ['beautiful',[base('beauty','美，y 变 i','beauty; y changes to i'),suffix('-ful','充满…的','full of')]],
]);
// Small offline shortcut for frequently requested examples, independent of
// dictionary availability. Broad form coverage comes from the offline index.
const shortcuts:Readonly<Record<string,string>>={
 devastated:'devastate', devastates:'devastate', devastating:'devastate', devastations:'devastation',
 constructing:'construct',constructed:'construct',constructs:'construct',constructions:'construction',
 spectators:'spectator', spectacularly:'spectacular', irreversibly:'irreversible',
 incredibly:'incredible', credibly:'credible', unbelievably:'unbelievable',
 predictably:'predictable', predicting:'predict',predicted:'predict', predictions:'prediction',
 transported:'transport', transporting:'transport', transports:'transport', inspectors:'inspector',
 misunderstanding:'misunderstand', misunderstandings:'misunderstand', misunderstood:'misunderstand',
 bonuses:'bonus', disasters:'disaster',
 disappeared:'disappear', disappears:'disappear', disappearing:'disappear',
 involuntarily:'involuntary', uncharacteristically:'uncharacteristic',
 impossibilities:'impossibility', irresistibly:'irresistible', deactivated:'deactivate', deactivating:'deactivate',
};
const stories: Readonly<Record<string,Gloss>>={
 disaster:['早期词义与「不祥的星象」有关；现代英语指灾难，不宜按字面拆。','Once associated with an ill-starred event; today it means a calamity, not a kind of star.'],
 bonus:['bonus 源自拉丁语中表示「好」的词；今天的「奖金」就是额外的奖励。','Bonus comes from a Latin word for “good”; today it can mean an extra reward.'],
};
const silent=new Set(('apple apples applesauce book books water waters table tables happy take took taken taking splash sushi company companies accompany understand understood understanding understandings business businesses busy corner corners relate late later butterfly butter only hardly barely rarely likely through went saw news many never yesterday together cupboard recover return').split(' '));
export const isSuppressedEnglishSurface=(word:string)=>silent.has(word);
const valid=(word:string)=>/^[a-z]{2,45}(?:-[a-z]{1,15})?$/.test(word);
function reviewedGuide(lemma:string):WordPartsGuide|undefined{
 if(Object.hasOwn(stories,lemma))return {lemma,parts:[],source:'editorial',story:stories[lemma]};
 const curated=lookupRootGuide(lemma); if(curated)return curated;
 const parts=local.get(lemma); if(parts)return {lemma,parts,source:'editorial'};
}
// null means deliberately silent; undefined means indexed evidence may matter.
// This only considers the exact surface, never a guessed or shortcut lemma.
export function exactWordPartsDecision(raw:string,language:string):WordPartsGuide|null|undefined{
 if(language!=='en' || !/^[A-Za-z-]+$/.test(raw.trim()))return null;
 const word=raw.trim().toLowerCase();
 return !valid(word)||silent.has(word)?null:reviewedGuide(word);
}
// Preserve the lexical headword and source of the OUTER word. Never strip
// guessed strings or copy the modern gloss of a base onto its derivative.
const adjectiveEndings=new Set(['-able','-ible','-al','-ual','-ive','-ful','-less','-ile','-ous']);
function withReviewedBase(guide:WordPartsGuide, base:string):WordPartsGuide {
 const [stem,ending]=guide.parts;
 if(stem?.kind!=='base' || ending?.kind!=='suffix')return guide;
 const inner=lookupRootGuide(base);
 if(!inner)return guide;
 // A quality noun with a known adjective keeps the spelling of its lemma:
 // audible + -ity, not mechanically aud + -ible + -ity. Leave doubtful
 // senses alone (e.g. incredible often means wonderful); the stories for
 // reversible and irreversible concern spelling, not a shift in sense.
 if((ending.text==='-ity'||ending.text==='-ness') && inner.meaning
    && adjectiveEndings.has(inner.parts.at(-1)?.text??'')
    && (!inner.story || base==='reversible'||base==='irreversible')){
  return {...guide, parts:[{...stem,gloss:inner.meaning},ending]};
 }
 // Reveal a bound root only when its editorial pieces spell the full base
 // and the outer edge preserves it, without flattening complex suffix chains.
 if(guide.lemma!==base+ending.text.slice(1) || inner.story || inner.parts.length>3
    || inner.parts.some(p=>p.kind==='suffix') || !inner.parts.some(p=>p.kind==='root' && p.family?.length)
    || inner.parts.map(p=>p.text.replace(/-/g,'')).join('')!==base)return guide;
 return {...guide,parts:[...inner.parts,ending]};
}
export function resolveWordParts(raw:string,language:string,options:WordPartsOptions={}):WordPartsGuide|null{
 const exact=exactWordPartsDecision(raw,language);if(exact!==undefined)return exact;
 const word=raw.trim().toLowerCase();
 const seen=new Set<string>();
 const candidates=[word];
 const enqueue=(v:string)=>{if(candidates.length<10 && valid(v) && !candidates.includes(v))candidates.push(v);};
 if(Object.hasOwn(shortcuts,word))enqueue(shortcuts[word]);
 for(const v of options.lemmas??[])enqueue(v);
 for(let i=0;i<candidates.length;i++){
  const lemma=candidates[i]; if(seen.has(lemma))continue; seen.add(lemma);
  if(i>0){
   if(silent.has(lemma))continue;
   const reviewed=reviewedGuide(lemma);if(reviewed)return reviewed;
  }
  const edge=options.derivations&&Object.hasOwn(options.derivations,lemma)?options.derivations[lemma]:undefined;
  // -ly is not always an inflection; only follow an attested adverb edge. No
  // hint is shown unless its base itself leads to something worth learning.
  if(edge?.type==='suffix'&&edge.affix==='ly'){enqueue(edge.base);continue;}
  if(lemma.length<=4 || options.basicWords?.includes(lemma) || !edge)continue;
  const guide=guideForVerifiedEdge(lemma,edge);
  if(guide)return withReviewedBase(guide,edge.base);
 }
 return null;
}
