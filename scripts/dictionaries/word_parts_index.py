"""Build the offline English word-parts graph. See /dictionaries/word-parts-NOTICE.txt.

  .runtime/frequency/bin/python scripts/dictionaries/word_parts_index.py /path/to/eng.derivational.v1.tsv [--check]
"""
import argparse
import collections
import gzip
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "public/dictionaries"
OUT = DATA / "word-parts-en-v2.json.gz"
WIKI = DATA / "wiktionary-compact-2026-09-27"
MORPHY_HASH = "5920edacc1888b14464fc5cd96beea0a721221d56d1dc0e49de22f4c7c537c50"
BASIC_RANK, LEXICON_RANK = 2500, 250000
WORD = re.compile(r"[a-z]{1,64}")
POS = {"J":"adj", "N":"noun", "V":"verb", "R":"adv"}
# POS pairs are *positive* gates, never a suffix-stripping heuristic.
GATES = {
  "ly": "JR", "ness": "JN", "less": "NJ", "ful": "NJ", "able":"VJ", "ible":"VJ",
  "ment":"VN", "ship":"NN", "hood":"NN JN", "ism":"NN JN", "ist":"NN JN",
  "ize":"NV JV", "ise":"NV JV", "er":"VN", "or":"VN", "ity":"JN",
  "al":"NJ", "ation":"VN", "ion":"VN", "ish":"NJ JJ",
  "un":"JJ VV", "non":"JJ NN", "mis":"VV NN", "pre":"VV NN JJ", "re":"VV NN",
  "post":"JJ NN", "over":"VV JJ NN", "under":"VV JJ NN", "inter":"VV JJ NN",
  "sub":"NN JJ", "anti":"NN JJ NJ", "multi":"NN JJ NJ", "semi":"NN JJ",
  "dis":"VV JJ NN", "co":"NN VV", "trans":"JJ NN", "im":"JJ", "ir":"JJ",
  "il":"JJ", "in":"JJ", "phobia":"NN", "like":"NJ JJ", "ive":"VJ", "ous":"NJ",
  "dom":"NN JN", "ward":"NR NJ", "wards":"NR", "ology":"NN", "logy":"NN",
  "counter":"NN VV", "de":"VV NV", "super":"NN JJ", "bi":"NN NJ JJ", "tri":"NN NJ JJ",
  "mono":"NN NJ JJ", "poly":"NN NJ JJ", "mid":"NN JJ", "micro":"NN JJ", "macro":"NN JJ",
  "neo":"NN JJ", "auto":"NN JJ VV", "hyper":"NN JJ", "hypo":"NN JJ", "ultra":"NN JJ",
  "mini":"NN JJ", "pseudo":"NN JJ", "tele":"NN JJ VV", "intra":"JJ",
}
SUFFIXES = set("ly ness less ful able ible ment ship hood ism ist ize ise er or ity al ation ion ish phobia like ive ous dom ward wards ology logy".split())
# A genuine minor sense can still be the wrong reading aid for the modern headword.
BLOCKED = set("""
  only family early supply apply rely imply holy ally daily friendly lovely mother father brother sister
  corner butter water summer winter cupboard hardly lately barely fairly nearly presently shortly really
  actually literally business awful artful handful understand undertake undergo underpin underground
  underneath underhand underwrite overcome overlook overthrow overseer overtake overture overcast overalls
  overboard overseas recover recount recreation recreate resort repair release resign remark relay reside
  relate relapse remove refrain retire retort regard reform represent repeat retail repress recite rebut
  recall restrain reply refuse retreat restore reduce relax pretext pretend prepare precise present pressure
  dismay display discover discount disease dispatch dispose despite disaster consist constructor inflammable
  invaluable infamous income index increase include incense infant injury inquest intact intense intend indeed
  inward indulge invest invite input interest immense imitate import impose impart impel immune erupt uncle
  unity union unit unique unite unison island mischief mistake mister missive postulate postage prelate
  saucer butler porter dresser quarter tender pitcher locker ruler striker drawer banker counter suffer
  passenger partner primer mineral animal integral hospital college courage heritage advantage manger finger
  ginger danger airship bishop worship together through thorough belong become news means series species
  ashes goods customs quarters works arms savings belongings proceedings underwear bootless
""".split())
FORM = re.compile(
 r"(?:plural of |(?:simple past and past participle|simple past|past participle|"
 r"present participle and gerund|present participle|gerund|third-person singular simple present indicative) of )"
 r"([a-z]+)\.?$", re.I)
