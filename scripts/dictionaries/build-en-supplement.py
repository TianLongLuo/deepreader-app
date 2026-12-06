"""Exhaustively audit the shipped English dictionary for evidenced word parts.
python3 scripts/dictionaries/build-en-supplement.py /path/to/eng.derivational.v1.tsv [--check]
No live dictionary, word-frequency dependency, book excerpts, or model calls.
"""
import argparse, collections, gzip, hashlib, io, json, re
from pathlib import Path
from word_parts_index import (
    DATA, WIKI, MORPHY_HASH, BLOCKED, POS, inflection, related,
    clear_monosyllable, select_edge,
)

OUT = DATA / "word-parts-en-extra"
SHA = lambda b: hashlib.sha256(b).hexdigest()
WORD = re.compile(r"[a-z]{2,45}")
SURFACE = re.compile(r"[a-z]{2,45}(?:-[a-z]{1,15})?")
P = {k:1 << i for i, k in enumerate(("adj", "noun", "verb", "adv"))}
ADJ, N, V, ADV = (P[p] for p in ("adj", "noun", "verb", "adv"))
# Do not infer a relation from a substring. Every candidate in this table
# must also fill an explicit semantic SLOT in the first dictionary sense,
# exist in the dictionary with a compatible POS, and reconstruct the word.
# Capture only the first meaningful argument, not a word buried in an example.
spec={}
def rule(affixes,bpos,tpos,pattern):
    for a in affixes.split():
        spec[a]=(bpos,tpos,re.compile('^(?:'+pattern+')',re.I))
SLOT=r"(?P<slot>[a-z]+)\b"
rule("un- non- in- im- il- ir-", ADJ, ADJ, r"not (?:at all |fully |quite )?"+SLOT)
rule("-ness -ity", ADJ, N, r"(?:the |an? )?(?:(?:state|quality|condition|property|fact|degree|extent)(?: (?:or|and) (?:state|quality|condition|property|degree))? of being|state of being) "+SLOT)
rule("-less", N, ADJ, r"(?:without|lacking|having no|devoid of|free (?:of|from)|not having) (?:any |an? |the |its )?"+SLOT)
rule("-ful", N, ADJ, r"(?:full of|filled with|showing much|characterized by) (?:an? |the )?"+SLOT)
rule("-like -ish", N|ADJ, ADJ, r"(?:resembling(?: or characteristic of)?|similar to|somewhat like|like|somewhat|slightly|having (?:some |the )?characteristics of) (?:an? |the )?"+SLOT)
rule("-able -ible", V, ADJ, r"(?:(?:capable of|able to be|that (?:can|may) be|which (?:can|may) be|can be|possible to be) (?:being )?)"+SLOT)
rule("-ment -ation -ion -tion", V, N, r"(?:the |an? )?(?:act|action|process|instance|result)(?: (?:or|and) (?:process|act|action|result))? of "+SLOT)
rule("-er -or", V, N, r"(?:(?:one|someone|somebody|an? (?:person|individual|device|machine|instrument)) (?:who|that|which)) "+SLOT)
rule("-ous", N, ADJ, r"(?:full of|filled with|characterized by|possessing|abounding in) (?:an? |the )?"+SLOT)
rule("-phobia", N, N, r"(?:an? |the )?(?:irrational |intense |morbid |extreme )?(?:fear|aversion) (?:of|to) (?:the |an? )?"+SLOT)
rule("-al", N, ADJ, r"(?:of or (?:relating|pertaining) to|(?:relating|pertaining|related) to) (?:the |an? )?"+SLOT)
rule("-ize -ise", N|ADJ, V, r"to (?:make|render|become) (?:more )?"+SLOT)
rule("re-", V, V, r"to "+SLOT+r" (?:again|anew|once more)\b")
rule("mis-", V, V, r"to "+SLOT+r" (?:incorrectly|wrongly|badly|improperly)\b")
rule("under- over-", V, V, r"to "+SLOT+r" (?P<quantity>too (?:little|much)|excessively|insufficiently)\b")
rule("co-", V, V, r"to "+SLOT+r" (?:jointly|together)\b")
rule("anti-", N|ADJ, ADJ, r"(?:opposed to|opposing|against) (?:the |an? )?"+SLOT)
rule("-ly",ADJ,ADV,r"in (?:an? |the )?"+SLOT+r" (?:manner|way|fashion)\b")
# Transparent compounds; the definition must name the left constituent and
# the compositional relationship. Some compounds are also used as verbs.
rule("-free", N, ADJ, r"(?:free (?:from or devoid of|of|from)|without|not containing|containing no) (?:any |an? |the )?"+SLOT)
rule("-proof", N, ADJ, r"(?:resistant to (?:the effects of |damage (?:by|from) )?|impervious to |proof against )(?:damage from |an? |the )?"+SLOT)
rule("-resistant",N,ADJ,r"(?:resistant to|not affected by|able to withstand) (?:the effects of |an? |the )?"+SLOT)
rule("-wide",N,ADJ|ADV,r"(?:throughout|spanning|across|covering) (?:the (?:whole |entire )?|an? (?:whole |entire )?)?"+SLOT)
rule("-based",N,ADJ,r"(?:based on|based in|built on|using) (?:the |an? )?"+SLOT)
rule("-powered",N,ADJ,r"(?:powered by|using (?:the )?power from) (?:an? |the )?"+SLOT)
rule("-shaped",N,ADJ,r"(?:shaped like|having the shape of|having the form of|in the shape of) (?:an? |the )?"+SLOT)
rule("-sized",N,ADJ,r"(?:the size of|having the size of|of the same size as|about the size of) (?:an? |the )?"+SLOT)
rule("-rich",N,ADJ,r"(?:rich in|containing (?:much|many)|having an abundance of) (?:the |an? )?"+SLOT)
rule("-driven",N,ADJ,r"(?:driven by|propelled by) (?:the |an? )?"+SLOT)
rule("-borne",N,ADJ,r"(?:carried by|transported by|transmitted by|in or carried by) (?:the |an? )?"+SLOT)
rule("-dependent",N,ADJ,r"(?:dependent on|relying on|depending on) (?:the |an? )?"+SLOT)
rule("-specific",N,ADJ,r"(?:specific to|particular to|restricted to) (?:the |an? )?"+SLOT)
COMPOUNDS=set("-free -proof -resistant -wide -based -powered -shaped -sized -rich -driven -borne -dependent -specific".split())

