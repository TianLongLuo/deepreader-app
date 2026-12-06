"""Compile attested Spanish learning guides for DeepReader (no online queries at runtime).
python3 scripts/dictionaries/build-es-word-parts.py path/to/spa.derivational.v1.tsv [--check]
Pinned inputs and licensing: public/dictionaries/word-parts-es/NOTICE.txt
"""
import argparse
from collections import defaultdict, Counter
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import unicodedata as ud

ROOT = Path(__file__).resolve().parents[2] / 'public/dictionaries'
WIKI = ROOT / 'wiktionary-compact-2026-09-27'
ZH = ROOT / 'chinese-local-2026-09-27'
OUT = ROOT / 'word-parts-es'
PIN = '1f1d98ec6ffa7ba1ef55dcae1db3d98931f749db5390c810887c71f80a20d519'
WORD = re.compile(r'[a-záéíóúüñ]{1,64}')
POS = {'J':'adj','N':'noun','V':'verb','R':'adv'}
VERB = frozenset(['verb'])
NOM = frozenset(['noun','adj','pron','det','num','article'])
# Both the label and the base come FROM a dictionary entry. No paradigm generation.
CLITIC = r'(?:[lmts]e|nos|os|les?|l[oa]s?)'
ZH_FORM_LEMMA = re.compile(r'^([a-záéíóúüñ]+)\s*的\s*(?:複數|陰性|陽性|現在|第[一二三]|屈折|單數|過去)')
FORM = re.compile(r'(.+?) of ([a-záéíóúüñ]+)(?: combined with (' + CLITIC +
    r'|indirect object le/les and direct object l[oa]s?))?[:.]?\Z')
LABELS = {}
ZH_LABELS = {}
def label(en, zh, pos, zh_orig=None):
    LABELS[en]=(zh,en,pos)
    if zh_orig: ZH_LABELS[zh_orig]=en
for en,zh,orig in [('plural','复数','複數'),('feminine singular','阴性单数','陰性單數'),
   ('feminine plural','阴性复数','陰性複數'),('masculine singular','阳性单数','陽性單數'),
   ('masculine plural','阳性复数','陽性複數')]:
    label(en,zh,NOM,orig)
for en,zh,orig in [('past participle','过去分词','過去分詞'),('gerund','副动词','動名詞'),
   ('infinitive','不定式','不定式'),('inflection','动词变位',None)]:
    label(en,zh,VERB,orig)
for p,zhp,origp in [('first','第一','第一'),('second','第二','第二'),('third','第三','第三'),('first/third','第一或第三','第一或第三')]:
    for n,zhn,orign in [('singular','单数','單數'),('plural','复数','複數')]:
        for v in ['', 'voseo ']:
            if v and (p!='second' or n!='singular'): continue
            for tm,zht,origt in [
                ('present indicative','直陈式现在时','現在時直陳式'),
                ('preterite indicative','直陈式简单过去时','簡單過去時直陳式'),
                ('imperfect indicative','直陈式过去未完成时','過去未完成時直陳式'),
                ('future indicative','直陈式将来时','將來時直陳式'),
                ('present/preterite indicative','直陈式现在或简单过去时',None),
                ('conditional','条件式','條件式'),
                ('present subjunctive','虚拟式现在时','現在時虛擬式'),
                ('imperfect subjunctive','虚拟式过去未完成时','過去未完成時虛擬式'),
                ('future subjunctive','虚拟式将来时','將來時虛擬式'),
                ('imperative','命令式','命令式')]:
                label(f'{p}-person {n} {v}{tm}',
                      f'{zht} · {zhp}人称{zhn}' + ('（vos）' if v else ''),
                      VERB, origp+'人稱'+orign+v.strip()+origt if origt else None)

