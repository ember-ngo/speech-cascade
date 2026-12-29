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

On-device models are not available yet.
