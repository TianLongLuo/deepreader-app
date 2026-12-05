import type {Derivation,Gloss,WordPartsGuide} from './types';

// Display labels, not segmentation rules. No key may be applied without a
// verified word-level edge. Different senses of in-/im- need editorial review.
const prefixes: Record<string,Gloss> = {
 in:['不','not'], im:['不','not'], il:['不','not'], ir:['不','not'],
 un:['不；逆转','not; reverse'], non:['非','not'], dis:['否定；分开','not; apart'], mis:['弄错','wrongly'],
 anti:['反对、抵抗','against'], counter:['反向、对抗','against'], de:['撤去、逆转','remove or reverse'],
 pre:['在…之前','before'], post:['在…之后','after'], re:['再、重新','again'],
 over:['过度；在…上方','too much; above'], under:['不足；在…下方','too little; below'],
 inter:['在…之间','between'], intra:['在…内部','within'], sub:['次一级；在…下方','secondary; below'],
 super:['超过；在…上方','beyond; above'], trans:['跨越','across'], ex:['前任；向外','former; out'],
 co:['共同','together'], multi:['多','many'], bi:['二、双','two'], tri:['三','three'],
 mono:['单一','one'], semi:['半','half'], mid:['中间','middle'], micro:['微小','small'],
 macro:['宏观、大','large'], neo:['新','new'], auto:['自己、自动','self'], pro:['赞成','in favor of'],
 hyper:['过度、高于常态','excessive'], hypo:['低于常态','below normal'], poly:['多','many'],
 ultra:['超出','beyond'], mini:['小型','small'], pseudo:['假的','false'], tele:['远距离','at a distance'],
};
const suffixes: Record<string,Gloss> = {
 ness:['性质、状态','quality or state'], less:['没有…的','without'], ful:['充满…的','full of'],
 able:['可…的；具有…特性的','capable of; characterized by'], ible:['可…的','capable of'],
 ism:['思想、做法或现象','doctrine, practice or phenomenon'], ist:['从事或信奉…的人','practitioner or adherent'],
 ment:['行为、状态或结果','action, state or result'], ship:['身份、关系或技能','status, relation or skill'],
 hood:['身份或时期','state or period'], ize:['使成、变成','make or become'], ise:['使成、变成','make or become'],
 er:['做…的人或工具','person or thing that does'], or:['做…的人或工具','person or thing that does'],
 ity:['性质、状态','quality or state'], al:['与…有关的','relating to'], ation:['过程或结果','process or result'],
 ion:['过程、状态或结果','action, state or result'], tion:['过程或结果','process or result'],
 ish:['带有…特点的','somewhat like'], ive:['具有…倾向的','tending to'], ous:['具有…特性的','having the quality of'],
 like:['像…的','resembling'], phobia:['对…的恐惧','fear of'], logy:['…学','study of'], ology:['…学','study of'],
 dom:['状态或领域','state or domain'], ward:['朝…方向','in the direction of'], wards:['朝…方向','in the direction of'],
};

// A data record supplies the base; these checks can veto impossible edges but
// never propose a split by looking for a suffix.
function spellingFits(word:string,{base,affix,type}:Derivation){
 if(type==='prefix')return word===affix+base || word===affix+'-'+base;
 if(word===base+affix || word===base+'-'+affix) return true;
 if(base.endsWith('e') && word===base.slice(0,-1)+affix)return true;
 if(base.endsWith('y') && word===base.slice(0,-1)+'i'+affix)return true;
 if(/[bcdfglmnprstz]$/.test(base) && word===base+base.slice(-1)+affix)return true;
 if(affix==='ity' && base.endsWith('ble') && word===base.slice(0,-2)+'ility')return true;
 if(affix==='ation' && base.endsWith('y') && word===base.slice(0,-1)+'ic'+affix)return true;
 return false;
}
export function guideForVerifiedEdge(word:string, edge:Derivation):WordPartsGuide|null{
 const {base,affix,type}=edge;
 if(!/^[a-z]{2,45}$/.test(base) || !['prefix','suffix'].includes(type) || !spellingFits(word,edge))return null;
 const table=type==='prefix'?prefixes:suffixes;
 if(!Object.hasOwn(table,affix))return null;
 const modifier={kind:type,text:type==='prefix'?affix+'-':'-'+affix,gloss:table[affix]};
 const stem={kind:'base' as const,text:base};
 return {lemma:word,parts:type==='prefix'?[modifier,stem]:[stem,modifier],source:'morphynet'};
}
