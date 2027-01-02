import { describe, expect, it, test } from 'vitest';

import { phonemizeEnglish } from '../src/kokoro/english/english.js';
import { numberWords } from '../src/kokoro/english/numbers.js';
import { guessPhonemes, spellLetters } from '../src/kokoro/english/rules.js';

// Entries as in misaki's us_gold.json and gb_gold.json.
const gold = {
  this: 'ðˈɪs',
  is: 'ɪz',
  inverted: 'ɪnvˈɜɹɾᵻd',
  pendulum: 'pˈɛnʤələm',
  pole: 'pˈOl',
  the: 'ði',
  angle: 'ˈæŋɡᵊl',
  read: { DEFAULT: 'ɹˈid', VBD: 'ɹˈɛd' },
  stop: 'stˈɑp',
  push: 'pˈʊʃ',
  episode: 'ˈɛpəsˌOd',
  balance: 'bˈæləns',
  cart: 'kˈɑɹt',
  forty: 'fˈɔɹɾi',
  two: 'tˈu',
  percent: 'pəɹsˈɛnt',
  theta: 'θˈAɾə',
};
const british = {
  explore: 'ɪksplˈɔː',
  box: 'bˈɒks',
  want: 'wˈɒnt',
  ocean: 'ˈQʃᵊn',
  pole: 'pˈQl',
};

const us = (text: string, pronunciations?: Record<string, string>) =>
  phonemizeEnglish(text, { dictionaries: [gold], british: false, pronunciations });
const gb = (text: string) => phonemizeEnglish(text, { dictionaries: [british], british: true });

/** Knows every word as itself, to show how a text is read. */
const echo: Record<string, string> = new Proxy(
  {},
  {
    getOwnPropertyDescriptor: (_, key) =>
      /^[a-z']+$/.test(String(key)) ? { configurable: true, value: key } : undefined,
    get: (_, key) => key,
  },
);
const read = (text: string) =>
  phonemizeEnglish(text, { dictionaries: [echo], british: false }).phonemes;

describe('English to phonemes', () => {
  it('looks words up and keeps punctuation that shapes the voice', () => {
    expect(us('This is an inverted pendulum: a pole.').phonemes).toBe(
      'ðˈɪs ɪz ən ɪnvˈɜɹɾᵻd pˈɛnʤələm: ɐ pˈOl.',
    );
    expect(us('«Read» the cart-pole, 42%!').phonemes).toBe(
      '“ɹˈid” ðə kˈɑɹt pˈOl, fˈɔɹɾi tˈu pəɹsˈɛnt!',
    );
  });

  it('"the" before a vowel sound', () => {
    expect(us('the angle the pole').phonemes).toBe('ði ˈæŋɡᵊl ðə pˈOl');
    expect(gb('the ocean the pole').phonemes).toBe('ði ˈQʃᵊn ðə pˈQl');
  });

  it('endings from the stem: -s, -ed, -ing', () => {
    expect(us('episodes pushes stopped balancing balanced carts').phonemes).toBe(
      'ˈɛpəsˌOdz pˈʊʃᵻz stˈɑpt bˈælənsɪŋ bˈælənst kˈɑɹts',
    );
    expect(gb('exploring boxes wanted explored').phonemes).toBe(
      'ɪksplˈɔːɹɪŋ bˈɒksɪz wˈɒntɪd ɪksplˈɔːd',
    );
  });

  it('the app’s pronunciations win; unknown words are guessed and reported', () => {
    const own = { Kokoro: 'kˈOkəɹO', pole: 'pˈɑl', the: 'ðˈi' };
    const result = us('Kokoro and Zorblat, θ, PPO', own);
    expect(result.phonemes.startsWith('kˈOkəɹO ')).toBe(true);
    expect(result.phonemes).toContain('θˈAɾə');
    expect(result.phonemes).toContain(spellLetters('PPO'));
    expect(result.guessed).toEqual(['and', 'Zorblat']);
    expect(us('THE Poles', own).phonemes).toBe('ðˈi pˈɑlz');
  });

  it('spells acronyms, also in the plural and in British', () => {
    expect(us('PPO, PCs').phonemes).toBe('pˈi pˈi ˈO, pˈi sˈiz');
    expect(gb('PRO').phonemes).toBe('pˈiː ˈɑː ˈQ');
  });
});

test.each([
  ['$5.50', 'five dollars and fifty cents'],
  ['$1,984', 'one thousand nine hundred eighty four dollars'],
  ['€20', 'twenty euros'],
  ['at 7:05.', 'at seven oh five.'],
  ['8:00am', "eight o'clock a m"],
  ['in 1984,', 'in nineteen eighty four,'],
  ['1,984 people', 'one thousand nine hundred eighty four people'],
  ['the 1990s', 'ðə nineteen nineties'],
  ['10-20 or 10–20', 'ten to twenty or ten to twenty'],
  ['50%', 'fifty percent'],
  ['-3 + .5', 'minus three plus zero point five'],
  ['rock & roll', 'rock and roll'],
  ['5kg', 'five kg'],
  ['wait...what—no', 'wait… what — no'],
  ['Dr. Who', 'doctor who'],
])('reads %s', (text, expected) => {
  expect(read(text)).toBe(expected);
});

describe('numbers', () => {
  it.each([
    ['0', 'zero'],
    ['42', 'forty-two'],
    ['1,200', 'one thousand two hundred'],
    ['0.8', 'zero point eight'],
    ['-3', 'minus three'],
    ['1984', 'nineteen eighty-four'],
    ['1905', 'nineteen oh five'],
    ['1900', 'nineteen hundred'],
    ['2000', 'two thousand'],
    ['21st', 'twenty-first'],
    ['50%', 'fifty percent'],
    ['1990s', 'nineteen nineties'],
  ])('%s', (text, words) => expect(numberWords(text)?.join(' ')).toBe(words));
  it('is null for anything else', () => expect(numberWords('4x')).toBeNull());
});

describe('letter-to-sound rules', () => {
  it.each([
    ['cake', 'kˈAk', 'kˈAk'],
    ['ship', 'ʃˈɪp', 'ʃˈɪp'],
    ['nation', 'nˈæʃən', 'nˈaʃən'],
    ['phone', 'fˈOn', 'fˈQn'],
    ['tree', 'tɹˈi', 'tɹˈiː'],
    ['happy', 'hˈæpi', 'hˈapi'],
    ['zorber', 'zˈɔɹbəɹ', 'zˈɔːbə'],
    ['fear', 'fˈiɹ', 'fˈɪə'],
  ])('%s', (word, american, british) => {
    expect(guessPhonemes(word)).toBe(american);
    expect(guessPhonemes(word, true)).toBe(british);
  });
});
