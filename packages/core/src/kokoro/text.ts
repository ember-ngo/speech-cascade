// Adapted from kokoro.js (https://github.com/hexgrad/kokoro), Apache-2.0. Changes: TypeScript, and
// split into steps, because each phonemizer needs different ones.

export const titles = (text: string): string =>
  text
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister')
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs')
    .replace(/\betc\.(?! [A-Z])/gi, 'etc');

/** `$5.50` -> `5 dollars and 50 cents`. */
export const money = (text: string): string =>
  text.replace(/[$£]\d[\d,]*(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)?\b/gi, (match) => {
    const dollars = match.startsWith('$');
    const unit = dollars ? 'dollar' : 'pound';
    const amount = match.slice(1).replace(/,/g, '');
    if (Number.isNaN(Number(amount))) return `${amount} ${unit}s`;
    const [whole, fraction] = amount.split('.') as [string, string | undefined];
    const main = `${whole} ${unit}${whole === '1' ? '' : 's'}`;
    const coins = Number((fraction ?? '').slice(0, 2).padEnd(2, '0'));
    if (coins === 0) return main;
    const one = dollars ? 'cent' : 'penny';
    const many = dollars ? 'cents' : 'pence';
    return `${main} and ${coins} ${coins === 1 ? one : many}`;
  });

/** `7:05` -> `7 oh 5`. */
export const clockTimes = (text: string): string =>
  text.replace(/(?<![:.])\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, (match) => {
    const [hour, minute] = match.split(':').map(Number) as [number, number];
    if (minute === 0) return `${hour} o'clock`;
    return minute < 10 ? `${hour} oh ${minute}` : `${hour} ${minute}`;
  });

/** `10-20` -> `10 to 20`. */
export const ranges = (text: string): string => text.replace(/(?<=\d)-(?=\d)/g, ' to ');

/** `U.S.A.` -> `U-S-A.`, so that its dots do not end the sentence. */
export const initials = (text: string): string =>
  text
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (match) => match.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-');