FORM_HINT = re.compile(r"\b(?:plural|participle|gerund|indicative|simple past|inflection|alternative form|alternative spelling|comparative form|superlative form) of\b", re.I)

def related(gloss, base):
    """Check that the already-attested base or a morphological relative occurs in the sense."""
    stems = {base}
    if len(base)>3 and base.endswith("e"): stems.add(base[:-1])
    if len(base)>3 and base.endswith("y"): stems.add(base[:-1]+"i")
    return any(tok==base or any(len(s)>=3 and tok.startswith(s) and tok[len(s):] in
               {"s","es","d","ed","ing","er","ers","or","ion","ions","ation","ations","ive","ly","able","ness","ity","ment","ments","ant","ance","ence","ances","ences"}
               for s in stems) for tok in re.findall("[a-z]+",gloss.lower()))

def regular_form(base, word):
    variants={base+s for s in ("s","es","d","ed","ing")}
    if base.endswith("y"): variants.update([base[:-1]+"ies",base[:-1]+"ied"])
    if base.endswith("e"): variants.add(base[:-1]+"ing")
    if base.endswith("ie"): variants.add(base[:-2]+"ying")
    if len(base)>1 and base[-1] not in "aeiou": variants.update([base+base[-1]+"ed",base+base[-1]+"ing"])
    return word in variants

def inflection(word, pos, definitions):
    if not WORD.fullmatch(word) or "name" in pos or word in BLOCKED: return None
    bases, other = set(), []
    for gloss in definitions:
        match=FORM.fullmatch(gloss.strip())
        if match:
            required = "noun" if gloss.lower().startswith("plural of ") else "verb"
            if required not in pos: return None
            bases.add(match[1].lower())
        elif FORM_HINT.search(gloss): return None  # Unparsed or dialectal competitor.
        else: other.append(gloss)
    if len(bases)!=1: return None
    base=bases.pop()
    if base==word or not WORD.fullmatch(base): return None
    # Pure form-of senses can also prove irregular spellings. Mixed senses
    # require a regular spelling AND independent lexical evidence for every sense.
    # Reviewed participial adjective with independent lexicalized dictionary
    # glosses; it still requires the actual compatible English form-of sense.
    if (word,base)==("misguided","misguide") and set(pos)=={"adj","verb"}:return base
    if other and (not regular_form(base,word) or not all(related(g,base) for g in other)): return None
    return base

