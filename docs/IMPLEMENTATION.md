# Implementation progress

What is built and what comes next. The design and the reasons behind it are in [HLD.md](HLD.md).

Tick an item when it is merged with tests. The order of the steps is a proposal, so change it as you learn more.

**Next up:** step 7, the rest of version one. It needs a decision on the first cloud provider.

## 1. Workspace setup

- [x] pnpm workspace, with shared formatting and a lint setup in each package
- [x] `@ember.ngo/speech-cascade`: tsdown build, strict TypeScript, Vitest
- [x] `@ember.ngo/speech-cascade-angular`: ng-packagr build with Angular 21, checked in an Angular 22 app
- [x] Angular demo app that uses the built libraries
- [x] Package checks with publint and Are the Types Wrong
- [x] Changesets, with CI and release workflows written
- [ ] See the CI workflow pass on GitHub
- [ ] Confirm the `@ember.ngo` npm scope is available, and create the organization

The core currently exports only the list of voice states, and `sc-voice-settings` is a placeholder that shows them.

## 2. Core contracts

- [x] Types: `DataLocation`, `Verdict`, `Estimate`, `Reason`, `Backend`, `Session` and `OptionSpec`
- [x] Catalog format, validation and loading a developer's own catalog
- [x] `createVoice` configuration, with defaults and locked settings
- [x] Status event stream

## 3. Choosing a backend

- [x] Device checks: browser speech API, WebGPU, WASM and WASM threads
- [x] Estimates for download, memory and speed, with the app reserve and shared budget
- [x] Priority order, reasons for each rejected backend, and user overrides
- [x] "Voice is unavailable" result when nothing passes

## 4. First voice loop, using the browser's speech API

This comes before the on-device models because it needs no downloads.

- [x] Recognition: separate "on device" and "default" backends, each labelled with where the voice goes
- [x] Synthesis, with a local or remote label for each voice
- [x] Microphone permission: explanation first, and a clear error when access is blocked
- [x] Listening modes: push to talk, and pause while speaking (default)
- [x] Voice in, reply as text and voice, working in the demo
- [x] Playwright test of the whole loop in Chromium, with a stand-in for the speech engine
- [x] Try the demo with a real microphone: browser recognition, and Whisper on WebGPU and WASM
- [ ] Repeat that in each of Chrome, Edge, Safari and Firefox

## 5. On-device models

- [x] Choose the first recognition model: Whisper base, run directly on Transformers.js
- [x] Run recorded speech through it on WebGPU and WASM (`pnpm e2e:models`)
- [x] Choose the first synthesis model: Kokoro
- [x] Built-in English phonemizer, American and British, without GPL code
- [ ] Table of memory and speed per model and device class, to feed the estimates
- [x] Downloads: ask above the limit, progress, cancel, hash check and persistent storage
- [x] Recognition backend (WebGPU and WASM), as its own entry point
- [x] Synthesis backend (WASM), as its own entry point
- [x] Kokoro on WebGPU, for apps that add it. Broken audio is noticed, and WASM takes over
- [ ] Put Kokoro on WebGPU in the default catalog, once it works on the Radeon 890M. See [the measurements](#kokoro-on-webgpu)
- [x] `onStart`, `prepareSpeech()` and `pronunciations`, for apps that time visuals to speech
- [x] Content Security Policy check and timeout, so a blocked page reports an error
- [x] Move to the next backend after a failure, asking first about a download or sending voice off the device

## 6. Angular setup and settings panel

- [x] Backend list with reasons, size, speed and where the voice goes
- [x] Reordering by dragging and by keyboard
- [x] Controls generated from each backend's options
- [x] "Try it" button
- [x] Help with turning a blocked microphone back on
- [x] Advanced section for available GPU memory
- [x] Saved choices, one-time setup and `openSettings()` in the panel (the core already supports them)
- [x] "This can run faster" notice
- [x] Translatable text
- [x] Keyboard use and an automated accessibility scan, in light and dark
- [ ] Try the panel with a real screen reader and on a phone

## 7. Rest of version one

- [ ] Always listening mode, with echo protection
- [ ] Choose the first cloud provider
- [ ] Cloud backend with an API key, marked not for production
- [ ] Test on mobile, especially iPhone, and decide which devices to support

## 8. Documentation and first release

- [ ] Getting started guide
- [ ] Limits stated up front: WASM threads, Content Security Policy, cloud keys, browser recognition and download sizes
- [ ] Test the faster WASM options with a YouTube embed
- [ ] See the CI workflow pass on GitHub
- [ ] Confirm the `@speech-cascade` npm scope is available, and create the organization
- [ ] Publish the core and Angular packages to npm
- [ ] Set up npm trusted publishing

## 9. React

- [ ] `@ember.ngo/speech-cascade-react`, for React 18 and later, with the same panel
- [ ] React demo app

## Later

- More languages, and preferences per language
- Measured speed in place of estimates
- A backend API that serves the current model list
- Short-lived tokens or a proxy for cloud providers
- Our own page on each provider's privacy policy and terms
- Built-in support for turning on WASM threads per route

## Measurements

### Kokoro on WebGPU

Tested on January 1, 2027, on an AMD Radeon 890M (RDNA 3, Linux, Vulkan) in Playwright's Chromium. Both full-precision exports were given four sentences in three voices, and Whisper base on WASM wrote down what it heard. Nobody has listened to the recordings yet.

| Transformers.js | ONNX Runtime Web       | `Kokoro-82M-v1.0-ONNX` | `Kokoro-82M-v1.0-ONNX-timestamped` |
| --------------- | ---------------------- | ---------------------- | ---------------------------------- |
| 4.4.0           | 1.31.1                 | broken                 | broken                             |
| 4.3.2           | 1.31.0-dev.20260914    | broken                 | broken                             |
| 4.4.0           | 1.33.0-dev.20261112    | broken                 | broken                             |

- The two exports gave the same levels and peaks, so the export is not the cause.
- The same full-precision file on WASM was understood without a mistake. The fault is therefore in how WebGPU runs it on this GPU.
- The length is right, but the speech is gone: a murmur at about a tenth of the normal level, with spikes of up to 270 in some sentences. Whisper heard “Buh!”, “Oh” or “I'm sorry”.
- Speed: a real-time factor of 0.29 to 0.43. Memory: about 450 MB more in use on the GPU.
- The test word that the worker speaks after loading has an RMS level of 0.056 to 0.113 in the eight voices on WASM, and 0.002 to 0.020 on this GPU. Its peak is often ordinary, so the check now looks at the level as well.
