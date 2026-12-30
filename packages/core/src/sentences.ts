/**
 * Splits text into sentences as it arrives, so that speaking can start before the text is complete.
 */
export async function* sentences(
  text: string | AsyncIterable<string>,
  language: string,
): AsyncGenerator<string> {
  if (typeof text === 'string') {
    yield* split(text, language).map(trim).filter(Boolean);
    return;
  }
  let buffer = '';
  for await (const part of text) {
    buffer += part;
    // The last sentence may still grow, so keep it back.
    const found = split(buffer, language);
    buffer = found.pop() ?? '';
    yield* found.map(trim).filter(Boolean);
  }
  if (buffer.trim()) yield buffer.trim();
}

function split(text: string, language: string): string[] {
  if (typeof Intl.Segmenter === 'undefined') return text.split(/(?<=[.!?]\s)/);
  const segmenter = new Intl.Segmenter(language, { granularity: 'sentence' });
  return Array.from(segmenter.segment(text), (item) => item.segment);
}

const trim = (text: string): string => text.trim();
