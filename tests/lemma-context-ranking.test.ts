import { describe, expect, it } from 'vitest';
import { rankLemmaCandidates } from '@/lib/lemma-context-ranking';

const noun = { lemma: 'mes', partOfSpeech: 'noun', meanings: ['月，月份'] };
const verb = { lemma: 'mesar', partOfSpeech: 'verb', meanings: ['揪（头发或胡须）'] };
const rank = (text?: string) => rankLemmaCandidates('meses', 'es', text, [verb,noun]);

describe('contextual ranking of verified lemma alternatives', () => {
  it.each([
    'Pero hace unos seis meses dejó la escuela.',
    'Hace unos SEIS MESES que no lo veo.',
    'Pasaron 6 meses.',
    'Pasaron veintiséis meses.',
    'Pasaron veintise\u0301is meses.',
    'Después de treinta y dos meses se mudó.',
    'Estos meses fueron tranquilos.',
    'Mis meses allí fueron estupendos.',
  ])('prefers the noun when the immediate Spanish grammar identifies a quantity or a nominal phrase: %s', (context) => {
    expect(rank(context)).toEqual({ primary: noun, alternatives: [verb] });
  });

  it.each([
    'No te meses la barba.',
    'Espero que no te meses la barba.',
    'Pide que te meses la barba.',
    'Espero que tú no te meses la barba.',
    'Tú meses el cabello.',
  ])('does not always prefer the noun over the genuine verb form: %s', (context) => {
    expect(rank(context)).toEqual({ primary: verb, alternatives: [noun] });
  });

  it.each([
    undefined,
    'meses',
    'meses…',
    'Los meses',
    'Hablé con ella meses después.',
    'Pidió a todos que trabajaran para ellos meses antes.',
    'Fue ayer; los seis meses',
    'Hubo seis. Meses después volvió.',
    'Hubo seis; meses después volvió.',
    'Hubo seis\n\nMeses después volvió.',
    'Hay seis contrameses.',
    'Quedan seis meses, pero no te meses la barba.',
    'Quedan seis meses. ¿Meses?',
  ])('keeps the unranked alternatives when a unique context is not known: %s', (context) => {
    expect(rank(context)).toEqual({ primary: null, alternatives: [verb,noun] });
  });

  it('does not invent a lemma, assume rules across source languages, or rank between same-POS senses', () => {
    const anotherVerb = {lemma:'ser',partOfSpeech:'verb'};
    expect(rankLemmaCandidates('fui','es','Yo fui a Madrid.',[anotherVerb,{lemma:'ir',partOfSpeech:'verb'}]).primary).toBeNull();
    expect(rankLemmaCandidates('meses','en','Hay seis meses.',[verb,noun]).primary).toBeNull();
    expect(rankLemmaCandidates('meses','es','Hay seis meses.',[verb]).primary).toBeNull();
    expect(rankLemmaCandidates('meses','es','Hay seis meses.',[])).toEqual({primary:null,alternatives:[]});
  });

  it('supports compatible dictionary POS notations without ranking mixed candidates', () => {
    const abbrevNoun = {...noun,partOfSpeech:'n.'};
    const mixed = {lemma:'mixed',partOfSpeech:'noun / verb'};
    expect(rankLemmaCandidates('meses','es','Hay seis meses.',[verb,abbrevNoun]))
      .toEqual({primary:abbrevNoun,alternatives:[verb]});
    expect(rankLemmaCandidates('meses','es','Hay seis meses.',[verb,mixed,abbrevNoun]))
      .toEqual({primary:null,alternatives:[verb,mixed,abbrevNoun]});
    const adjective = {lemma:'atento',partOfSpeech:'adjective'};
    expect(rankLemmaCandidates('atentas','es','Mis atentas vecinas.',[verb,noun,adjective]).primary).toBeNull();
  });
});
