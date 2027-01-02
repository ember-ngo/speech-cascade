# Speech Cascade: browser voice library design

Dec 29, 2026 · @Ali

Speech Cascade is an open source TypeScript library that adds speech recognition and speech synthesis to any website. It picks the best option the device can run, in the order the developer and user prefer, and always says where the voice goes.

## Scope

Version one covers English on devices that are easy to support. The first interaction to build is voice in, with the reply in both text and voice.

Speech Cascade is a set of reusable libraries, not an app. The Angular component library comes first, for use in several existing Angular apps and by other developers.

It must not impose requirements on the apps that use it:

- No server of its own; the browser and on-device options need only static files and model downloads
- No required hosting setup or response headers
- No custom build configuration beyond installing the package
- Anything that would run faster with extra setup is optional, and works without it

| Area | Version one | Later |
| --- | --- | --- |
| Interaction | Voice in, reply as text and voice; also voice to text, and text to voice |  |
| Languages | English, with a language field in the catalog | More languages, then per-language preferences based on real benchmarks |
| Hardware checks | Estimates only | Measured speed replaces estimates |
| Model list | A default catalog file, replaceable by the developer | A backend API that serves the current list |
| Cloud | API key supplied in the browser, marked not for production | Short-lived tokens or a proxy |
| Privacy details | Where the voice goes, plus a link to the provider’s policy | Our own page explaining each provider’s policy and terms |
| Mobile | Devices that work without special handling | A decision on the hard ones after testing |

## Packages

One monorepo holds three packages. Everything the UI components do goes through the core’s public API, so a developer can do the same in code or with their own UI.

| Package | Contains | Depends on |
| --- | --- | --- |
| Core | Backend selection, estimates, downloads, listening, speaking, settings, events | No framework |
| React | Setup and settings component | Core, React |
| Angular | Component library with the same setup and settings component | Core, Angular |

The core stays small. Each backend is a separate entry point, loaded only when it is chosen, and models download only after that.

### Proposed project setup

- **Language:** TypeScript in strict mode, published as ES modules with type declarations
- **Workspace:** pnpm workspaces
- **Builds:** tsdown for core and React; ng-packagr for Angular, which produces Angular’s own package format
- **Tests:** Vitest for logic, Playwright for real browsers
- **Package checks:** publint and Are the Types Wrong, run in CI
- **Releases:** Changesets for versions and changelogs, published from GitHub Actions
- License: MIT
- Minimum versions: Angular 21, the oldest release still supported in December 2026, and React 18

### Proposed building blocks