# Require positive semantic cues in the first supplied sense. This sacrifices
# some useful secondary senses rather than accepting marginal/archaic ones.
CUES={
    "ly":r"\b(manner|way|fashion|degree|with|by|according|from|as|in|to be|becomes?)\b",
    "ness":r"\b(quality|state|condition|property|fact|extent|degree|instance|characteristic|being)\b",
    "less":r"\b(without|lacks?|lacking|devoid|free|no|not)\b",
    "ful":r"\b(full|filled|having|showing|characterized|possessing|exhibiting|amount)\b",
    "able":r"\b(can|able|capable|possible|suitable|may)\b", "ible":r"\b(can|able|capable|possible|may)\b",
    "er":r"^(?:one|a person|someone|somebody|something|an? (?:device|machine|tool|person|instrument))\b",
    "or":r"^(?:one|a person|someone|somebody|something|an? (?:device|machine|tool|person|instrument))\b",
    "ment":r"\b(act|action|process|result|state|instance|means|that which)\b",
    "ion":r"\b(act|action|process|result|state|instance|that which)\b",
    "ation":r"\b(act|action|process|result|state|instance|that which)\b",
    "ity":r"\b(state|quality|property|condition|degree|extent|being|something that is)\b",
    "hood":r"\b(state|period|time|quality|condition|status|collective|being)\b",
    "ship":r"\b(state|office|position|relation|relationship|rank|condition|quality|skill|being)\b",
    "ist":r"\b(one who|person who|someone who|specialist|proponent|practitioner|adherent)\b",
    "ism":r"\b(belief|practice|system|doctrine|theory|philosophy|movement)\b",
    "ish":r"\b(somewhat|rather|resembling|similar|like|approximately|slightly)\b",
    "al":r"\b(pertaining|regarding|concerning|relating|related|characteristic|of or)\b",
    "ize":r"\b(make|become|convert|turn|render)\b", "ise":r"\b(make|become|convert|turn|render)\b",
    "phobia":r"\b(fear|aversion)\b", "un":r"\b(not|reverse|undo|lacking|opposite|without|remove|no longer)\b",
    "non":r"\b(not|without|absence|lacking|excluding|other than)\b",
    "mis":r"\b(wrong|wrongly|improperly|incorrectly|badly|erroneously|mistakenly|bad|poor)\b",
    "pre":r"\b(before|beforehand|advance|prior|previous)\b", "post":r"\b(after|following|subsequent)\b",
    "re":r"\b(again|once more|anew|previous|back)\b",
    "over":r"\b(too|excessively|excessive|above|more than|over)\b",
    "under":r"\b(insufficiently|inadequately|not enough|below|under|too little|less than)\b",
    "inter":r"\b(between|among|together|mutually|one another|each other)\b",
    "sub":r"\b(secondary|subordinate|below|less than|smaller|subdivision|part of|beneath|under)\b",
    "anti":r"\b(against|opposed|oppos(?:es|ing|ition)|prevents?|counteracts?)\b",
    "multi":r"\b(many|multiple|several|more than one|numerous)\b",
    "semi":r"\b(half|partly|partially|in part|somewhat)\b",
    "dis":r"\b(opposite|reverse|not|lack|undo|remove)\b",
    "co":r"\b(together|joint|jointly|shared|with|fellow)\b",
    "trans":r"\b(across|beyond|through|crossing)\b",
    "like":r"\b(resembling|similar|like|typical)\b",
    "ive":r"\b(tending|relating|having|causing|serving|capable)\b",
    "ous":r"\b(having|full|possessing|characterized|containing|resembling)\b",
    "dom":r"\b(state|condition|territory|collectively|collective|realm)\b",
    "ward":r"\b(toward|towards|direction)\b", "wards":r"\b(toward|towards|direction)\b",
    "logy":r"\b(study|science|branch|discipline)\b", "ology":r"\b(study|science|branch|discipline)\b",
    "counter":r"\b(against|oppos\w*|counter\w*|in response|contrary)\b",
    "de":r"\b(remove|reverse|undo|strip|reduce|without|removal)\b",
    "super":r"\b(above|exceeds?|very|extremely|larger|greater|superior|beyond)\b",
    "bi":r"\b(two|twice|both)\b", "tri":r"\b(three|thrice)\b", "mono":r"\b(one|single)\b",
    "poly":r"\b(many|multiple|several|more than one)\b", "mid":r"\b(middle|midway|halfway)\b",
    "micro":r"\b(small|microscopic|tiny|miniature)\b", "macro":r"\b(large|large-scale)\b",
    "neo":r"\b(new|modern|revived|revival)\b", "auto":r"\b(self|itself|automatic|automatically)\b",
    "hyper":r"\b(excessive|excessively|too|above|abnormally|high)\b", "hypo":r"\b(below|under|deficiency|low)\b",
    "ultra":r"\b(extremely|extreme|beyond|very)\b", "mini":r"\b(small|miniature)\b",
    "pseudo":r"\b(false|resembles|pretend|imitation|appears|resembling)\b", "tele":r"\b(distance|distant|remote|remotely)\b",
    "intra":r"\b(within|inside)\b",
}

def semantic_cue(base,affix,glosses):
    if not glosses: return False
    g=glosses[0].lower()
    if re.search(r"\b(archaic|obsolete|historical|dated|surname|alternative spelling|rare|dialectal)\b", g):return False
    g=re.sub(r"^\([^)]*\)\s*", "", g)
    cue=CUES.get(affix,r"\b(not|opposite|lack|lacking|without)\b")
    if related(g,base) and re.search(cue,g):return True
    # Negative adjectives often give a short synonymous first gloss followed
    # by an explicit "Not BASE" sense. Only accept this strict positive pattern.
    if affix in {"in","im","il","ir","un","non"} and len(glosses)>1 and len(g.split())<=6:
        return bool(re.match(r"^not "+re.escape(base)+r"\b",glosses[1],re.I))
    return False


