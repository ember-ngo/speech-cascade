# @ember.ngo/speech-cascade

The framework-free core of [Speech Cascade](https://github.com/ember-ngo/speech-cascade#readme): speech recognition and synthesis for any website.

> [!WARNING]
> This library is vibe coded and not gone through elaborate testing, code review, and validation. This is being used in internal experimental projects, which are also at a similar stage. In case this is useful to you feel free to file issues, contribute, or encourage us to refine it for broader use.

```ts
import { createConversation, createVoice } from '@ember.ngo/speech-cascade';
import { browserDefaultRecognition, browserLocalVoices } from '@ember.ngo/speech-cascade/browser';

const voice = createVoice({
  recognition: [browserDefaultRecognition()],
  synthesis: [browserLocalVoices()],
});

voice.subscribe(({ state, question, error }) => {
  // Show the state and any error. When there is a question, show it and call
  // question.answer(true) or question.answer(false). Nothing goes on until you do.
});

const conversation = createConversation(voice, { respond: (text) => `You said: ${text}` });
button.onclick = () => conversation.start();
```

For one direction only, use `voice.listen()` or `voice.speak(text)`.

**The browser's default recognition may send audio to the browser vendor's servers.** The user is asked before it is used. `browserOnDeviceRecognition()` keeps the voice on the device, in browsers that support it.

## On-device recognition

```ts
import { whisperBackends } from '@ember.ngo/speech-cascade/whisper';

const voice = createVoice({
  recognition: [...whisperBackends(), browserDefaultRecognition()],
});
```

This adds Whisper base for English, on WebGPU or WASM. Nothing is downloaded until it is chosen:

| Backend               | Download     |
| --------------------- | ------------ |
| `whisper-base-webgpu` | about 170 MB |
| `whisper-base-wasm`   | about 90 MB  |

The user is asked before a download over 100 MB. Change that with `limits: { askAboveMB }`. To use other Whisper models or your own server, pass a catalog: `whisperBackends(await loadCatalog(url))`.

A strict Content Security Policy needs these entries:

```
script-src 'self' blob: 'wasm-unsafe-eval';
worker-src blob:;
connect-src 'self' https://huggingface.co https://*.hf.co https://cdn.jsdelivr.net https://raw.githubusercontent.com;
```

`raw.githubusercontent.com` is only for Kokoro's pronunciation dictionaries.

## On-device synthesis

Kokoro speaks English with eight American and British voices.

```ts
import { kokoroBackends } from '@ember.ngo/speech-cascade/kokoro';

const voice = createVoice({ synthesis: [browserLocalVoices(), ...kokoroBackends()] });
```

This is a download of about 115 MB: the model, the voices, and a pronunciation dictionary for the chosen voice's accent. The other accent's dictionary (about 6 MB) follows when a voice first needs it.

**Speed:** Kokoro runs on WASM, and most pages get only one thread. It is then slower than real time, so by default it is listed as `too-slow` and not used. To use it anyway, do one of these:

- Send the headers `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, which turn threads on. They can block embedded content such as videos.
- Raise the limit with `limits: { maxRealTimeFactor: 2 }`, and accept pauses between sentences.
- Let the user override the estimate, through `overrides` in the settings.
- Offer the WebGPU model, described below.

### Words it does not know

Names and technical terms may be missing from the dictionaries. Kokoro then guesses, and tells you once per word:

```ts
kokoroBackends({ onUnknownWord: (word) => console.warn(`No pronunciation for "${word}"`) });
```

Give the right sounds, in [misaki's notation](https://github.com/hexgrad/misaki/blob/main/EN_PHONES.md), with the text:

```ts
voice.speak('Kokoro balances the pole.', { pronunciations: { Kokoro: 'kˈOkəɹO' } });
```

### Timing

`speak()` may need a moment to make the audio. `onStart` is called when the first sound plays, and `prepareSpeech()` makes the next text ready meanwhile:

```ts
const line = voice.speak(first, { onStart: () => startAnimation() });
voice.prepareSpeech(second);
await line;
await voice.speak(second);
```

Pass the same `pronunciations` to both, because they change the audio. `prepareSpeech()` does nothing until a voice is loaded, which `voice.prepare(['synthesis'])` does.

### WebGPU

`kokoroWebGpu` is faster than real time, but some GPUs compute broken audio with it. We have seen this on an AMD Radeon 890M. So it is not in the default catalog, and you can add it:

```ts
import { defaultCatalog, kokoroBackends, kokoroWebGpu } from '@ember.ngo/speech-cascade/kokoro';

const models = [kokoroWebGpu, ...defaultCatalog.models];
kokoroBackends({ catalog: { ...defaultCatalog, models } });
```

It is a download of about 350 MB, so the user is asked first. Each time it loads, it has to say a test word. If that sounds broken, the next backend is used, but the download has already happened.

### Hosting the files yourself

Pass a catalog with your own addresses: `kokoroBackends({ catalog: await loadCatalog(url) })`. Its `dictionaries` field replaces the pronunciation dictionaries, per accent and in order of trust:

```json
"dictionaries": { "en-US": [{ "url": "…", "bytes": 3000469, "sha256": "…" }] }
```

The engine itself still comes from `cdn.jsdelivr.net`.

### Using another phonemizer

`phonemizer` replaces the built-in one, which turns words into sounds. Pass any object with a `phonemize(text, language)` method that returns IPA in eSpeak's style. The dictionaries are then not downloaded, and `pronunciations` and `onUnknownWord` have no effect.

> **License:** the npm package [`phonemizer`](https://www.npmjs.com/package/phonemizer) fits, but read this first. Its `package.json` says Apache-2.0, although it contains a compiled copy of [eSpeak NG](https://github.com/espeak-ng/espeak-ng), which is licensed under **GPL-3.0**. License checkers that read only `package.json` will miss this. Delivering it to your visitors' browsers is likely to count as distributing it, so if your app is closed source, or under a license that conflicts with the GPL, get legal advice first. Speech Cascade neither includes nor installs it.

```ts
kokoroBackends({ phonemizer: () => import('phonemizer') });
```
