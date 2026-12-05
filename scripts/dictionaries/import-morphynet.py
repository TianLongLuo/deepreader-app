"""Regenerate the curated, English-only DeepReader index. Standard library, no network.
Fetch the exact SOURCE_URL below yourself, then run:
  python3 scripts/dictionaries/import-morphynet.py /path/to/eng.derivational.v1.tsv
Add --check to verify the tracked index without writing anything.
"""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
REV = "378144f64df58c78db5245af19d16a511ccecf3a"
SOURCE_URL = f"https://raw.githubusercontent.com/kbatsuren/MorphyNet/{REV}/eng/eng.derivational.v1.tsv"
SHA256 = "5920edacc1888b14464fc5cd96beea0a721221d56d1dc0e49de22f4c7c537c50"
REVIEWED = Path(__file__).with_name("morphynet-reviewed.txt")
OUTPUT = ROOT / "public/dictionaries/morphynet-en-v1.json"


def load_reviewed(text):
    words = {}
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        label, *targets = line.split()
        if not re.fullmatch(r"(?:[a-z]+-|-[a-z]+)", label) or not targets:
            raise ValueError(f"Bad affix label: {label}")
        for target in targets:
            if not re.fullmatch(r"[a-z]+", target) or target in words:
                raise ValueError(f"Invalid or duplicate reviewed word: {target}")
            words[target] = label
    if not words:
        raise ValueError("Empty review list")
    return words


def build(raw, reviewed):
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise ValueError(f"Source SHA-256 mismatch; use {SOURCE_URL}")
    edges = defaultdict(dict)
    # Each TSV line represents one derivation. For each reviewed target, keep
    # ALL proposed splits before filtering; never resolve ambiguity by order.
    for n, row in enumerate(raw.decode("utf-8").split("\n"), 1):
        cols = row.rstrip("\r").split("\t")
        if len(cols) != 6:
            continue
        base, target, base_pos, target_pos, affix, side = cols
        if target.lower() not in reviewed:
            continue
        key = (base, target, affix, side)
        candidates = edges[target.lower()]
        candidates.setdefault(key, (n, set()))[1].add((base_pos, target_pos))

    groups = defaultdict(dict)
    bad = []
    for word, label in reviewed.items():
        candidates = edges[word]
        if len(candidates) == 1:
            (base, target, affix, side), (line, pos) = next(iter(candidates.items()))
            prefix = label.endswith("-")
            derived = affix + base if prefix else base + affix
            if (target == word == derived and re.fullmatch("[a-z]+", base)
                    and side == ("prefix" if prefix else "suffix") and affix == label.strip("-")
                    and (label != "-ly" or ("J", "R") in pos)):
                groups[label][base] = line
                continue
        bad.append(word)
    if bad:
        raise ValueError("Missing, ambiguous, or incompatible reviewed edges: " + ", ".join(bad))
    # The line number permits an exact audit in the pinned input; grouping by
    # affix gives a compact, lossless encoding without duplicating each target.
    return (json.dumps(groups, sort_keys=True, separators=(",", ":")) + "\n").encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tsv", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    reviewed = load_reviewed(REVIEWED.read_text(encoding="utf-8"))
    output = build(args.tsv.read_bytes(), reviewed)
    if args.check:
        if OUTPUT.read_bytes() != output:
            sys.exit("English derivation index differs; regenerate it")
    else:
        OUTPUT.write_bytes(output)
    print(f"Verified {len(reviewed)} MorphyNet word-formation records, {len(output)} bytes")


if __name__ == "__main__":
    main()
