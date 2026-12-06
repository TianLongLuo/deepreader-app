import { describe, expect, it } from 'vitest';
import { lookupRootGuide } from '../src/lib/word-parts/root-catalog';

describe('reviewed English root guides', () => {
  it.each([
    ['inspect','spect'], ['spectacular','spectacle'], ['transport','port'],
    ['retract','tract'], ['construct','struct'], ['conduct','duct'],
    ['introduce','duce'], ['transfer','fer'], ['prescription','script'],
    ['transcribe','scribe'], ['predict','dict'], ['contradictory','dict'], ['invert','vert'],
    ['irreversible','vers'], ['postpone','pone'], ['expose','pose'],
    ['credible','cred'], ['incredible','cred'],
  ])('shows a real family and modern meaning for %s', (word, anchor) => {
    const guide = lookupRootGuide(word);
    expect(guide?.lemma).toBe(word);
    expect(guide?.source).toBe('editorial');
    expect(guide?.meaning?.every(Boolean)).toBe(true);
    const component = guide?.parts.find(part => part.text === anchor);
    expect(component?.gloss?.every(Boolean)).toBe(true);
    const relatives = component?.family ?? [];
    expect(relatives.length).toBeGreaterThanOrEqual(3);
    expect(relatives.length).toBeLessThanOrEqual(5);
    expect(new Set(relatives.map(x => x.word)).size).toBe(relatives.length);
    expect(relatives.some(x => x.word === word)).toBe(false);
    expect(relatives.every(x => x.gloss.every(Boolean))).toBe(true);
  });

  it('teaches spectacle as the base of spectacular without inventing -acular', () => {
    const guide = lookupRootGuide('spectacular')!;
    expect(guide.parts.map(p => p.text)).toEqual(['spectacle', '-ar']);
    expect(guide.parts[0].gloss?.join(' ')).toMatch(/spect.*看/);
    expect(guide.story?.[1]).toContain('spectacul-');
    expect(guide.parts[0].family?.map(p => p.word)).toContain('inspect');
  });

  it('selects the correct directional and negative prefix senses', () => {
    expect(lookupRootGuide('inspect')?.parts[0].gloss?.[1]).toMatch(/in|into/);
    expect(lookupRootGuide('incredible')?.parts[0].gloss?.[1]).toBe('not');
    expect(lookupRootGuide('irreversible')?.parts.map(p => p.text)).toEqual(['ir-', 're-', 'vers', '-ible']);
  });

  it.each(['respectable-lookingx', 'sport', 'report', 'important', 'corner', 'creditorish',
    'ferret', 'concentrate', 'subjectiveish', 'suspect', 'produce', 'constructor', '__proto__',
  ])('does not extrapolate from spelling or a remote historical link: %s', word => {
    expect(lookupRootGuide(word)).toBeNull();
  });

  it.each([
    ['audible','aud'], ['visible','vis'], ['disrupt','rupt'], ['attraction','tract'],
    ['inject','ject'], ['transmit','mit'], ['fragment','frag'], ['tangible','tang'],
    ['autograph','graph'], ['microphone','phone'], ['microscope','scope'],
    ['thermometer','thermo'], ['bilingual','lingu'], ['biology','bio'],
  ])('provides useful clickable roots beyond the canonical examples: %s', (word, root) => {
    const part = lookupRootGuide(word)?.parts.find(p => p.text === root);
    expect(part?.family?.length ?? 0).toBeGreaterThanOrEqual(3);
  });
});

describe('familiar free bases', () => {
  it.each([
    ['unbelievable', 'believe'], ['careless','care'], ['reusable','use'],
    ['helpless','help'], ['hopeless','hope'], ['inactive','act'], ['overwork','work'],
  ])('connects %s with its free-standing base, without dissecting that base', (w, base) => {
    const component = lookupRootGuide(w)?.parts.find(part => part.text === base);
    expect(component?.kind).toBe('base');
    expect(component?.family?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(lookupRootGuide(base)).toBeNull();
  });
});

it('renders every reviewed row and has a short, distinct bilingual list for every family control', async () => {
  const {rootEntries} = await import('../src/lib/word-parts/root-entries');
  const {additionalRootEntries} = await import('../src/lib/word-parts/root-entries-extra');
  for (const [word, pieces] of [...rootEntries, ...additionalRootEntries]) {
    const guide = lookupRootGuide(word);
    if (!pieces) { expect(guide, word).toBeNull(); continue; }
    expect(guide?.meaning?.every(Boolean), word).toBe(true);
    for (const part of guide!.parts) {
      expect(part.gloss?.every(Boolean), word).toBe(true);
      if (part.family) {
        const words = part.family.map(x => x.word);
        expect(words, word).not.toContain(word);
        expect(words.length, word).toBeGreaterThanOrEqual(3);
        expect(words.length, word).toBeLessThanOrEqual(5);
        expect(new Set(words).size, word).toBe(words.length);
        expect(part.family.every(x => x.gloss.every(Boolean)), word).toBe(true);
      }
    }
  }
});

it.each([['involuntary','volunt'], ['psychology','psycho'], ['claustrophobia','-phobia']])(
  'links the modern meaning of %s to at least three attested siblings', (word, label) => {
    expect(lookupRootGuide(word)?.parts.find(p => p.text === label)?.family?.length ?? 0).toBeGreaterThanOrEqual(3);
  });

describe('compact, reliable memory hooks', () => {
  it('opens up the base of devastation without teaching the modern adjective vast as “desolate”', () => {
    const guide = lookupRootGuide('devastation');
    expect(guide?.parts.map(p => p.text)).toEqual(['de-', 'vast', '-ation']);
    expect(guide?.parts[0].gloss?.[0]).toBe('彻底');
    const anchor = guide?.parts[1];
    expect(anchor).toMatchObject({kind:'root'});
    expect(anchor?.gloss?.[0]).toMatch(/古义.*荒芜|荒芜.*古义/);
    expect(guide?.meaning?.[0]).toMatch(/荒芜/);
    expect(guide?.story?.[0]).toMatch(/vast.*广阔/);
    expect(anchor?.family?.map(item => item.word)).toEqual(expect.arrayContaining(['vast', 'waste', 'devastate']));
    expect(anchor?.family?.find(x => x.word === 'vast')?.gloss?.[0]).toMatch(/广阔/);
    expect(lookupRootGuide('vast')).toBeNull();
  });

  it('distinguishes the literal image of tone-deaf from the figurative meaning', () => {
    const guide = lookupRootGuide('tone-deaf');
    expect(guide?.parts.map(p => [p.text, p.kind])).toEqual([['tone','base'],['deaf','base']]);
    expect(guide?.meaning?.[0]).toMatch(/音高/);
    expect(guide?.story?.[0]).toMatch(/比喻.*感受/);
    expect(guide?.story?.[1]).toMatch(/figurativ/i);
  });
});

it.each([
  ['abandonment','abandon','抛下'],
  ['adjustment','adjust','调节'],
  ['accomplishment','accomplish','完成'],
  ['accessibility','accessible','用得上'],
  ['hesitation','hesitate','犹豫'],
  ['displacement','displace','挪开'],
])('has a bilingual memory cue on the lexical base of %s, not a noun-ending definition', (word,base,cue) => {
  const guide=lookupRootGuide(word);
  expect(guide?.parts.find(p=>p.text===base)?.gloss?.[0]).toContain(cue);
  expect(guide?.meaning?.every(Boolean)).toBe(true);
});
