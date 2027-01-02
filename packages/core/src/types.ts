export type SpeechTask = 'recognition' | 'synthesis';

/** Where the user's voice, or the text being spoken, is processed. */
export type DataLocation =
  | { kind: 'on-device' }
  | { kind: 'browser-vendor'; vendor?: string; privacyUrl?: string }
  | { kind: 'cloud'; provider: string; privacyUrl: string };

/** Which memory a model occupies. The app's GPU reserve only counts against `gpu`. */
export type MemoryPool = 'gpu' | 'system';

export interface Estimate {
  downloadMB: number;
  memoryMB: number;
  memoryPool: MemoryPool;
  /** Processing time divided by audio length. Below 1 is faster than real time. */
  realTimeFactor: number;
  source: 'estimated' | 'measured';
}

export type Feature = 'speech-recognition' | 'speech-synthesis' | 'webgpu' | 'wasm';

/** Why a backend cannot be used, as a code plus its values, so that a UI can translate it. */
export type Reason =
  | { code: 'not-supported'; feature: Feature }
  | { code: 'language-not-supported'; language: string }
  | { code: 'too-large'; downloadMB: number; limitMB: number }
  | { code: 'not-enough-memory'; memoryMB: number; availableMB: number }
  | { code: 'too-slow'; realTimeFactor: number; limit: number }
  /** The user said no to its download, or to sending data off the device. */
  | { code: 'declined' }
  /** It was chosen, then broke while loading or running. */
  | { code: 'failed'; message: string };

export type OptionValue = string | number | boolean;

/** A setting that a backend offers. The UI builds its controls from these. */
export type OptionSpec =
  | {
      type: 'range';
      id: string;
      label: string;
      min: number;
      max: number;
      step: number;
      default: number;
    }
  | {
      type: 'choice';
      id: string;
      label: string;
      choices: { value: string; label: string }[];
      default: string;
    }
  | { type: 'toggle'; id: string; label: string; default: boolean };

export type Verdict =
  | {
      status: 'available';
      estimate?: Estimate;
      /** True when something must be downloaded first. Without an estimate, the size is unknown. */
      needsDownload?: boolean;
      /** Replaces the backend's own list, for options known only after checking, such as voices. */
      options?: OptionSpec[];
    }
  | {
      status: 'unavailable';
      reason: Reason;
      /** These three matter when the user overrides a failed estimate. */
      estimate?: Estimate;
      needsDownload?: boolean;
      options?: OptionSpec[];
    };

export interface WasmThreads {
  count: number;
  reason: 'enabled' | 'turned-off' | 'page-not-isolated' | 'not-supported';
}

export interface DeviceInfo {
  webgpu: { maxBufferMB: number; shaderF16: boolean } | null;
  wasm: boolean;
  wasmThreads: WasmThreads;
  /** The browser's coarse figure. Missing in some browsers. */
  systemMemoryMB?: number;
}

export interface CheckContext {
  /** A BCP 47 tag, such as `en` or `en-GB`. */
  language: string;
  device: DeviceInfo;
  /** What the user has chosen for this backend's own options, as far as it was saved. */
  options?: Readonly<Record<string, OptionValue>>;
}

export interface Progress {
  /** From 0 to 1, or undefined when the total is unknown. */
  fraction?: number;
}

export interface LoadContext extends CheckContext {
  signal: AbortSignal;
  onProgress: (progress: Progress) => void;
}

export interface ListenRequest {
  language: string;
  options: Readonly<Record<string, OptionValue>>;
  /** Keep listening through pauses until `stop()`, as push to talk needs. */
  untilStopped: boolean;
  /** Aborting discards what was heard. */
  signal: AbortSignal;
  onPartial: (text: string) => void;
  /** Call this when the microphone closes, if working out the text then takes a moment. */
  onAudioEnd: () => void;
}

export interface Recognition {
  /** What was heard, or an empty string for silence. */
  result: Promise<string>;
  /** Ends the utterance and lets `result` resolve with what was heard. */
  stop(): void;
}

export interface RecognitionSession {
  listen(request: ListenRequest): Recognition;
  dispose(): void;
}

export interface SpeechOptions {
  /**
   * Word -> phonemes in Kokoro's notation. Ignores case. Wins over the dictionaries. Browser voices
   * and custom phonemizers ignore it.
   */
  pronunciations?: Readonly<Record<string, string>>;
}

export interface SpeakRequest extends SpeechOptions {
  language: string;
  options: Readonly<Record<string, OptionValue>>;
  signal: AbortSignal;
  /** Call this when sound begins to play. Only the first call counts. */
  onStart?: () => void;
}

export interface SynthesisSession {
  /** Resolves when the text has been spoken. */
  speak(text: string, request: SpeakRequest): Promise<void>;
  /**
   * Makes a text ready without speaking it. It is the `next` one while another text plays, or may be
   * spoken `later`. Must not download anything.
   */
  prepare?(text: string, request: SpeakRequest, priority?: 'next' | 'later'): void;
  dispose(): void;
}

interface BackendBase<Task extends SpeechTask, Session> {
  /** Unique within its task. Saved in the user's settings, so keep it stable. */
  id: string;
  task: Task;
  name: string;
  dataLocation: DataLocation;
  options: OptionSpec[];
  /** True if WASM threads would speed it up. */
  usesWasmThreads?: boolean;
  /** Must not download anything. Limits are applied by the core, not here. */
  check(context: CheckContext): Promise<Verdict>;
  /** Import heavy code here, so that it loads only once the backend is chosen. */
  load(context: LoadContext): Promise<Session>;
}

export type RecognitionBackend = BackendBase<'recognition', RecognitionSession>;
export type SynthesisBackend = BackendBase<'synthesis', SynthesisSession>;
export type Backend = RecognitionBackend | SynthesisBackend;