The on-device backends run models on [Transformers.js](https://github.com/huggingface/transformers.js) directly. Wrapper packages were considered, but browser-whisper and kokoro-js need different major versions of it, and neither lets the library check hashes, time out or report a blocked page.

- **Recognition:** Whisper base, on WebGPU (about 170 MB with the engine) or WASM (about 90 MB). It runs in a worker that is bundled into the package and started from a `blob:` address, so apps need no build configuration.
- **End of speech:** judged by loudness, which needs no extra download. A small speech detection model could replace it if noisy rooms prove to be a problem.
- **Synthesis:** Kokoro, on WASM by default (about 115 MB with the engine and one accent’s dictionaries). On one thread it is slower than real time (a factor of about 1.7 on a fast laptop, and 0.7 with threads), so it is normally offered only when the page enables threads or the user overrides the estimate. A WebGPU version is exported for apps to add, but is not in the default catalog, because an AMD Radeon 890M computes broken audio with it. See [the measurements](IMPLEMENTATION.md#kokoro-on-webgpu).
- **Phonemizer:** Kokoro needs text turned into phonemes. The usual package, `phonemizer`, is labelled Apache-2.0 but contains eSpeak NG, which is GPL-3.0. So the library has its own for English, with the dictionaries of misaki (Apache-2.0) and rough rules for words they lack. An app can still pass in another one.
- **Broken output:** a synthesis model must produce plausible audio while loading, or the next backend is used.

WASM can use several threads if the app’s page sends two response headers (COOP and COEP). Without them it falls back to one thread and runs slower. The library detects which applies and uses it in the speed estimate, so apps never have to set the headers. WebGPU does not depend on them.

The app developer decides whether to use threads, because the headers affect the rest of their page. The default is no headers. The choices are listed under “Options for faster WASM” below.

### Angular test results

These tests were made with the wrapper packages, before the change described above.

Both packages build in a new Angular 21 app with no custom configuration, and their code loads only when speech starts. On a server with no special headers:

- browser-whisper started its background workers. kokoro-js started loading.
- The WASM engine ran a small test model on one thread. With the headers on, it ran on two.
- Real speech is untested, because the model downloads were not reachable from the test machine.

The test found one hidden requirement. Apps with a strict Content Security Policy block the speech packages, which create workers from `blob:` addresses, load the WASM engine from cdn.jsdelivr.net and download models from huggingface.co. browser-whisper then hung instead of reporting an error, so Speech Cascade needs its own check and timeout.

## Choosing a backend

The library checks every backend on the list and uses the first that passes. A typical order is the browser’s own speech API, then a WebGPU model, then WASM. Recognition and synthesis each have their own list.

```mermaid
flowchart TD
    order["Take the next backend in priority order<br/>Developer sets the order; the user can change it"]
    supported{"Does it run in this browser?<br/>Browser API, WebGPU or WASM present and allowed"}
    language{"Does it handle the language?<br/>From the catalog; English only in version one"}
    limits{"Is the estimate within limits?<br/>Download size, memory and speed, after taking off<br/>what the app and the other speech model use"}
    use(["Use it<br/>Ask before a large download, then load.<br/>Backends below it stay listed as alternatives"])
    noSupport["Greyed out<br/>For example: WebGPU is not available"]
    noLanguage["Greyed out<br/>Does not support this language"]
    noFit["Greyed out, can be overridden<br/>Too big to download, will not fit,<br/>or too slow on this device"]
    more{"Any backends left?"}
    none(["Voice is unavailable<br/>Report the reasons; the app stays with text"])

    order --> supported
    supported -- yes --> language
    language -- yes --> limits
    limits -- yes --> use
    supported -- no --> noSupport
    language -- no --> noLanguage
    limits -- no --> noFit
    noFit -. user overrides .-> use
    noSupport --> more
    noLanguage --> more
    noFit --> more
    more -- yes --> order
    more -- no --> none
```

If nothing passes, the library reports that voice is unavailable, with the reasons, and the app can stay with text.

### Estimates

Nothing is downloaded to run a check. Size comes from the catalog; fit and speed are estimated from the device. Every number is tagged as estimated, so a measured value can replace it later without changing the API.

- **App reserve:** the developer states how much GPU memory the app needs, and it is deducted first.
- **Shared budget:** recognition is chosen first, and its memory is deducted before synthesis is checked. This stops two models from each fitting alone but not together.
- **Weak signals:** WebGPU reports limits such as maximum buffer size, but not total or free GPU memory. The browser’s memory figure is coarse and missing in some browsers. A failed estimate is therefore a warning the user can override.
- Default speed limit: anything estimated slower than real time counts as too slow. The developer can change it.
- User-supplied GPU memory: an optional advanced setting, as presets such as “Laptop” and “Gaming PC” or an exact amount. It replaces the guess, and the app reserve is still deducted from it. The guess stays the default.

## Backends and the model catalog

Every backend answers the same questions: can you run here, if not why, what can the user adjust, and where does the voice go. A backend that does not declare where the voice goes is not listed.

```ts
type DataLocation =
  | { kind: "on-device" }
  | { kind: "browser-vendor"; vendor?: string; privacyUrl?: string }
  | { kind: "cloud"; provider: string; privacyUrl: string };

type Verdict =
  | { status: "available"; estimate?: Estimate }
  | { status: "unavailable"; reason: Reason; estimate?: Estimate };

interface Estimate {
  downloadMB: number;
  memoryMB: number;
  realTimeFactor: number; // below 1 is faster than real time
  source: "estimated" | "measured";
}

interface Backend {
  id: string;
  task: "recognition" | "synthesis";
  dataLocation: DataLocation;
  options: OptionSpec[]; // voice, speed, pitch, volume, ...
  check(context: CheckContext): Promise<Verdict>;
  load(onProgress: (progress: Progress) => void): Promise<Session>;
}
```

`Reason` is a code plus its values, such as `too-large` with the size and the limit. The UI turns it into a sentence, and developers can translate it.

### Catalog

The catalog is a JSON file listing the models. The library ships a default, and the developer can point to their own. Each entry holds:

- Name, task and supported languages
- Download address, size and a hash of the file
- Runtime (WebGPU or WASM) and estimated hardware needs
- License

The library checks each download against its hash and refuses a mismatch. The hash catches a changed model file, but not a tampered catalog, so the catalog must come from a source the developer trusts.

## Configuration

The developer sets what is allowed and the defaults. The user chooses within that, unless the developer locks a setting.

| Setting | Developer | User |
| --- | --- | --- |
| Setup | Automatic, or ask the user once | Completes the one-time setup |
| Backend order | Sets the default order and what is allowed | Reorders by dragging or keyboard; can override a failed estimate |
| Limits | Maximum download, minimum speed, reserved GPU memory | Can set their own download and speed preferences, and enter their available GPU memory |
| WASM threads | Automatic (use threads if the page allows them) or always single | Sees the effect in the speed estimate |
| Listening mode | Allowed modes, default, locked or not | Picks from the allowed modes |
| Voice options | Defaults | Voice, speed, pitch, volume and anything else the backend offers |

```ts
const voice = createVoice({
  setup: "ask-once", // or "automatic"
  language: "en",
  // The app passes in the backends it wants, in order of priority.
  recognition: [browserOnDeviceRecognition(), browserDefaultRecognition()],
  synthesis: [browserLocalVoices(), browserRemoteVoices()],
  limits: { askAboveMB: 100, maxRealTimeFactor: 1 },
  reserve: { gpuMemoryMB: 1024 },
  wasmThreads: "auto", // or "single"
  listening: { allowed: ["push-to-talk", "pause-while-speaking"] },
  locked: ["order"], // settings the user cannot change
});

const conversation = createConversation(voice, {
  respond: (text) => askMyApp(text), // a text, or a stream of parts
});

voice.openSettings(); // for the developer's own settings button
```

Backends are passed in rather than named, so that an app installs only the model packages it uses, and other developers can add their own. Each one is a small description, and its heavy code loads only when it is chosen.

The core shows no user interface. When it needs the user to agree to something, its snapshot holds a `question`, which the panel or the app shows and answers.

### Setup panel

The React and Angular components show the same panel:

- The backends in priority order, with unavailable ones greyed out and the reason shown
- Download size, estimated speed and where the voice goes for each one
- A “Try it” button to check quality and speed before committing
- Controls generated from the options each backend declares, so a new model’s settings appear without UI changes
- An advanced section, closed by default, for entering available GPU memory by preset or exact amount

“Try it” on a model that is not downloaded yet asks for the download first. Choices are saved in the browser, and `openSettings()` reopens the panel at any time. Everything works by keyboard and screen reader, including reordering.

In Angular, one component (`sc-voice-dialog`) shows the panel and every question the core asks. It is plain HTML that takes the app's font and colors, with CSS variables for the rest. Angular CDK provides the dragging, and is the only extra dependency.

### “This can run faster” notice

The panel shows a small notice when speech is running on single-threaded WASM and the browser supports threads. It also appears when a backend was ruled out as too slow and threads would help it. It does not appear when WebGPU or another backend is in use, because threads would not help.

The notice opens an advanced box that says:

- This browser supports the faster mode, but the page has not turned it on
- What may stop working, such as embedded videos
- A link to the documentation

Only the website can send the headers, so the library cannot turn the mode on by itself. The developer chooses what the box offers:

- **Handler provided:** the user sees an “Enable faster mode” button. It calls the developer’s handler, which typically reloads the page with the headers on. The choice is saved and can be undone.
- **No handler:** end users see no notice. In development builds, the developer sees it with setup instructions.

## Conversation

The default listening mode is to pause while speaking, because it avoids the system hearing itself.

| Mode | Microphone | How the user interrupts |
| --- | --- | --- |
| Push to talk | On only while the user holds or taps the button | Press the button |
| Pause while speaking (default) | On, but off while the system speaks | Tap to interrupt |
| Always listening | On the whole time | Just talk |

### Two layers

`voice.listen()` and `voice.speak()` are the basic calls, for apps that need only one direction or their own turn-taking. `createConversation()` builds on them: the app supplies `respond(text)`, and it handles the turns, the `thinking` state and interruptions. A streamed reply is spoken sentence by sentence as it arrives.

### Echo

Always listening needs protection from the speaker’s own sound:

1. Request the browser’s echo cancellation when opening the microphone.
2. Compare recognized text with what is being spoken, and drop it if it matches.
3. If echo still gets through, fall back to pausing while speaking.

### Status events

The core publishes one stream of states: `idle` (nothing loaded yet), `downloading`, `ready`, `listening`, `thinking`, `speaking` and `error`. Apps use it for a microphone glow, a spinner or a progress bar. The app’s own processing sits between recognition and synthesis and drives `thinking`.

## Privacy, permissions and failures

### Where the voice goes

Every option carries a label: on this device, the browser vendor’s servers, or a named cloud provider. Cloud options link to the provider’s privacy policy.

Browser speech recognition needs care, because [by default it sends audio to a server](https://developer.mozilla.org/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API). The library therefore treats it as two backends:

- **Browser, on device:** offered when the browser [supports local processing](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/available_static) for the language, and labelled local. It may need a language pack download first.
- **Browser, default:** labelled as possibly leaving the device, since the browser does not say which it used.

For browser speech synthesis, each voice reports whether it is local, so labels are per voice. Local and online voices are therefore two backends as well.

### Consent

A backend that may send data off the device needs the user's agreement once, even with automatic setup. The answer is saved. If the user says no, the next backend is tried. The developer can turn the question off with `askBeforeOffDevice: false`.

### Downloads

- By default, ask before any download over 100 MB, showing the size; the developer can change the limit
- Show progress and allow cancelling
- Cache the model and request persistent storage, because browsers can clear cached data
- Download only what the user chose

### Microphone permission

Explain why the microphone is needed before the browser’s prompt appears. If access is blocked, show how to turn it back on.

### Failures while running

If a backend breaks, for example by running out of GPU memory, the library moves to the next one and tells the user. It asks first if that means a new download or sending the voice off the device.

### Cloud keys

An API key placed in the browser can be copied by any visitor. The documentation must mark this setup clearly as not for production.

## What the documentation must call out

The API and component library documentation state these limits up front, in the getting started guide and beside the setting they affect:

- **WASM threads:** faster speech needs the COOP and COEP headers, which can block embedded content such as video players. The page explains the options below, their browser support, and that the default needs no headers.
- Content Security Policy: the exact entries a strict policy needs for workers, the WASM engine and model downloads.
- **Cloud keys:** a key in the browser is not for production.
- **Browser speech recognition:** audio may leave the device.
- **Kokoro's pronunciation:** the built-in phonemizer does not look at grammar, so words such as “read” always get their most common sound, and unknown names are guessed. Apps can supply pronunciations.
- **Downloads:** the size of each model, and that by default the user is asked first only above 100 MB.

The library also reports at run time whether WASM is using one thread or several, and why, so a developer can see it without reading the documentation.

### Options for faster WASM

| Option | Embeds such as YouTube | Browsers | What the developer does |
| --- | --- | --- | --- |
| No headers (default) | Work | All | Nothing; speech uses WebGPU or one thread |
| COOP and COEP on some pages only | Work on the other pages | Chrome, Edge, Firefox, Safari | Sends headers per page, and does a full page load when moving between the two kinds |
| COOP and COEP, with `<iframe credentialless>` | Load without the user’s cookies | Chrome and Edge 110 and later | Adds the attribute to each embed |
| [Document-Isolation-Policy](https://developer.chrome.com/blog/document-isolation-policy) header | Work normally | Chrome and Edge 137 and later; not Firefox or Safari | Sends one header; other browsers stay on one thread |

Angular’s own route changes do not reload the page, so they cannot switch the headers on or off. An app that mixes both kinds of page needs a real navigation at the boundary.

Putting speech and embeds in two iframes does not help with COOP and COEP, because the outer page must be isolated too. Document-Isolation-Policy does allow it, since it applies to each frame separately.

Version one documents these options. Built-in support, such as marking a route as needing threads and reloading at the boundary, can come later.

## To do and open questions

### To do

- [ ] Test on mobile, especially iPhone, then decide which hard devices to support. [WebGPU is on by default from iOS 26](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status), so the main unknowns are memory limits and Safari’s rule that audio starts only after a tap.
- [ ] Choose the first recognition and synthesis models, checking size, quality and license
- [ ] Build a rough table of memory and speed per model and device class, to feed the estimates
- [ ] Run real speech through both building blocks in the Angular test app, and test the options for faster WASM with a YouTube embed

### Open questions

- [ ] Can Speech Cascade be used everywhere it is needed? `speech-cascade` had no npm package on December 29, 2026. The `@speech-cascade` npm scope, the GitHub organization name and trademarks are unchecked.
- [ ] Which cloud provider comes first?

## Sources

- [MDN: SpeechRecognition available()](https://developer.mozilla.org/docs/Web/API/SpeechRecognition/available_static)
- [MDN: Using the Web Speech API](https://developer.mozilla.org/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API)
- [WebGPU implementation status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)
- [Chrome: iframe credentialless](https://developer.chrome.com/blog/iframe-credentialless)
- [Chrome: Document Isolation Policy](https://developer.chrome.com/blog/document-isolation-policy)
- [Angular versioning and releases](https://angular.dev/reference/releases)
