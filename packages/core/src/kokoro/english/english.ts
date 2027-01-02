/**
 * English text -> phonemes for Kokoro, from misaki's pronunciation dictionaries (the notation Kokoro
 * was trained on), with the endings misaki derives (-s, -ed, -ing), numbers, acronyms, the app's own
 * pronunciations, and letter-to-sound rules as a last resort.
 *
 * The rules for endings and articles derive from misaki (https://github.com/hexgrad/misaki),
 * Apache-2.0. Changes: TypeScript, and simplified to work without part-of-speech tagging.
 */
import { clockTimes, initials, money, ranges, titles } from '../text.js';
import { numberWords } from './numbers.js';
import { guessPhonemes, spellLetters } from './rules.js';

/** misaki's format: word -> phonemes, or part of speech -> phonemes for words like "read". */
export type Dictionary = Record<string, string | Record<string, string | null>>;

export interface EnglishConfig {
  /** In order of trust (misaki: gold, then silver). */
  dictionaries: readonly Dictionary[];
  /** Must match the dictionaries. */
  british: boolean;
  /** Word -> phonemes. Ignores case, and wins over the dictionaries. */
  pronunciations?: Readonly<Record<string, string>> | undefined;
}

export interface Phonemized {
  phonemes: string;
  /** Words only the letter-to-sound rules could read. */
  guessed: string[];
}

/** Punctuation Kokoro knows; it shapes pauses and intonation. */
const PUNCTUATION = new Set([...';:,.!?—…"()“”']);
const VOWEL_START = /^[ˈˌ]?[AIOQWYaeiouæɑɐɒɔəɛɜɪʊʌᵊᵻ]/;

const GREEK: Record<string, string> = {
  α: 'alpha',
  β: 'beta',
  γ: 'gamma',
  δ: 'delta',
  ε: 'epsilon',
  θ: 'theta',
  λ: 'lambda',
  μ: 'mu',
  π: 'pi',
  σ: 'sigma',
  τ: 'tau',
  φ: 'phi',
  ω: 'omega',
  Δ: 'delta',
  Ω: 'omega',
};
/** Articles as they sound in a sentence, not as dictionary headwords ("A" is the letter). */
const REDUCED: Record<string, string> = { a: 'ɐ', an: 'ən' };

interface Token {
  lead: string;
  core: string;
  trail: string;
  phonemes: string;
}

export function phonemizeEnglish(text: string, config: EnglishConfig): Phonemized {
  return new EnglishReader(config).read(text);
}

class EnglishReader {
  private readonly dictionaries: readonly Dictionary[];
  private readonly british: boolean;
  private readonly own: ReadonlyMap<string, string>;
  private readonly guessed: string[] = [];

  constructor({ dictionaries, british, pronunciations = {} }: EnglishConfig) {
    this.dictionaries = dictionaries;
    this.british = british;
    this.own = new Map(
      Object.entries(pronunciations).map(([word, ph]) => [straight(word).toLowerCase(), ph]),
    );
  }

  read(text: string): Phonemized {
    const tokens = writeOut(text)
      .split(/\s+/)
      .filter(Boolean)
      .map((raw): Token => {
        const match = /^([^\p{L}\p{N}]*)(.*?%?)([^\p{L}\p{N}]*)$/su.exec(raw)!;
        const [, lead, core, trail] = match as unknown as [string, string, string, string];
        return {
          lead: punctuation(lead),
          core,
          trail: punctuation(trail),
          phonemes: core && this.token(core),
        };
      });
    tokens.forEach((token, i) => {
      if (token.core.toLowerCase() !== 'the' || this.own.has('the')) return;
      const next = tokens.slice(i + 1).find((item) => item.phonemes);
      const beforeVowel = next && VOWEL_START.test(next.phonemes) && !token.trail;
      token.phonemes = beforeVowel ? 'ði' : 'ðə';
    });
    const phonemes = tokens
      .map(({ lead, phonemes, trail }) => lead + phonemes + trail)
      .filter(Boolean)
      .join(' ');
    return { phonemes, guessed: this.guessed };
  }

  private token(core: string): string {
    const lower = core.toLowerCase();
    return this.own.get(lower) ?? REDUCED[lower] ?? this.word(core);
  }

  /** One written word, possibly "cart-pole", "1,200", "5kg" or "PPO". */
  private word(core: string): string {
    const own = this.own.get(core.toLowerCase());
    if (own !== undefined) return own;
    const number = numberWords(core);
    if (number) return number.map((word) => this.word(word)).join(' ');
    const known = this.known(core);
    if (known) return known;
    if (Object.hasOwn(GREEK, core)) return this.word(GREEK[core]!);
    const parts = core.match(PARTS) ?? [];
    if (parts.length > 1) return parts.map((part) => this.word(part)).join(' ');
    this.guessed.push(core);
    return guessPhonemes(core, this.british);
  }

  private known(word: string): string | null {
    return this.lookup(word) ?? this.stemmed(word) ?? this.acronym(word);
  }

  private lookup(word: string): string | null {
    const lower = word.toLowerCase();
    const own = this.own.get(lower);
    if (own !== undefined) return own;
    const capitalized = lower.charAt(0).toUpperCase() + lower.slice(1);
    const plain = lower.normalize('NFD').replace(/\p{M}/gu, '');
    for (const dictionary of this.dictionaries) {
      for (const key of [word, lower, capitalized, plain]) {
        if (!Object.hasOwn(dictionary, key)) continue;
        const value = dictionary[key]!;
        if (typeof value === 'string') return value;
        const choice = value['DEFAULT'] ?? Object.values(value).find((item) => item);
        if (choice) return choice;
      }
    }
    return null;
  }