def verified_form(word, row, chinese):
    head, _, tags, senses = row
    if not WORD.fullmatch(word) or head!=word or not senses or 'name' in tags: return
    pos=frozenset(tags)
    found=set()
    for sense in senses:
        if chinese:
            m=re.fullmatch(r'([a-záéíóúüñ]+)\s*的\s*([^。]+)[。]?',sense.strip())
            if not m or m[2] not in ZH_LABELS: return
            base,desc,clitic=m[1],ZH_LABELS[m[2]],False
        else:
            m=FORM.fullmatch(sense.strip())
            if not m: return
            desc,base,clitic=m.groups()
        if not WORD.fullmatch(base) or desc not in LABELS or base==word: return
        zh,en,allowed=LABELS[desc]
        if not pos or not pos<=allowed or (clitic and allowed!=VERB): return
        if clitic: zh+=' · 附代词'; en+=' with attached pronoun(s)'
        found.add((base,zh,en))
    if len(found)!=1: return
    return next(iter(found)), pos

# Whitelist only productive, explicitly attested constructions + compatible senses/POS.
# For suffixes, keep labels almost silent unless useful. Roots with reviewed meanings
# and families (including bound roots) are separately maintained in spanish-reviewed.ts.
AFFIX = {}
def aff(type_, text, zh, en, pairs):
    AFFIX[(type_,text)] = (zh,en,set(pairs.split()))
for a,z,e,p in [
 ('des','否定／逆转','negate / reverse','VV JJ NN'),('in','不','not','JJ'),
 ('anti','抗／反','against','JJ NN NJ'),('re','再／加强','again / intensify','VV'),
 ('sobre','在上／过度','over / excessive','VV NN JJ'),('sub','下／次级','under / subordinate','VV NN JJ'),
 ('auto','自身','self','VV NN JJ NJ'),('super','超','super / above','JJ NN'),
 ('semi','半','half / partly','JJ NN'),('inter','之间','between','JJ NN VV'),
 ('pre','预先','before','VV NN JJ'),('pos','之后','after','NN JJ'),('post','之后','after','NN JJ'),
 ('co','共同','jointly','VV NN JJ'),('multi','多','many','NN JJ NJ'),('bi','双','two','NN JJ NJ'),
 ('micro','微','small','NN JJ'),('macro','大','large','NN JJ'),('contra','对抗','counter','NN VV'),
 ('hiper','过度','excessive','JJ NN'),('infra','低于','below','JJ NN'),('intra','内部','within','JJ NN'),
 ('tele','远程','at a distance','NN VV JJ'),('ultra','超','beyond','NN JJ'),('extra','之外','outside','JJ NN'),
 ('neo','新','new','NN JJ'),('ex','前任','former','NN')]: aff('prefix',a,z,e,p)
for a,z,e,p in [
 ('mente','……地','in a … way','JR'),('idad','性质','quality','JN'),('dad','性质','quality','JN'),
 ('ción','','','VN'),('ación','','','VN'),('miento','','','VN'),('ismo','主义／体系','doctrine / system','NN JN'),
 ('ista','从事者／支持者','practitioner / adherent','NN NJ JN'),
 ('able','可……的','can be','VJ'),('ible','可……的','can be','VJ'),
 ('dor','施动者／工具','doer / instrument','VN'),('dora','施动者／工具','doer / instrument','VN'),
 ('oso','富有……的','full of','NJ'),('al','与……有关','relating to','NJ'),
 ('izar','使……化','make / turn into','JV NV'),('ísimo','非常','very','JJ'),
 ('ense','……地方的','from / of a place','NJ'),('ez','性质','quality','JN'),
 ('ito','小／亲昵','small / affectionate','NN JJ'),('ita','小／亲昵','small / affectionate','NN JJ')]:
    aff('suffix',a,z,e,p)
