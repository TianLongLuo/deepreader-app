// A compact record stores one headword and a list of POS tags for *all* its
// glosses, not the mapping between them. Never infer this mapping from order.
type Base = readonly [string,string,readonly string[],readonly string[]];
const tags:Readonly<Record<string,string>> = {
 n:'noun',m:'noun',f:'noun',s:'noun',noun:'noun',v:'verb',vi:'verb',vt:'verb',vr:'verb',verb:'verb',
 a:'adj',adj:'adj',adjective:'adj',ad:'adv',adv:'adv',adverb:'adv',pron:'pron',pronoun:'pron',
 det:'det',determiner:'det',intj:'intj',interjection:'intj',prep:'prep',preposition:'prep',conj:'conj',
 conjunction:'conj',num:'num',numeral:'num',name:'name','proper noun':'name',
};
const part=(tag:string)=>Object.hasOwn(tags,tag)?tags[tag]:undefined;
const labeled=(gloss:string)=>part(/^([a-z]+)\.\s*/.exec(gloss)?.[1]??'');
const distinct=(parts:(string|undefined)[])=>[...new Set(parts.filter((p):p is string=>!!p))];

export function projectSurfaceParts(parts:readonly string[],verifiedGlosses:readonly string[]):readonly string[]{
 const explicit=distinct(parts.map(part));
 if(explicit.length)return explicit;
 // The caller already verified every relation. With no explicit POS, infer a
 // label only if *every* gloss identifies it (plural by itself is not a POS).
 const inferred=verifiedGlosses.map(g=>{
  const tag=labeled(g);
  if(tag)return tag;
  if(/的\s*(?:[过過]去式|[过過]去(?:[时時])?分[词詞]|[现現]在分[词詞]|[动動]名[词詞]|第[一二三]人[称稱]).*/u.test(g)
   || /^(?:\([^()]+\) )?(?:simple past|past participle|present participle|gerund|(?:first|first\/third|second|third)-person (?:singular|plural))\b/i.test(g))return 'verb';
 });
 return inferred.every(Boolean)?distinct(inferred):[];
}

const unqualified=(s:string)=>s.replace(/^(?:\([^()\n]*\)\s*)+/,'').trim();
function englishPart(s:string){
 const tag=labeled(s.toLowerCase());
 if(tag)return tag;
 const sense=unqualified(s);
 if(/^to (?!a |an |the |one['’]s |some |this |that )[a-z]+\b/i.test(sense))return 'verb';
 if(/^\([^()]*\b(?:countable|uncountable)\b[^()]*\)/i.test(s))return 'noun';
 // Dictionary noun templates, not arbitrary initial capitals (which could
 // just as easily be a place, a programming language, or an adjective).
 if(/^(?:an? (?:[a-z-]+ )?(?:area|region|person|object|tool|state|organism|action|process|group|device|instance)\b|the (?:state|act|process|fact|territory) of\b)/i.test(sense))return 'noun';
}
function unusable(s:string,zh:boolean){
 if(zh)return /^(?:姓氏|[缩縮]写|[縮缩]寫|首字母(?:[缩縮][写寫])?|(?:男|女)[性]?人名)(?:[。.,，；;\s]|$)/u.test(s) ||
  // Bare spelling headers in multi-line Concise Chinese dictionary records.
  /^[\p{Script=Latin}\p{M}'-]+\/[\p{Script=Latin}\p{M}'-]+$/u.test(s);
 const sense=unqualified(s);
 return !/[a-z]/i.test(sense) ||
  /^(?:(?:an? |the )?(?:acronym|initialism|abbreviation|contraction|clipping|ellipsis) (?:of|for)|(?:alternative|obsolete|archaic|superseded) (?:letter-case form|form|spelling) of|(?:a |an )?(?:surname|(?:(?:male|female|unisex) )?given name)\b)/i.test(sense);
}

export function projectLemmaSenses(lemma:string,language:'en'|'es',definitionLanguage:'en'|'zh',base:Base,surfaceParts:readonly string[],lexical:string[]):string[]{
 if(base[0].normalize('NFC')!==lemma.normalize('NFC'))return []; // 'DRESS' and 'dress' share a shard key, not a headword.
 const zh=definitionLanguage==='zh';
 const surface=distinct(surfaceParts.map(part)),declared=distinct(base[2].map(part));
 const rows=lexical.flatMap(gloss=>zh?gloss.split('\n'):[gloss]).map(s=>s.trim()).filter(s=>s&&!unusable(s,zh));
 if(declared.length && surface.length && !declared.some(p=>p!=='name'&&surface.includes(p)))return [];
 const rowPart=zh?labeled:englishPart;
 const labeledParts=distinct(rows.map(rowPart));
 const all=distinct([...declared,...labeledParts]);
 const hasName=all.includes('name');
 const requiresPOS=hasName||all.length>1;
 if(!surface.length&&requiresPOS)return [];
 const allowed=(p:string)=>p!=='name'&&(!surface.length||surface.includes(p));
 // ECDICT sometimes provides exactly one untagged subject-specific
 // translation, e.g. defragment: '[计] 消除碎化程序', with no record POS.
 const soleUntagged=zh&&language==='en'&&base[3].length===1&&rows.length===1&&!all.length;
 return rows.filter(row=>{
  const tag=rowPart(row);
  if(tag)return allowed(tag);
  return soleUntagged || (!requiresPOS && all.length===1 && allowed(all[0]));
 });
}
