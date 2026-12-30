import { VoiceError } from './errors.js';
import type { OptionValue, SpeechTask } from './types.js';

export type ListeningMode = 'push-to-talk' | 'pause-while-speaking';

/** What the user chose. Saved in the browser. */
export interface Settings {
  /** Backend ids by priority. Backends that are not listed follow in the developer's order. */
  order: Partial<Record<SpeechTask, string[]>>;
  /** Backends to use even though their estimate failed. */
  overrides: string[];
  /** Backends allowed to send data off the device. */
  consents: string[];
  maxDownloadMB?: number;
  maxRealTimeFactor?: number;
  gpuMemoryMB?: number;
  listeningMode?: ListeningMode;
  /** Values for the options each backend offers, by backend id. */
  options: Record<string, Record<string, OptionValue>>;
  microphoneExplained: boolean;
  setupDone: boolean;
  /** The user wants the page to turn WASM threads on. Only the app can do that. */
  fasterMode: boolean;
}

export type SettingName = keyof Settings;

/** Settings to change. A value of undefined restores the default. */
export type SettingsPatch = { [Name in SettingName]?: Settings[Name] | undefined };

export const defaultSettings: Settings = {
  order: {},
  overrides: [],
  consents: [],
  options: {},
  microphoneExplained: false,
  setupDone: false,
  fasterMode: false,
};

/** Where settings are kept. `localStorage` fits, and so does anything else with these methods. */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function browserStorage(): SettingsStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    // Blocked by the browser's privacy settings.
    return undefined;
  }
}

/** Reads saved settings. Anything damaged or locked falls back to its default. */
export function readSettings(
  storage: SettingsStorage | undefined,
  key: string,
  locked: readonly SettingName[],
): Settings {
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(key) ?? '{}');
    if (isRecord(parsed)) saved = parsed;
  } catch {
    // Unreadable settings count as none.
  }
  const settings: Settings = { ...defaultSettings };
  for (const name of Object.keys(validators) as SettingName[]) {
    if (!locked.includes(name) && validators[name](saved[name])) {
      Object.assign(settings, { [name]: saved[name] });
    }
  }
  return settings;
}

export function writeSettings(
  storage: SettingsStorage | undefined,
  key: string,
  settings: Settings,
): void {
  try {
    storage?.setItem(key, JSON.stringify(settings));
  } catch {
    // Storage is full or blocked. The settings still apply until the page closes.
  }
}

export function applyPatch(settings: Settings, patch: SettingsPatch): Settings {
  const merged = { ...settings, ...patch };
  const kept = Object.entries(merged).filter(([, value]) => value !== undefined);
  return { ...defaultSettings, ...(Object.fromEntries(kept) as Partial<Settings>) };
}

export function assertUnlocked(patch: SettingsPatch, locked: readonly SettingName[]): void {
  const name = locked.find((item) => item in patch);
  if (name) throw new VoiceError('setting-locked', `The developer has locked "${name}"`);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isTexts = (value: unknown): boolean =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
const isPositive = (value: unknown): boolean =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;
const isBoolean = (value: unknown): boolean => typeof value === 'boolean';

const validators: Record<SettingName, (value: unknown) => boolean> = {
  order: (value) => isRecord(value) && Object.values(value).every(isTexts),
  overrides: isTexts,
  consents: isTexts,
  maxDownloadMB: isPositive,
  maxRealTimeFactor: isPositive,
  gpuMemoryMB: isPositive,
  listeningMode: (value) => value === 'push-to-talk' || value === 'pause-while-speaking',
  options: (value) =>
    isRecord(value) &&
    Object.values(value).every(
      (options) =>
        isRecord(options) &&
        Object.values(options).every((item) =>
          ['string', 'number', 'boolean'].includes(typeof item),
        ),
    ),
  microphoneExplained: isBoolean,
  setupDone: isBoolean,
  fasterMode: isBoolean,
};