# Opaque or misleading major modern senses should not be presented as transparent.
OPAQUE=set('repasar recoger recorrer rebuscar repartir reparar recobrar recordar reponer reclamar reformar regresar reservar resultar resumir soportar sorprender sobresalir disponer disgustar desastre desgracia cabal coludir recelar colista despedir despertar descubrir desarrollo desempeñar desengaño extraordinario actualmente casualidad realidad actualidad familiaridad facultad nacionalismo capitalista realista naturalista especialista maleta delito bonito ahorita bendito señorito exquisito mesita mosquita señorita'.split())
def surface_affix(base,word,a,t):
    if min(len(word),len(base))<3 or word in OPAQUE: return
    if t=='prefix':
        for actual in ([a,'im','i'] if a=='in' else [a]):
            if word==actual+base: return actual+'-'
        return
    if not word.endswith(a): return
    before=word[:-len(a)]
    # Compare *already attested* base/target pair; spelling allomorphy is not a lookup strategy.
    # Only stress marks are folded here; ñ, ü and the actual lemma keys remain distinct.
    stress=lambda s: s.translate(str.maketrans('áéíóú','aeiou'))
    b,w=stress(base),stress(before)
    if a=='mente':
        if w==b or (b.endswith('o') and w==b[:-1]+'a') or w==b+'a': return '-'+a
        return
    if len(w)<2:return
    stems={b}
    if b.endswith(('a','e','o')): stems.add(b[:-1])
    if b.endswith(('ar','er','ir')): stems.update([b[:-1],b[:-2],b[:-2]+'a',b[:-2]+'i'])
    if b.endswith('z'):stems.add(b[:-1]+'c')
    if b.endswith('co'):stems.add(b[:-2]+'qu')
    if w in stems:return '-'+a

def clear_sense(aff, target, base):
    """A formally attested derivation can still mislead about the *modern* word.
    Especially polysemous affixes require a positive cue in the primary lexical sense."""
    gloss=target.lower()
    if re.search(r'\b(obsolete|archaic|misspelling)\b',gloss): return False
    if aff=='ex-': return bool(re.search(r'\b(ex-|former|previous)',gloss))
    if aff in ('-ito','-ita'):return bool(re.search(r'\b(diminutive|little|small|affectionate)',gloss))
    if aff in ('re-','des-'):
        cues=r'\b(again|anew|once more|back|repeat|renew|intens)' if aff=='re-' else r'\b(without|undo|remove|reverse|loss|lacking|strip|lack|depriv|devoid)'
        if re.search(cues,gloss):return True
        # See e.g. agrupar "to group" -> reagrupar "to regroup".
        first=re.findall(r'[a-z]{3,}',base.lower())
        prefixes=['re'] if aff=='re-' else ['un','de','dis','non']
        return any(re.search(r'\b'+p+'-?'+w+r'(?:s|d|ed|ing|ly|ment)?\b',gloss)
                   for p in prefixes for w in first if w not in {'the','with','used','for','reflexive','transitive','intransitive'})
    return True