# Prefix/suffix lookups keyed by one letter are an optimization only.
group=collections.defaultdict(list)
for label in spec:
    group[(0,label[0]) if label.endswith('-') else (1,label[-1])].append(label)
DISCOURAGED=re.compile(r"\b(?:archaic|dated|obsolete|nonstandard|dialectal|eye dialect|rare|slang|offensive|derogatory|surname|alternative spelling|alternative form)\b",re.I)
def bases(w,label):
    if label.endswith('-'):
        prefix=label[:-1]
        return [w[len(prefix):].lstrip('-')] if w.startswith(prefix) else []
    end=label[1:]
    if not w.endswith(end):return []
    stem=w[:-len(end)]
    if stem.endswith('-'):return [stem[:-1]]
    if label in COMPOUNDS:return [stem]
    opts={stem,stem+'e'}
    if stem.endswith('i'):opts.add(stem[:-1]+'y')
    if len(stem)>2 and stem[-1]==stem[-2] and stem[-1] in 'bcdfglmnprstz':opts.add(stem[:-1])
    if end=='ity' and stem.endswith('bil'):opts.add(stem[:-2]+'le')
    if end=='ly' and stem.endswith('al'):opts.add(stem[:-2])
    if end=='ly' and w.endswith('bly'):opts.add(w[:-1]+'e')
    return sorted(opts)
def argument_fits(slot,base):
    # The explicitly named argument can be a regular inflection, e.g.
    # "without customers", "capable of being justified". Other relatives
    # (including words merely sharing the first several letters) are rejected.
    variants={base,base+'s',base+'es',base+'d',base+'ed',base+'ing'}
    if base.endswith('e'):variants.add(base[:-1]+'ing')
    if base.endswith('y'):variants.update({base[:-1]+'ies',base[:-1]+'ied'})
    if base and base[-1] in 'bcdfglmnprstz':variants.update({base+base[-1]+'ing',base+base[-1]+'ed'})
    return slot in variants
def possible_rows(w,pos,defs):
    if not defs or not any(p in P for p in pos) or DISCOURAGED.search(defs[0]):return []
    gloss=re.sub(r"^(?:\([^)]{1,80}\)\s*)+",'',defs[0]).strip()
    out=[]
    for label in group[(0,w[0])]+group[(1,w[-1])]:
        bp,tp,regex=spec[label]
        if len(pos)!=1 and label not in COMPOUNDS:continue
        if not any(tp&P.get(p,0) for p in pos):continue
        options=bases(w,label)
        if not options:continue
        m=regex.match(gloss)
        if not m:continue
        slot=m['slot'].lower()
        if label in ('over-','under-') and (m['quantity'].lower() in ('too little','insufficiently'))!=(label=='under-'):continue
        for b in options:
            if len(b)>=3 and WORD.fullmatch(b) and argument_fits(slot,b):out.append((b,label,bp,0))
    return out