def select_edge(target, base, bpos, tpos, affix, side, base_pos, target_pos, glosses, reviewed=False):
    if not WORD.fullmatch(base) or not WORD.fullmatch(target) or target in BLOCKED or len(base)<3: return False
    if side != ("suffix" if affix in SUFFIXES else "prefix") or affix not in GATES: return False
    exact=target==(base+affix if side=="suffix" else affix+base)
    if not exact:
        if side!="suffix":return False
        # These patterns only VERIFY the spelling of a pinned source row.
        alternatives=set()
        if base.endswith("e"): alternatives.add(base[:-1]+affix)
        if base.endswith("y"): alternatives.add(base[:-1]+"i"+affix)
        if base[-1] in "bcdfglmnprstz": alternatives.add(base+base[-1]+affix)
        if affix=="ity" and base.endswith("ble"):alternatives.add(base[:-2]+"ility")
        if affix=="ation" and base.endswith("y"):alternatives.add(base[:-1]+"ic"+affix)
        if affix=="ly":
            if base.endswith("le"):alternatives.add(base[:-1]+"y")
            if base.endswith("ic"):alternatives.add(base+"ally")
        if target not in alternatives: return False
    if reviewed and exact: return True  # Positive editorial review of this exact source-backed edge.
    if bpos+tpos not in GATES[affix].split() or POS[bpos] not in base_pos or POS[tpos] not in target_pos: return False
    if "name" in target_pos: return False
    return semantic_cue(base,affix,glosses)

def clear_monosyllable(ipa):
    # Conservative positive signal from a simple phonemic transcription only.
    match = re.fullmatch(r"/([^/()\s.ˌ]+?)/",ipa)
    if not match: return False
    phon=match[1]
    if "\u0329" in phon or "ᵊ" in phon: return False # syllabic consonant / uncertain nucleus
    nuclei=re.findall(r"a[ɪʊ]|e[ɪ]|o[ʊ]|ə[ʊ]|ɔ[ɪ]|[aeiouɑɐɒæɛɜɞəɚɝɪɔɵʊʌyœøɶ]",phon)
    return len(nuclei)==1