def teaching_label(key, target_sense, base_sense, default):
    """Disambiguate polysemous affixes using the *target's first modern sense*.
    A shared spelling or an etymological edge alone cannot select the sense.
    A sense ID is metadata: the user sees the affix's surface form, not the ID."""
    g=re.sub(r'^\([^)]*\)\s*', '', target_sense.lower())
    def has(pattern): return re.search(pattern,g)
    if key=='extra-':
        if has(r'\b(extremely|particularly|very)\b|^extra[- ](?:firm|heavy|fine|large|small|strong)\b'):
            return key+':degree', ('格外','especially')
        # “extra” can also mean additional (e.g. extrasystole, extra-base hit).
        # Require outside-a-domain evidence, including unambiguous technical glosses.
        if not has(r'\b(outside|out of|off-campus|outpatient|unofficial|nonhospital|extrabiblical|extracapillary|extracellular|extraconstitutional|extramarital|extracorporeal|extracurricular|extradiegetic|extrainstitutional|extrajudicial|extrapyramidal|extrabudgetary|extrasensory|extrasolar|extraterrestrial|extraterritorial|non-wage)\b'):return
    if key=='tele-':
        if has(r'\b(tv|television|televised|soap opera|televangelical|televangelism|teleshopping)\b'):
            return key+':tv', ('电视','TV')
        if not has(r'\b(remote|telecommunicat\w*|tel(ecommut|ework|eport|etransport|econfere)\w*|telemedicine|telemetry)\b'):return
    if key=='auto-':
        if has(r'\b(self[- ]|oneself\b|one.s own\b)'):return key, default
        if has(r'\b(automatically|automatic|autocomplete)\b'):
            return key+':automatic', ('自动','automatic')
        return
    if key=='super-':
        if has(r'\b(very|really|extremely|highly|totally|super[- ](?:high|tall|important)|ultrafast|sky-high)\b'):
            return key+':degree', ('格外','very')
        if 'taxonomy' in target_sense.lower() or has(r'\b(higher rank|higher-level|above)\b'):
            return key+':above', ('上一级／上方','higher / above')
        if not re.match(r'(?:super[- ]?\w+|great success|huge (?:salary|viaduct))\b',g):return
        return key, ('超','super')
    if key=='sub-':
        # Exact cognate opacity: “sublimate” is not “sub-” + “file”.
        # Require a spatial/degree gloss or a COMPATIBLE translated base.
        if has(r'\b(under(?:estimate|rate|state|value|line|score|steer|lie|water|ground)?|beneath|below|secondary|sublet|subletting|sublease|subclassify|subcontract|subdivide)\b'):return key,default
        stems=[w for w in re.findall('[a-z]{3,}',base_sense.lower()) if w not in {
            'the','for','and','with','used','under','reflexive','transitive','intransitive'}]
        if not any(has(r'\bsub-?'+w+r's?\b') for w in stems):return
    if key=='-ismo':
        # Not every -ism denotes a doctrine: a colloquialism is an expression,
        # and nerviosismo is a state. A cognate gloss ending in -ism is not proof.
        if not has(r'\b(doctrine|ideolog\w*|system of belief|theory|political movement|belief in)\b'):return
    if key=='-ense':
        # Toponymic origin is common, but a homographic common-noun base is not
        # evidence for it (platense ← La Plata, rather than plata “silver”).
        return
    return key,default

def read_shard(root,id,ext,manifest):
    data=(root/'es'/f'{id}.{ext}').read_bytes()
    if hashlib.sha256(data).hexdigest()!=manifest['languages']['es']['shards'][id]['sha256']:
        raise ValueError(f'shard checksum mismatch: {root}/es/{id}')
    return json.loads(gzip.decompress(data) if ext=='bin' else data)