# An already-shipped and source-checked legacy edge is suppressed only if
# the all-senses test fails AND another dictionary sense positively records
# an alternate analysis. Mere paraphrases of the verb are not strong
# contrary evidence: a classifier may be described as a sorting machine.
INDEPENDENT_OBJECT=re.compile(
    r"^(?:an? |the |any of (?:several |the )?|)(?:(?:small|large|flat-bottomed|refrigerated|"
    r"rubber-soled|soft-soled|athletic|running|marine|freshwater|edible|wild|soft|"
    r"young|male|female|common|short|sleeveless|rubber|canvas|denim|insulated) ){0,3}"
    r"(?:shoe|sneaker|jacket|coat|trousers|pants|garment|dress|underwear|boot|boat|"
    r"bird|chicken|beetle|fish|frog|snake(?! oil\b)|mushroom|marijuana|cigarette|prison|"
    r"preview|advertisement)\b",re.I)
def positive_competing_sense(word,base,pos,defs):
    others=defs[1:]
    if not any(not related(g,base) for g in others):return False
    for g in others:
        if DISCOURAGED.search(g) or re.search(r"^\([^)]*\b(?:historical|dialect)\b",g,re.I):continue
        desc=re.sub(r"^(?:\([^)]{1,90}\)\s*)+",'',g).strip().lower()
        if "comparative form of " in desc or "superlative form of " in desc:return True
        if related(desc,base):continue
        if "verb" in pos and desc.startswith("to "):return True
        if re.match(r"^(?:a |an )?(?:clipping|short form|abbreviation) of ",desc):
            # "clipping of username" and "clipping of infostealer" still
            # explicitly name the existing agent; not contrary evidence.
            if word not in desc:return True
            continue
        if INDEPENDENT_OBJECT.match(desc):return True
    return False

def packed(obj):
    raw=(json.dumps(obj,sort_keys=True,separators=(',',':'),ensure_ascii=False)+'\n').encode()
    buf=io.BytesIO()
    with gzip.GzipFile(filename='',mode='wb',fileobj=buf,mtime=0,compresslevel=9) as g:g.write(raw)
    return buf.getvalue()

