/**
 * Last resort for words no dictionary knows: rough English letter-to-sound rules, in the phoneme
 * notation of misaki / Kokoro (A = eɪ, I = aɪ, O = oʊ, W = aʊ, Y = ɔɪ). Expect something
 * understandable, not right. `onUnknownWord` reports these words, so that an app can give their
 * pronunciation.
 */

const VOWELS = 'aeiouy';
const isVowel = (c: string | undefined) => c !== undefined && VOWELS.includes(c);

/** Longest patterns first. `$` = end of word. */
const GRAPHEMES: [string, string][] = [
  ['tion', 'ʃən'],
  ['sion', 'ʒən'],
  ['ture', 'ʧəɹ'],
  ['ough', 'O'],
  ['augh', 'ɔ'],
  ['eigh', 'A'],
  ['igh', 'I'],
  ['tch', 'ʧ'],
  ['dge', 'ʤ'],
  ['sch', 'sk'],
  ['ph', 'f'],
  ['th', 'θ'],
  ['sh', 'ʃ'],
  ['ch', 'ʧ'],
  ['ck', 'k'],
  ['qu', 'kw'],
  ['ng', 'ŋ'],
  ['wh', 'w'],
  ['kn', 'n'],
  ['wr', 'ɹ'],
  ['ee', 'i'],
  ['ea', 'i'],
  ['ie', 'i'],
  ['oo', 'u'],
  ['ou', 'W'],
  ['ow', 'O'],
  ['oa', 'O'],
  ['ai', 'A'],
  ['ay', 'A'],
  ['ei', 'A'],
  ['ey', 'A'],
  ['oi', 'Y'],
  ['oy', 'Y'],
  ['au', 'ɔ'],
  ['aw', 'ɔ'],
  ['ew', 'u'],
  ['ue', 'u'],
  ['ar', 'ɑɹ'],
  ['er', 'əɹ'],
  ['ir', 'ɜɹ'],
  ['ur', 'ɜɹ'],
  ['or', 'ɔɹ'],
];

const CONSONANTS: Record<string, string> = {
  b: 'b',
  d: 'd',
  f: 'f',
  h: 'h',
  j: 'ʤ',
  k: 'k',
  l: 'l',
  m: 'm',
  n: 'n',
  p: 'p',
  r: 'ɹ',
  s: 's',
  t: 't',
  v: 'v',
  w: 'w',
  x: 'ks',
  z: 'z',
};

/** Short vowel, and the long one before consonant + silent e ("cake", "pine"). */
const SHORT: Record<string, string> = { a: 'æ', e: 'ɛ', i: 'ɪ', o: 'ɑ', u: 'ʌ', y: 'ɪ' };
const LONG: Record<string, string> = { a: 'A', e: 'i', i: 'I', o: 'O', u: 'u', y: 'I' };

export function guessPhonemes(word: string, british = false): string {
  const w = word
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  // Nobody can say "xkcd" as a word.
  if (![...w].some(isVowel)) return spellLetters(w, british);
  let out = '';
  let stressed = false;
  const vowel = (ph: string) => {
    if (!stressed) {
      stressed = true;
      return `ˈ${ph}`;
    }
    return ph;
  };
  for (let i = 0; i < w.length;) {
    const rest = w.slice(i);
    // Silent final e, after at least one other vowel.
    if (rest === 'e' && i > 1 && [...w.slice(0, i)].some((c) => isVowel(c))) break;
    const g = GRAPHEMES.find(([pattern]) => rest.startsWith(pattern));
    if (g) {
      out += /^[aeiouyAIOWYɑɔəɜ]/.test(g[1]) ? vowel(g[1]) : g[1];
      i += g[0].length;
      continue;
    }
    const c = w[i]!;
    const next = w[i + 1];
    if (c === next && !isVowel(c)) {
      i++; // double consonant sounds once
      continue;
    }
    if (isVowel(c)) {
      if (c === 'y' && i === 0) {
        out += 'j';
      } else if (c === 'y' && i === w.length - 1) {
        out += w.length <= 3 ? vowel('I') : 'i';
      } else {
        const magicE =
          next !== undefined && !isVowel(next) && w[i + 2] === 'e' && i + 3 === w.length;
        out += vowel((magicE ? LONG : SHORT)[c]!);
      }
    } else if (c === 'c') {
      out += 'eiy'.includes(next ?? '') ? 's' : 'k';
    } else if (c === 'g') {
      out += 'ei'.includes(next ?? '') && i + 1 < w.length - 1 ? 'ʤ' : 'ɡ';
    } else if (c === 's' && isVowel(w[i - 1]) && isVowel(next)) {
      out += 'z';
    } else {
      out += CONSONANTS[c] ?? '';
    }
    i++;
  }
  return british ? toBritish(out) : out;
}

const LETTERS: Record<string, string> = {
  a: 'ˈA',
  b: 'bˈi',
  c: 'sˈi',
  d: 'dˈi',
  e: 'ˈi',
  f: 'ˈɛf',
  g: 'ʤˈi',
  h: 'ˈAʧ',
  i: 'ˈI',
  j: 'ʤˈA',
  k: 'kˈA',
  l: 'ˈɛl',
  m: 'ˈɛm',
  n: 'ˈɛn',
  o: 'ˈO',
  p: 'pˈi',
  q: 'kjˈu',
  r: 'ˈɑɹ',
  s: 'ˈɛs',
  t: 'tˈi',
  u: 'jˈu',
  v: 'vˈi',
  w: 'dˈʌbᵊljˌu',
  x: 'ˈɛks',
  y: 'wˈI',
  z: 'zˈi',
};

/** "PPO" -> "pˈi pˈi ˈO". */
export function spellLetters(word: string, british = false): string {
  return [...word.toLowerCase()]
    .map((c) => LETTERS[c])
    .filter((ph) => ph !== undefined)
    .map((ph) => (british ? toBritish(ph) : ph))
    .join(' ');
}

/**
 * From the American sounds above to the notation of misaki's British dictionaries: long vowels are
 * marked, Q = əʊ, and an "r" is silent unless a vowel follows.
 */
function toBritish(ph: string): string {
  return (
    ph
      .replace(/O/g, 'Q')
      .replace(/æ/g, 'a')
      .replace(/ɑ(?!ɹ)/g, 'ɒ')
      .replace(/[ɑɔɜu]/g, '$&ː')
      // The last sound of "happy" stays short, and the one of "tree" does not.
      .replace(/i(?!ɹ|$)|(?<=ˈ)i$/g, 'iː')
      .replace(/iɹ(?!ˈ?[AIQWYaiuɒɑɔəɛɜɪʌ])/g, 'ɪə')
      .replace(/Aɹ(?!ˈ?[AIQWYaiuɒɑɔəɛɜɪʌ])/g, 'ɛː')
      .replace(/(?<=[ːə])ɹ(?!ˈ?[AIQWYaiuɒɑɔəɛɜɪʌ])/g, '')
      .replace(/ɹ(?!ˈ?[AIQWYaiuɒɑɔəɛɜɪʌ])/g, 'ə')
  );
}
