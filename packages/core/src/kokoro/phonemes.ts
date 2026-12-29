// Adapted from kokoro.js (https://github.com/hexgrad/kokoro), Apache-2.0. Changes: TypeScript, the
// phonemizer is passed in, and long texts are cut instead of truncated.

/**
 * Turns words into IPA phonemes, for `en-us` or `en`. The `phonemizer` package fits. It contains
 * eSpeak NG, which is GPL-3.0, so this library neither includes nor installs it.
 */
export interface Phonemizer {
  phonemize(text: string, language: string): Promise<string[]>;
}

const punctuation = /(\s*[;:,.!?¡¿—…"«»“”(){}[\]]+\s*)+/g;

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

/** Writes out what the phonemizer would misread, such as times, years and money. */
export function normalize(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[(«]/g, '«')
    .replace(/[)»]/g, '»')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister')
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs')
    .replace(/\betc\.(?! [A-Z])/gi, 'etc')
    .replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/[$£]\d[\d,]*(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)?\b/gi, (match) =>
      money(match.replace(/,/g, '')),
    )
    .replace(/(?<=\d),(?=\d{3})/g, '')
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, timeOrYear)
    .replace(/\d*\.\d+/g, decimal)
    .replace(/(?<=\d)-(?=\d)/g, ' to ')
    .replace(/(?<=\d)S/g, ' S')
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
    .replace(/(?<=X')S\b/g, 's')
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (match) => match.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-')
    .trim();
}

function timeOrYear(match: string): string {
  if (match.includes('.')) return match;
  if (match.includes(':')) {
    const [hour, minute] = match.split(':').map(Number) as [number, number];
    if (minute === 0) return `${hour} o'clock`;
    return minute < 10 ? `${hour} oh ${minute}` : `${hour} ${minute}`;
  }
  const year = Number(match.slice(0, 4));
  if (year < 1100 || year % 1000 < 10) return match;
  const left = match.slice(0, 2);
  const right = Number(match.slice(2, 4));
  const plural = match.endsWith('s') ? 's' : '';
  if (right === 0) return `${left} hundred${plural}`;
  return right < 10 ? `${left} oh ${right}${plural}` : `${left} ${right}${plural}`;
}

function money(match: string): string {
  const dollars = match.startsWith('$');
  const unit = dollars ? 'dollar' : 'pound';
  const amount = match.slice(1);
  if (Number.isNaN(Number(amount))) return `${amount} ${unit}s`;
  const [whole, fraction] = amount.split('.') as [string, string | undefined];
  const main = `${whole} ${unit}${whole === '1' ? '' : 's'}`;
  const coins = Number((fraction ?? '').slice(0, 2).padEnd(2, '0'));
  if (coins === 0) return main;
  const one = dollars ? 'cent' : 'penny';
  const many = dollars ? 'cents' : 'pence';
  return `${main} and ${coins} ${coins === 1 ? one : many}`;
}

function decimal(match: string): string {
  const [whole, fraction] = match.split('.') as [string, string];
  return `${whole || 'zero'} point ${[...fraction].join(' ')}`;
}
