# @speech-cascade/core

The framework-free core of [Speech Cascade](https://github.com/ember-ngo/speech-cascade#readme): speech recognition and synthesis for any website.

```ts
import { createConversation, createVoice } from '@speech-cascade/core';
import { browserDefaultRecognition, browserLocalVoices } from '@speech-cascade/core/browser';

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
import { whisperBackends } from '@speech-cascade/core/whisper';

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

On-device synthesis is not available yet.
