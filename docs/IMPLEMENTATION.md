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
- [x] Choose the first synthesis model: Kokoro. The app supplies the phonemizer, because of its GPL-3.0 license
- [ ] Table of memory and speed per model and device class, to feed the estimates
- [x] Downloads: ask above the limit, progress, cancel, hash check and persistent storage
- [x] Recognition backend (WebGPU and WASM), as its own entry point
- [x] Synthesis backend (WASM), as its own entry point
- [ ] Kokoro on WebGPU. It gave broken audio on an AMD Radeon 890M, so test other GPUs and newer engine versions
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
