# Implementation progress

What is built and what comes next. The design and the reasons behind it are in [HLD.md](HLD.md).

Tick an item when it is merged with tests. The order of the steps is a proposal, so change it as you learn more.

**Next up:** step 2, the core contracts.

## 1. Workspace setup

- [x] pnpm workspace, with shared formatting and a lint setup in each package
- [x] `@speech-cascade/core`: tsdown build, strict TypeScript, Vitest
- [x] `@speech-cascade/angular`: ng-packagr build with Angular 21, checked in an Angular 22 app
- [x] Angular demo app that uses the built libraries
- [x] Package checks with publint and Are the Types Wrong
- [x] Changesets, with CI and release workflows written
- [ ] See the CI workflow pass on GitHub
- [ ] Confirm the `@speech-cascade` npm scope is available, and create the organization

The core currently exports only the list of voice states, and `sc-voice-settings` is a placeholder that shows them.

## 2. Core contracts

- [ ] Types: `DataLocation`, `Verdict`, `Estimate`, `Reason`, `Backend`, `Session` and `OptionSpec`
- [ ] Catalog format, validation and loading a developer's own catalog
- [ ] `createVoice` configuration, with defaults and locked settings
- [ ] Status event stream

## 3. Choosing a backend

- [ ] Device checks: browser speech API, WebGPU, WASM and WASM threads
- [ ] Estimates for download, memory and speed, with the app reserve and shared budget
- [ ] Priority order, reasons for each rejected backend, and user overrides
- [ ] "Voice is unavailable" result when nothing passes

## 4. First voice loop, using the browser's speech API

This comes before the on-device models because it needs no downloads.

- [ ] Recognition: separate "on device" and "default" backends, each labelled with where the voice goes
- [ ] Synthesis, with a local or remote label for each voice
- [ ] Microphone permission: explanation first, and help when access is blocked
- [ ] Listening modes: push to talk, and pause while speaking (default)
- [ ] Voice in, reply as text and voice, working in the demo
- [ ] Playwright tests in real browsers

## 5. On-device models

- [ ] Choose the first recognition and synthesis models by size, quality and license
- [ ] Run real speech through browser-whisper and kokoro-js
- [ ] Table of memory and speed per model and device class, to feed the estimates
- [ ] Downloads: ask above the limit, progress, cancel, hash check and persistent storage
- [ ] Recognition backend (WebGPU and WASM), as its own entry point
- [ ] Synthesis backend (WebGPU and WASM), as its own entry point
- [ ] Content Security Policy check and timeout, so a blocked package reports an error
- [ ] Move to the next backend after a failure, asking first about a download or sending voice off the device

## 6. Angular setup and settings panel

- [ ] Backend list with reasons, size, speed and where the voice goes
- [ ] Reordering by dragging and by keyboard
- [ ] Controls generated from each backend's options
- [ ] "Try it" button
- [ ] Advanced section for available GPU memory
- [ ] Saved choices, one-time setup and `openSettings()`
- [ ] "This can run faster" notice
- [ ] Translatable text
- [ ] Keyboard and screen reader check of the whole panel

## 7. Rest of version one

- [ ] Always listening mode, with echo protection
- [ ] Choose the first cloud provider
- [ ] Cloud backend with an API key, marked not for production
- [ ] Test on mobile, especially iPhone, and decide which devices to support

## 8. Documentation and first release

- [ ] Getting started guide
- [ ] Limits stated up front: WASM threads, Content Security Policy, cloud keys, browser recognition and download sizes
- [ ] Test the faster WASM options with a YouTube embed
- [ ] Publish the core and Angular packages to npm
- [ ] Set up npm trusted publishing

## 9. React

- [ ] `@speech-cascade/react`, for React 18 and later, with the same panel
- [ ] React demo app

## Later

- More languages, and preferences per language
- Measured speed in place of estimates
- A backend API that serves the current model list
- Short-lived tokens or a proxy for cloud providers
- Our own page on each provider's privacy policy and terms
- Built-in support for turning on WASM threads per route
