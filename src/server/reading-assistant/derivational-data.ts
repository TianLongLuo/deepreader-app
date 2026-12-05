import verifiedGroups from '../../../public/dictionaries/morphynet-en-v1.json';

export type DerivationalParts = {
  base: string;
  affix: string;
  type: 'prefix' | 'suffix';
};

// Materialize only the positively reviewed MorphyNet edges. No substring
// stripping, live inference, network lookup or reference to a user's context.
const index = new Map<string, DerivationalParts>();
for (const [label, bases] of Object.entries(verifiedGroups)) {
  const type = label.endsWith('-') ? 'prefix' : 'suffix';
  const affix = label.replace('-', '');
  for (const base of Object.keys(bases)) {
    const word = type === 'prefix' ? affix + base : base + affix;
    index.set(word, { base, affix, type });
  }
}

export function lookupDerivationalParts(word: string): DerivationalParts | null {
  // Reject punctuation, whitespace, and non-English lookalikes (e.g. Kelvin
  // sign U+212A lowercases to ASCII k). Ordinary title-case input is fine.
  if (!/^[A-Za-z]+$/.test(word)) return null;
  const edge = index.get(word.toLowerCase());
  return edge ? { ...edge } : null;
}
