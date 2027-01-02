// Adapted from kokoro.js (https://github.com/hexgrad/kokoro), Apache-2.0. Changes: TypeScript, the
// phonemizer is passed in, and long texts are cut instead of truncated.
import { clockTimes, initials, money, ranges, titles } from './text.js';

/**
 * Turns words into IPA phonemes, for `en-us` or `en`. The `phonemizer` package fits. It contains
 * eSpeak NG, which is GPL-3.0, so this library neither includes nor installs it.
 */
export interface Phonemizer {
  phonemize(text: string, language: string): Promise<string[]>;
}

const punctuation = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g;

/** For a phonemizer that the app passes in. It is expected to behave like eSpeak. */
export async function toPhonemes(
  text: string,
  british: boolean,
  phonemizer: Phonemizer,
): Promise<string> {
  // The phonemizer drops punctuation, which Kokoro uses for its rhythm, so go around it.
  const normalized = normalize(text);
  const parts: (string | Promise<string>)[] = [];
  const words = async (part: string): Promise<string> =>
    (await phonemizer.phonemize(part, british ? 'en' : 'en-us')).join(' ');
  let end = 0;
  for (const match of normalized.matchAll(punctuation)) {
    if (match.index > end) parts.push(words(normalized.slice(end, match.index)));
    parts.push(match[0]);
    end = match.index + match[0].length;
  }
  if (end < normalized.length) parts.push(words(normalized.slice(end)));

  const phonemes = (await Promise.all(parts))
    .join('')
    .replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ')
    .replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
    .replace(/ʲ/g, 'j')
    .replace(/r/g, 'ɹ')
    .replace(/x/g, 'k')
    .replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z');
  return (british ? phonemes : phonemes.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di')).trim();
}

/** Kokoro takes about 510 phonemes at a time. Cuts at a space near the limit. */
export function cut(phonemes: string, limit = 500): string[] {
  const parts: string[] = [];
  let rest = phonemes;
  while (rest.length > limit) {
    const space = rest.lastIndexOf(' ', limit);
    const end = space > 0 ? space : limit;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** Writes out what eSpeak would misread, such as times, years and money. */
export function normalize(text: string): string {
  const quotes = text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[(«]/g, '«')
    .replace(/[)»]/g, '»')
    .replace(/[^\S\n]+/g, ' ');
  const words = titles(quotes).replace(/\b(y)eah?\b/gi, "$1e'a");
  const numbers = clockTimes(money(words).replace(/(?<=\d),(?=\d{3})/g, ''))
    .replace(/\d*\.\d+|\b\d{4}s?\b/g, year)
    .replace(/\d*\.\d+/g, decimal);
  return initials(
    ranges(numbers)
      .replace(/(?<=\d)S/g, ' S')
      .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
      .replace(/(?<=X')S\b/g, 's'),
  ).trim();
}

function year(match: string): string {
  if (match.includes('.')) return match;
  const year = Number(match.slice(0, 4));
  if (year < 1100 || year % 1000 < 10) return match;
  const left = match.slice(0, 2);
  const right = Number(match.slice(2, 4));
  const plural = match.endsWith('s') ? 's' : '';
  if (right === 0) return `${left} hundred${plural}`;
  return right < 10 ? `${left} oh ${right}${plural}` : `${left} ${right}${plural}`;
}

function decimal(match: string): string {
  const [whole, fraction] = match.split('.') as [string, string];
  return `${whole || 'zero'} point ${[...fraction].join(' ')}`;
}