def compact(obj):
    return json.dumps(obj,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
def pack(obj):
    # GzipFile sets a portable OS byte and no timestamp/path.
    b=io.BytesIO()
    with gzip.GzipFile(filename='',fileobj=b,mode='wb',compresslevel=9,mtime=0) as fp: fp.write(compact(obj))
    return b.getvalue()
def build(raw,check):
    if hashlib.sha256(raw).hexdigest()!=PIN: raise ValueError('wrong MorphyNet Spanish v1 input SHA-256')
    rows=[line.split('\t') for line in raw.decode().splitlines()]; candidates={s for r in rows for s in r[:2]}
    manifests=[json.loads((d/'manifest.json').read_bytes()) for d in (WIKI,ZH)]
    counters=Counter(); candidate_pos={}; lexical_base_pos={}; first_sense={}; base_pos={}; pending=[{} for _ in range(256)]
    # Every English- and Chinese-glossed Spanish headword is considered. A Chinese-only
    # entry may add evidence but cannot override a competitor explicitly recorded in Wiki.
    for i in range(256):
        id=f'{i:02x}'; wiki=read_shard(WIKI,id,'bin',manifests[0]); zh=read_shard(ZH,id,'json',manifests[1])
        counters.update(wikiSpanish=len(wiki),chineseSpanish=len(zh),union=len(set(wiki)|set(zh)))
        for ch,items in [(False,wiki.items()),(True,((w,r) for w,r in zh.items() if w not in wiki))]:
            for w,row in items:
                if not WORD.fullmatch(w) or row[0]!=w or 'name' in row[2]:continue
                # Keep the headword POS of potential bases even if not a MorphyNet target;
                # later enforce that the referenced form/lemma share compatible POS.
                pos=frozenset(row[2]); base_pos[w]=pos
                f=verified_form(w,row,ch)
                if f:
                    alt=zh.get(w) if not ch else None
                    # The compact editions sometimes preserve different homographs.
                    # A competing explicit form/lemma or proper name vetoes the hint.
                    if alt and (alt[0]!=w or 'name' in alt[2] or any(
                        m and m[1]!=f[0][0] for m in (ZH_FORM_LEMMA.match(s) for s in alt[3]))):
                        counters['crossSourceConflicts']+=1
                    else:pending[i][w]=(f[0],f[1],ch)
                # For lexical derivations reject any (potentially unrelated) verb-form sense.
                if not ch and w in candidates and not f:
                    independent=[d for d in row[3] if not FORM.fullmatch(d.strip())]
                    if independent:
                        mixed_verb = 'verb' in pos and len(pos)>1 and len(independent)!=len(row[3])
                        # e.g. abierto is both an adjective ("open") and abrir's
                        # participle. The *adjective* can be a verified base for
                        # abiertamente without classifying abierto as a pure inflection.
                        lexical_base_pos[w]=(pos-VERB) if mixed_verb else pos
                        first_sense[w]=independent[0]
                        if not mixed_verb: candidate_pos[w]=pos
    # Reject multiple competing analyses even if only one would survive affix filtering.
    all_edges=defaultdict(set)
    for base,target,bpos,tpos,a,t in rows:
        if base!=target: all_edges[target].add((base,a,t))
    edges={}; affixes={}
    for base,target,bpos,tpos,a,t in rows:
        info=AFFIX.get((t,a))
        if (not info or len(all_edges[target])!=1 or bpos+tpos not in info[2]
            or POS.get(bpos) not in lexical_base_pos.get(base,()) or POS.get(tpos) not in candidate_pos.get(target,())): continue
        key=surface_affix(base,target,a,t)
        if key and clear_sense(key,first_sense[target],first_sense[base]):
            rule=teaching_label(key,first_sense[target],first_sense[base],info[:2])
            if rule:
                evidence,gloss=rule
                edges[target]=(base,evidence); affixes[evidence]=gloss
    grammar=set(); forms=[{} for _ in range(256)]
    for i,data in enumerate(pending):
        for w,((base,zh,en),tags,ch) in data.items():
            if not tags.intersection(base_pos.get(base,())) or w in edges:continue
            forms[i][w]=(base,(zh,en),ch); grammar.add((zh,en))
            counters['chineseOnlyForms' if ch else 'wikiForms']+=1
    labels=sorted(grammar); lid={l:j for j,l in enumerate(labels)}
    paths={}; artifacts={}
    def add(name,obj):
        data=pack(obj);paths[name]=data;artifacts[name]={'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
    for i,shard in enumerate(forms):add(f'{i:02x}.json.gz',{k:[base,(~lid[label] if chinese else lid[label])] for k,(base,label,chinese) in shard.items()})
    add('lexicon.json.gz',dict(version=1,edges=edges,affixes=affixes,labels=labels))
    counters.update(verifiedForms=sum(map(len,forms)),derivations=len(edges),morphyNetRows=len(rows))
    report={'version':1,'shards':256,'counts':dict(sorted(counters.items())),'sources':{
        'morphynetSpanishSha256':PIN, 'wikiSpanishManifestSha256':hashlib.sha256((WIKI/'manifest.json').read_bytes()).hexdigest(),
        'chineseSpanishManifestSha256':hashlib.sha256((ZH/'manifest.json').read_bytes()).hexdigest()},
        'artifacts':artifacts}
    paths['manifest.json']=(json.dumps(report,sort_keys=True,indent=2)+'\n').encode()
    OUT.mkdir(parents=True,exist_ok=True)
    for name,data in paths.items():
        if check:
            if (OUT/name).read_bytes()!=data: raise ValueError('rebuild differs: '+name)
        else:(OUT/name).write_bytes(data)
    print(json.dumps(counters,ensure_ascii=False),sum(map(len,paths.values())),'bytes')
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('source',type=Path);parser.add_argument('--check',action='store_true')
    args=parser.parse_args();build(args.source.read_bytes(),args.check)