  /** "PPO", "PCs" or "GPU's". */
  private acronym(word: string): string | null {
    const match = /^([A-Z]{2,5})('?s)?$/.exec(word);
    if (!match) return null;
    const letters = spellLetters(match[1]!, this.british);
    return match[2] ? this.withS(letters) : letters;
  }

  /** misaki's endings: the stem from the dictionary plus -s, -ed or -ing. */
  private stemmed(word: string): string | null {
    const w = word.toLowerCase();
    const tryStems = (stems: string[], add: (ph: string, stem: string) => string) => {
      for (const stem of stems) {
        const ph = stem.length > 1 ? this.lookup(stem) : null;
        if (ph) return add(ph, stem);
      }
      return null;
    };
    const withS = (ph: string): string => this.withS(ph);
    if (w.endsWith("'s")) return tryStems([w.slice(0, -2)], withS);
    // "PCs" is not the plural of a word.
    if (/^[A-Z]{2,}s$/.test(word)) return null;
    if (w.endsWith('s') && !w.endsWith('ss')) {
      const stems = [w.slice(0, -1)];
      if (w.endsWith('es')) stems.push(w.slice(0, -2));
      if (w.endsWith('ies')) stems.push(`${w.slice(0, -3)}y`);
      return tryStems(stems, withS);
    }
    if (w.endsWith('ed')) {
      const stems = [w.slice(0, -2), w.slice(0, -1)];
      if (w.endsWith('ied')) stems.push(`${w.slice(0, -3)}y`);
      if (w.at(-3) === w.at(-4)) stems.push(w.slice(0, -3));
      return tryStems(stems, (ph) => this.withEd(ph));
    }
    if (w.endsWith('ing')) {
      const stems = [w.slice(0, -3), `${w.slice(0, -3)}e`];
      if (w.at(-4) === w.at(-5)) stems.push(w.slice(0, -4));
      return tryStems(stems, (ph, stem) => this.withIng(ph, stem));
    }
    return null;
  }

  private withS(ph: string): string {
    const last = lastSound(ph);
    if ('szʃʒʧʤ'.includes(last)) return `${ph}${this.british ? 'ɪ' : 'ᵻ'}z`;
    return 'ptkfθ'.includes(last) ? `${ph}s` : `${ph}z`;
  }

  private withEd(ph: string): string {
    const last = lastSound(ph);
    if (last === 'd' || last === 't') return `${ph}${this.british ? 'ɪ' : 'ᵻ'}d`;
    return 'pkfθʃsʧ'.includes(last) ? `${ph}t` : `${ph}d`;
  }

  private withIng(ph: string, stem: string): string {
    // The British "r" is silent in "explore", and heard in "exploring".
    const silentR = this.british && /re?$/.test(stem) && /[əː]$/.test(ph);
    return `${ph}${silentR ? 'ɹ' : ''}ɪŋ`;
  }
}

/** Numbers and words inside something like "cart-pole", "10/20", "3.5mm" or "MP3". */
const PARTS = /\d[\d,]*(?:\.\d+)?(?:%|(?:st|nd|rd|th|s)(?!\p{L}))?|[\p{L}\p{M}][\p{L}\p{M}']*/gu;

const lastSound = (ph: string): string => ph.replace(/[ˈˌː]/g, '').at(-1) ?? '';

const straight = (text: string): string => text.replace(/[‘’]/g, "'");

const euros = (_: string, amount: string, scale = ''): string =>
  `${amount}${scale} ${amount === '1' && !scale ? 'euro' : 'euros'}`;

function punctuation(text: string): string {
  return [...text].filter((c) => PUNCTUATION.has(c)).join('');
}

/** Turns symbols and other shorthand into words. Plain numbers are left to `numberWords()`. */
function writeOut(text: string): string {
  const clean = straight(text)
    .replace(/[«„]/g, '“')
    .replace(/»/g, '”')
    .replace(/\s+/g, ' ')
    .replace(/\.\.\./g, '…')
    // "7:05 a.m." and "8pm", before "am" becomes a word.
    .replace(/(?<=\d) ?([ap])\.?m\b(?:\.(?= [a-z]))?/gi, ' $1-m')
    .replace(/(?<=\d)[–−](?=\d)/g, '-')
    .replace(/(?<=^|[\s("“])[-−](?=\.?\d)/g, 'minus ')
    .replace(/(?<!\d)\.(?=\d)/g, '0.');
  const amounts = money(titles(clean))
    .replace(/€(\d(?:[\d,.]*\d)?)( (?:hundred|thousand|(?:[bm]|tr)illion)\b)?/gi, euros)
    // The separator keeps an amount from being read as a year.
    .replace(/\b(\d)(\d{3})(?=(?:\.\d+)? (?:dollars|pounds|euros)\b)/g, '$1,$2');
  const words = initials(ranges(clockTimes(amounts)));
  return (
    words
      .replace(/\bSt\.(?= [A-Z])/g, 'Saint')
      .replace(/(?<=\d) %/g, '%')
      .replace(/°/g, ' degrees ')
      .replace(/&/g, ' and ')
      .replace(/@/g, ' at ')
      .replace(/(?<=\s)\+(?=\s)/g, 'plus')
      .replace(/(?<=\s)=(?=\s)/g, 'equals')
      // Dashes and missing spaces must not glue two words together.
      .replace(/[–—]/g, ' — ')
      .replace(/([;:,!?…)”])(?=\p{L})/gu, '$1 ')
  );
}
