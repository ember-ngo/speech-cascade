---
'@ember.ngo/speech-cascade': minor
---

- `kokoroBackends()` works without arguments: an English phonemizer, American and British, is built in and contains no GPL code. `phonemizer` is now optional, and `onUnknownWord` reports words that had to be guessed.
- `speak()` takes `onStart` and `pronunciations`, and `prepareSpeech()` makes the next text ready.
- `kokoroWebGpu` can be added to the catalog. It is not there by default, because some GPUs compute broken audio with it.
- Software GPUs no longer count as WebGPU, and more kinds of broken audio are noticed.
- A strict Content Security Policy needs `https://raw.githubusercontent.com` in `connect-src`, for the pronunciation dictionaries.
