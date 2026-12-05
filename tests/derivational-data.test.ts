import { describe, expect, it } from 'vitest';
import { lookupDerivationalParts } from '@/server/reading-assistant/derivational-data';

describe('the verified English word-formation index', () => {
  it('returns one attested, spelling-exact boundary on either side', () => {
    expect(lookupDerivationalParts('Rewrite')).toEqual({ base: 'write', affix: 're', type: 'prefix' });
    expect(lookupDerivationalParts('kindness')).toEqual({ base: 'kind', affix: 'ness', type: 'suffix' });
    expect(lookupDerivationalParts('quickly')).toEqual({ base: 'quick', affix: 'ly', type: 'suffix' });
    expect(lookupDerivationalParts('unhelpful')).toEqual({ base: 'helpful', affix: 'un', type: 'prefix' });
  });

  it('abstains from speculative, misleading, inflectional and non-word matches', () => {
    for (const word of ['understand', 'recreation', 'recover', 'airship', 'treatise', 'uncle', 'only',
      'butterfly', 'happiness', 'walking', 'unfakely', 'unhappy twice', '__proto__', 'constructor', '']) {
      expect(lookupDerivationalParts(word), word).toBeNull();
    }
  });
});