def build(tsv):
    from importlib.metadata import version
    import wordfreq
    if version("wordfreq")!="3.1.1":raise ValueError("expected wordfreq 3.1.1")
    freqdata=Path(wordfreq.__file__).resolve().parent/"data/large_en.msgpack.gz"
    if hashlib.sha256(freqdata.read_bytes()).hexdigest()!="dffae8066b78dce0a6667cf5f58e567054f902674667090a7ac8a8a44628b05c":raise ValueError("wordfreq checksum mismatch")
    if hashlib.sha256(tsv).hexdigest()!=MORPHY_HASH:raise ValueError("wrong MorphyNet TSV; see word-parts-NOTICE.txt")
    words=wordfreq.top_n_list("en",LEXICON_RANK,wordlist="large")
    common=set(words)
    basic={w for w in words[:BASIC_RANK] if WORD.fullmatch(w)}
    reviewed={}
    for line in (Path(__file__).parent/"morphynet-reviewed.txt").read_text().splitlines():
        if not line or line.startswith("#"):continue
        label,*ws=line.split();reviewed.update({w:label for w in ws})
    candidates=collections.defaultdict(dict)
    needed=set()
    for n,line in enumerate(tsv.decode().splitlines(),1):
        row=line.split("\t")
        if len(row)!=6: continue
        b,t,bp,tp,a,side=row
        if t.lower() not in common and t.lower() not in reviewed:continue
        options=candidates[t.lower()]
        options.setdefault((b,t,a,side),[]).append((bp,tp,n))
        needed.add(b)
    records={}
    eligible_forms={}
    monosyllables=set()
    manifest=json.loads((WIKI/"manifest.json").read_bytes())["languages"]["en"]["shards"]
    if set(manifest)!={f"{i:02x}" for i in range(256)}:raise ValueError("invalid dictionary manifest")
    for key in sorted(manifest):
        f=WIKI/"en"/(key+".bin")
        raw=f.read_bytes()
        if hashlib.sha256(raw).hexdigest()!=manifest[f.stem]["sha256"]:raise ValueError(f"checksum: {f.name}")
        for w,(original,ipa,ps,gs) in json.loads(gzip.decompress(raw)).items():
            if w in needed or w in common or w in reviewed:
                records[w]=(ps,gs)
                if clear_monosyllable(ipa): monosyllables.add(w)
            # Process full shipped dictionary so low-frequency inflections of
            # a useful indexed headword (e.g. constructions) are not discarded.
            if w.endswith(("s","d","ing")) or w in common:
                base=inflection(w,ps,gs)
                if base: eligible_forms[w]=base
    # Explicit review of two short, semantically transparent verb families
    # whose modern first gloss is synonymous rather than formulaic. They must
    # still have the specified exact source edge, spelling and dictionary POS.
    extra={("disappear","appear","dis"),("misguide","guide","mis")}
    edges={}
    for word,opts in candidates.items():
        if word not in records: continue
        selected={}
        for (base,t,src_affix,side),rows in opts.items():
            if word!=t or base not in records:continue
            if src_affix=="ally" and not (base.endswith("ic") and t==base+"ally"):continue
            affix="ly" if src_affix=="ally" else src_affix
            label=affix+"-" if side=="prefix" else "-"+affix
            manual=(reviewed.get(word)==label or ((word,base,affix) in extra and
                    "verb" in records[base][0] and "verb" in records[word][0]))
            for bp,tp,n in rows:
                if select_edge(word,base,bp,tp,affix,side,records[base][0],records[word][0],records[word][1],manual):
                    selected[(base,t,src_affix,side)]=[base,label,n];break
        if not selected:continue
        # Only documented alternatives can count as the same decomposition:
        # a surface/canonical negative allomorph, or a prefix and suffix whose
        # attachment can occur in either order. In the latter case look for the
        # same inner lexeme in BOTH incoming MorphyNet paths (a complete square).
        for (base,t,affix,side),out in selected.items():
            norm=out[1]
            ok=True
            for k in opts:
                if k==(base,t,affix,side):continue
                ob,ot,oa,os=k
                if ob==base and ot==t and os==side and ({oa,affix}<=set(("in","im","il","ir")) or {oa,affix}=={"ally","ly"}):
                    if k in selected and selected[k][:2]!=out[:2]:ok=False
                    continue
                if ot!=word or os==side:ok=False;break
                if norm=="-ly" and os=="prefix":
                    # For a transparent -ly adverb, the adjective explicitly
                    # named in the sense is the desired dictionary headword,
                    # independent of which affix a linguist attaches first.
                    if semantic_cue(base,"ly",records[word][1]):continue
                left={inner for inner,_,a,d in candidates.get(base,{}) if d==os and a==oa}
                right={inner for inner,_,a,d in candidates.get(ob,{}) if d==side and a==affix}
                if not left.intersection(right) or k in selected:ok=False;break
            if ok:
                edges[word]=out;break
    keep=set(common)|set(edges)|set(needed)
    forms={word:b for word,b in eligible_forms.items() if b in records and (b in edges or word in keep or (b in common and len(b)>4))}
    # Include long-tail inflections of already-indexed forms, e.g. plural gerunds.
    forms.update({word:b for word,b in eligible_forms.items() if b in forms})
    basic|=(monosyllables&(set(forms)|set(forms.values())|set(edges)))
    return {"version":2,"basic":sorted(basic),"edges":edges,"forms":forms}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("tsv",type=Path)
    p.add_argument("--check",action="store_true")
    a=p.parse_args()
    data=build(a.tsv.read_bytes())
    raw=(json.dumps(data,sort_keys=True,separators=(",",":"))+"\n").encode()
    if a.check:
        if gzip.decompress(OUT.read_bytes())!=raw: raise SystemExit("Index does not match sources.")
    else:
        # GzipFile sets deterministic mtime, filename and OS fields.
        with OUT.open("wb") as f, gzip.GzipFile(fileobj=f,mode="wb",filename="",mtime=0) as g:g.write(raw)
    print(f'{len(data["edges"])} derivational headwords; {len(data["forms"])} authenticated form→lemma links; {len(data["basic"])} basic/short-syllable exclusions; {OUT.stat().st_size} packed bytes')
if __name__=="__main__":main()
