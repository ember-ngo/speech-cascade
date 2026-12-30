import { InjectionToken, inject, type Provider } from '@angular/core';
import type { Backend, DataLocation, Estimate, Question, Reason } from '@ember.ngo/speech-cascade';

/** Every text the components show. Replace any of them with `provideVoiceTexts()`. */
export interface VoiceTexts {
  title: string;
  recognition: string;
  synthesis: string;
  orderHint: string;
  inUse: string;
  moveUp(name: string): string;
  moveDown(name: string): string;
  moved(name: string, position: number, count: number): string;
  /** The button's full name for screen readers. Must contain `tryItShort`. */
  tryIt(name: string): string;
  tryItShort: string;
  /** Spoken when the user tries a voice. */
  sample: string;
  trySpeakNow: string;
  heard(text: string): string;
  heardNothing: string;
  loading: string;
  working: string;
  cancel: string;
  useAnyway: string;
  options: string;
  downloaded: string;
  estimate(estimate: Estimate): string;
  location(location: DataLocation): string;
  privacyPolicy: string;
  reason(reason: Reason): string;
  listening: string;
  pauseWhileSpeaking: string;
  pushToTalk: string;
  advanced: string;
  maxDownload: string;
  gpuMemory: string;
  gpuMemoryHint: string;
  gpuPresets: { label: string; megabytes: number }[];
  gpuAutomatic: string;
  gpuExact: string;
  gpuExactAmount: string;
  fasterTitle: string;
  fasterBody: string;
  fasterEnable: string;
  fasterDisable: string;
  /** Shown only in development builds, when the app does not handle the faster mode. */
  fasterDeveloper: string;
  learnMore: string;
  microphoneBlocked: string;
  done: string;
  close: string;
  yes: string;
  no: string;
  questionTitle(question: Question): string;
  question(question: Question): string;
}

const megabytes = (amount: number): string =>
  amount >= 1000 ? `${(amount / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(amount))} MB`;

function location(place: DataLocation): string {
  switch (place.kind) {
    case 'on-device':
      return 'Stays on this device';
    case 'browser-vendor':
      return `May be sent to ${place.vendor ?? 'your browser’s vendor'}`;
    case 'cloud':
      return `Sent to ${place.provider}`;
  }
}

const what = (backend: Backend): string =>
  backend.task === 'recognition' ? 'what you say' : 'the text it speaks';

export const defaultVoiceTexts: VoiceTexts = {
  title: 'Voice settings',
  recognition: 'Understanding you',
  synthesis: 'Speaking to you',
  orderHint: 'The first one that works is used. Change the order to change your preference.',
  inUse: 'In use',
  moveUp: (name) => `Move ${name} up`,
  moveDown: (name) => `Move ${name} down`,
  moved: (name, position, count) => `${name} is now ${position} of ${count}`,
  tryIt: (name) => `Try it: ${name}`,
  tryItShort: 'Try it',
  sample: 'Hello! This is how I sound.',
  trySpeakNow: 'Say something now.',
  heard: (text) => `Heard: “${text}”`,
  heardNothing: 'Nothing was heard.',
  loading: 'Getting ready…',
  working: 'Working…',
  cancel: 'Cancel',
  useAnyway: 'Use it anyway',
  options: 'Options',
  downloaded: 'Already downloaded',
  estimate: ({ downloadMB, realTimeFactor, source }) =>
    `${megabytes(downloadMB)} download, ` +
    `${(1 / realTimeFactor).toFixed(1)}× as fast as speech (${source})`,
  location,
  privacyPolicy: 'Privacy policy',
  reason: (reason) => {
    switch (reason.code) {
      case 'not-supported':
        return {
          'speech-recognition': 'This browser cannot do this.',
          'speech-synthesis': 'This browser cannot do this.',
          webgpu: 'This browser or graphics card does not support it.',
          wasm: 'This browser does not support it.',
        }[reason.feature];
      case 'language-not-supported':
        return 'Not available in this language.';
      case 'too-large':
        return `The download of ${megabytes(reason.downloadMB)} is over the limit of ${megabytes(reason.limitMB)}.`;
      case 'not-enough-memory':
        return `It needs about ${megabytes(reason.memoryMB)} of memory, and about ${megabytes(reason.availableMB)} is free.`;
      case 'too-slow':
        return 'Probably too slow on this device.';
      case 'declined':
        return 'You chose not to use it.';
      case 'failed':
        return 'It did not work on this device.';
    }
  },
  listening: 'When to listen',
  pauseWhileSpeaking: 'Listen by itself, and pause while speaking',
  pushToTalk: 'Only when I press the button',
  advanced: 'Advanced',
  maxDownload: 'Largest download, in MB',
  gpuMemory: 'Graphics memory',
  gpuMemoryHint: 'Browsers do not reveal this. A better figure gives better recommendations.',
  gpuPresets: [
    { label: 'Laptop (4 GB)', megabytes: 4096 },
    { label: 'Gaming PC (8 GB)', megabytes: 8192 },
    { label: 'Workstation (16 GB)', megabytes: 16384 },
  ],
  gpuAutomatic: 'Estimate it',
  gpuExact: 'Exact amount',
  gpuExactAmount: 'Graphics memory, in MB',
  fasterTitle: 'This can run faster',
  fasterBody:
    'Your browser supports a faster mode that this page has not turned on. ' +
    'With it, embedded content such as videos may stop working.',
  fasterEnable: 'Turn on faster mode',
  fasterDisable: 'Turn off faster mode',
  fasterDeveloper:
    'Only developers see this. Send the headers Cross-Origin-Opener-Policy: same-origin and ' +
    'Cross-Origin-Embedder-Policy: require-corp to turn on WASM threads, or set [fasterMode] ' +
    'to offer this to your users.',
  learnMore: 'Learn more',
  microphoneBlocked:
    'The microphone is blocked. Open the site settings next to the address bar, ' +
    'allow the microphone, and reload the page.',
  done: 'Done',
  close: 'Close',
  yes: 'Yes',
  no: 'No',
  questionTitle: (question) =>
    ({
      microphone: 'Use your microphone?',
      download: 'Download this?',
      'off-device': 'Send data off this device?',
    })[question.kind],
  question: (question) => {
    switch (question.kind) {
      case 'microphone':
        return 'It is needed to hear you. Your browser will ask for permission next.';
      case 'download':
        return question.downloadMB === undefined
          ? `“${question.backend.name}” needs a download first. Its size is unknown.`
          : `“${question.backend.name}” needs a download of ${megabytes(question.downloadMB)} first.`;
      case 'off-device': {
        const { dataLocation, name } = question.backend;
        const target =
          dataLocation.kind === 'cloud'
            ? `sends ${what(question.backend)} to ${dataLocation.provider}`
            : `may send ${what(question.backend)} to your browser’s vendor`;
        return `“${name}” ${target}.`;
      }
    }
  },
};

const VOICE_TEXTS = new InjectionToken<VoiceTexts>('VOICE_TEXTS', {
  providedIn: 'root',
  factory: () => defaultVoiceTexts,
});

/** Translates or rewords the components. Texts that are left out stay in English. */
export function provideVoiceTexts(texts: Partial<VoiceTexts>): Provider {
  return { provide: VOICE_TEXTS, useValue: { ...defaultVoiceTexts, ...texts } };
}

export const injectVoiceTexts = (): VoiceTexts => inject(VOICE_TEXTS);
