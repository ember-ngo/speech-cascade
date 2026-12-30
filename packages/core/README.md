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
connect-src 'self' https://huggingface.co https://*.hf.co https://cdn.jsdelivr.net;
```

## On-device synthesis

Kokoro speaks English with eight American and British voices. It is a download of about 110 MB.

> **License: read this before you use Kokoro.** It needs a phonemizer, which turns words into sounds. The usual one is the npm package [`phonemizer`](https://www.npmjs.com/package/phonemizer). Its `package.json` says Apache-2.0, but it contains a compiled copy of [eSpeak NG](https://github.com/espeak-ng/espeak-ng), which is licensed under **GPL-3.0**. License checkers that read only `package.json` will miss this.
>
> Speech Cascade is MIT, and neither includes nor installs `phonemizer`. You add it yourself, so whether its license suits your app is your decision:
>
> - **Your app is GPL-3.0 compatible, or you do not distribute it:** install it as shown below.
> - **Your app is closed source, or under a license that conflicts with the GPL:** delivering `phonemizer` to your visitors' browsers is likely to count as distributing it. Get legal advice first, or use one of the alternatives.
>
> The alternatives are `browserLocalVoices()`, which needs none of this, or your own phonemizer: any object with a `phonemize(text, language)` method that returns IPA in eSpeak's style.

```bash
npm install phonemizer
```

```ts
import { kokoroBackends } from '@ember.ngo/speech-cascade/kokoro';

const voice = createVoice({
  synthesis: [browserLocalVoices(), ...kokoroBackends({ phonemizer: () => import('phonemizer') })],
});
```

**Speed:** Kokoro runs on WASM, and most pages get only one thread. It is then slower than real time, so by default it is listed as `too-slow` and not used. To use it anyway, do one of these:

- Send the headers `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, which turn threads on. They can block embedded content such as videos.
- Raise the limit with `limits: { maxRealTimeFactor: 2 }`, and accept pauses between sentences.
- Let the user override the estimate, through `overrides` in the settings.

There is no WebGPU version, because it produced broken audio on the GPU we tested.
