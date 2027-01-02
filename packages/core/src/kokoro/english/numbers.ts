/** Numbers as English words, for the voice: 42 -> "forty-two", 0.8 -> "zero point eight". */

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES: [number, string][] = [
  [1e12, 'trillion'],
  [1e9, 'billion'],
  [1e6, 'million'],
  [1e3, 'thousand'],
];

function below1000(n: number): string[] {
  const out: string[] = [];
  if (n >= 100) {
    out.push(ONES[Math.floor(n / 100)]!, 'hundred');
    n %= 100;
  }
  if (n >= 20) {
    out.push(TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : ''));
  } else if (n > 0 || out.length === 0) {
    out.push(ONES[n]!);
  }
  return out;
}

function integer(n: number): string[] {
  if (n === 0) return ['zero'];
  const out: string[] = [];
  for (const [size, name] of SCALES) {
    if (n >= size) {
      out.push(...below1000(Math.floor(n / size)), name);
      n %= size;
    }
  }
  if (n > 0) out.push(...below1000(n));
  return out;
}

/** "1,200.5" -> words; null if it isn't a plain number. Years like 1984 read as "nineteen eighty-four". */
export function numberWords(text: string): string[] | null {
  const m = /^([-−+]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(%|st|nd|rd|th|s)?$/.exec(text);
  if (!m) return null;
  const [, sign, whole, fraction, suffix] = m;
  const digits = whole!.replace(/,/g, '');
  if (digits.length > 15) return null;
  const n = Number(digits);
  let out: string[];
  if (!fraction && !sign && digits.length === 4 && n >= 1100 && n < 2000 && !whole!.includes(',')) {
    out = [
      ...below1000(Math.floor(n / 100)),
      ...(n % 100 === 0 ? ['hundred'] : n % 100 < 10 ? ['oh', ONES[n % 100]!] : below1000(n % 100)),
    ];
  } else {
    out = integer(n);
  }
  if (fraction) out.push('point', ...fraction.split('').map((d) => ONES[Number(d)]!));
  if (sign === '-' || sign === '−') out.unshift('minus');
  if (suffix === '%') out.push('percent');
  else if (suffix === 's') out[out.length - 1] = plural(out.at(-1)!);
  else if (suffix) out[out.length - 1] = ordinal(out.at(-1)!);
  return out;
}

function plural(word: string): string {
  return word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`;
}

const ORDINALS: Record<string, string> = {
  one: 'first',
  two: 'second',
  three: 'third',
  five: 'fifth',
  eight: 'eighth',
  nine: 'ninth',
  twelve: 'twelfth',
};

function ordinal(word: string): string {
  const parts = word.split('-');
  const last = parts.pop()!;
  const done = ORDINALS[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return [...parts, done].join('-');
}
