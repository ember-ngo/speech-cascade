import type { Accent, CatalogFile } from '../../catalog.js';
import { getFiles } from '../../engine/files.js';
import { phonemizeEnglish, type Dictionary, type Phonemized } from './english.js';

export interface EnglishPhonemizer {
  /** Downloads an accent's dictionaries, unless they are there already. */
  load(
    accent: Accent,
    onProgress?: (fraction: number) => void,
    signal?: AbortSignal,
  ): Promise<readonly Dictionary[]>;
  /** True once an accent has been loaded, or is on its way. */
  has(accent: Accent): boolean;
  phonemize(
    text: string,
    accent: Accent,
    pronunciations?: Readonly<Record<string, string>>,
  ): Promise<Phonemized>;
}

export function createEnglishPhonemizer(
  files: Readonly<Record<Accent, CatalogFile[]>>,
): EnglishPhonemizer {
  const loaded = new Map<Accent, Promise<readonly Dictionary[]>>();

  const load: EnglishPhonemizer['load'] = (accent, onProgress = () => undefined, signal) => {
    const present = loaded.get(accent);
    if (present) return present;
    const dictionaries = getFiles(files[accent], onProgress, signal).then((contents) =>
      files[accent].map(
        (file) => JSON.parse(new TextDecoder().decode(contents.get(file))) as Dictionary,
      ),
    );
    loaded.set(accent, dictionaries);
    // A failed download can be tried again.
    dictionaries.catch(() => loaded.delete(accent));
    return dictionaries;
  };

  return {
    load,
    has: (accent) => loaded.has(accent),
    phonemize: async (text, accent, pronunciations) =>
      phonemizeEnglish(text, {
        dictionaries: await load(accent),
        british: accent === 'en-GB',
        pronunciations,
      }),
  };
}