def build(tsv):
    from collections import Counter
    legacy=gzip.decompress((DATA/'word-parts-en-v2.json.gz').read_bytes())
    old=json.loads(legacy);basic=set(old['basic'])
    digest=SHA(tsv)
    if digest!=MORPHY_HASH:raise ValueError('Use the pinned MorphyNet source (see NOTICE).')
    # Record competing source boundaries (including unusual/unknown affixes):
    # dictionary-only rows with conflicting source boundaries are not inferred.
    graph=collections.defaultdict(dict)
    for n,line in enumerate(tsv.decode().splitlines(),1):
        cols=line.split('\t')
        if len(cols)!=6:continue
        b,t,bp,tp,a,side=cols
        if WORD.fullmatch(t):
            key=(b,a,side)
            graph[t].setdefault(key,[]).append((bp,tp,n))
    manifest=(WIKI/'manifest.json').read_bytes()
    shards=json.loads(manifest)['languages']['en']['shards']
    if set(shards)!={f'{i:02x}' for i in range(256)}:raise ValueError('incomplete source')
    legacy_veto=set(); posbits={}; name_bases=set(); agent_senses={}; candidates={}; source_candidates={}; forms={}; totals=Counter()
    for k,s in sorted(shards.items()):
        raw=(WIKI/'en'/(k+'.bin')).read_bytes()
        if SHA(raw)!=s['sha256']:raise ValueError('source digest: '+k)
        for w,(original,ipa,ps,gs) in json.loads(gzip.decompress(raw)).items():
            totals['scanned']+=1
            legacy_edge=old['edges'].get(w)
            if legacy_edge and legacy_edge[1] in ('-er','-or') and positive_competing_sense(w,legacy_edge[0],ps,gs):
                legacy_veto.add(w)
            if not SURFACE.fullmatch(w):continue
            bits=sum(P.get(p,0) for p in set(ps)); posbits[w]=bits
            # Common nouns like water / fire / risk are frequently also names.
            # A strict gloss explicitly naming the common-noun argument may
            # use its attested POS; weaker contextual cues may not.
            if 'name' in ps:name_bases.add(w)
            if not bits or original!=w or w in BLOCKED or w in basic or not gs or 'name' in ps:continue
            b=inflection(w,ps,gs)
            if b:forms[w]=b;continue
            # Do not reinterpret ambiguous (wordform + competing lexeme) entries.
            if len(w)<=4 or clear_monosyllable(ipa) or any(re.search(r"\b(?:plural|participle|gerund|indicative|simple past|comparative|superlative) of\b",g,re.I) for g in gs):continue
            if w in old['edges'] or DISCOURAGED.search(gs[0]):continue
            if w.endswith(('er','or')) and len(gs)>1:agent_senses[w]=gs[1:]
            rows=possible_rows(w,ps,gs)
            if rows:candidates[w]=rows
            if w in graph and len(graph[w])==1:source_candidates[w]=(ps,gs)
    edges={}; adverbs={}
    for w in sorted(set(candidates)|set(source_candidates)):
        options={}
        for b,label,bits,n in candidates.get(w,()):
            if posbits.get(b,0)&bits:options[b,label]=n
        choices=graph.get(w,{})
        if len(choices)>1: # Keep only an explicitly glossed adverb; no ambiguous bound derivation.
            options={k:v for k,v in options.items() if k[1]=='-ly'}
        if w in source_candidates:
            ps,gs=source_candidates[w]; (b,a,side),rows=next(iter(choices.items()))
            label=a+'-' if side=='prefix' else '-'+a
            basepos={p for p,i in P.items() if posbits.get(b,0)&i}
            # Conflict with even a single incompatible dictionary/source boundary:
            # conservative abstention; never mask a second sense by picking a source.
            if options and any(k!=(b,label) for k in options):continue
            for bp,tp,n in rows:
                if (b not in name_bases or (b,label) in options) and bp in POS and tp in POS and select_edge(w,b,bp,tp,a,side,basepos,ps,gs):
                    options[b,label]=n;break
        if len(options)!=1:continue
        (b,label),n=next(iter(options.items()))
        # A literal first agent sense does not justify analysing a lexicalized
        # noun. sneaker (shoe), dozer (bulldozer), reefer (refrigerated truck).
        # Require the lexical base to remain evident across all supplied senses.
        if label in ('-er','-or') and any(not related(g,b) for g in agent_senses.get(w,())):continue
        if label=='-ly':adverbs[w]=b
        else:edges[w]=[b,label,n]
    # Only surface forms which end at a useful new lexical analysis are retained.
    # Storing the lexical headword directly avoids following cycles at lookup time.
    links={**forms,**adverbs}; aliases={}
    for surface in sorted(links):
        if surface in edges:continue
        b=links[surface]; seen={surface}
        while b in links and b not in seen and len(seen)<6 and b not in edges:
            seen.add(b);b=links[b]
        if b in edges:aliases[surface]=b
    buckets={f'{i:x}':{} for i in range(16)}
    from itertools import chain
    for w,entry in chain(edges.items(),aliases.items()):
        buckets[f'{ord(w[0])%16:x}'][w]=entry
    files={k+'.json.gz':packed({'version':1,'entries':v}) for k,v in buckets.items()}
    veto=(json.dumps(sorted(legacy_veto),separators=(',',':'))+'\n').encode()
    stats={'version':1,'legacyAgentVeto':{'entries':len(legacy_veto),'sha256':SHA(veto),'file':'legacy-agent-veto.json'},'dictionaryEntriesScanned':totals['scanned'],'morphynetTargetsAudited':len(graph),
           'headwords':len(edges),'formAliases':len(aliases),'newSurfaces':len((set(edges)|set(aliases))-(set(old['edges'])|set(old['forms']))),
           'explicitGlossHeadwords':sum(not n for _,_,n in edges.values()),'morphynetHeadwords':sum(bool(n) for _,_,n in edges.values()),
           'sourceSha256':{'wiktionaryManifest':SHA(manifest),'legacyDecompressed':SHA(legacy),'morphynet':digest},
           'shards':{f:{'sha256':SHA(raw),'bytes':len(raw)} for f,raw in sorted(files.items())}}
    files['legacy-agent-veto.json']=veto
    files['manifest.json']=(json.dumps(stats,sort_keys=True,indent=2)+'\n').encode()
    return files,stats
if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('morphynet',type=Path);ap.add_argument('--check',action='store_true');args=ap.parse_args()
    files,stats=build(args.morphynet.read_bytes())
    if not args.check:OUT.mkdir(exist_ok=True)
    for f,raw in files.items():
        if args.check:
            if not (OUT/f).is_file() or (OUT/f).read_bytes()!=raw:raise SystemExit('mismatch: '+f)
        else:(OUT/f).write_bytes(raw)
    print(json.dumps({k:v for k,v in stats.items() if k not in ('shards','sourceSha256')}))
