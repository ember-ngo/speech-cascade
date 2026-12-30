# @ember.ngo/speech-cascade-angular

Angular components for [Speech Cascade](https://github.com/ember-ngo/speech-cascade#readme). Supports Angular 21 and 22.

> [!WARNING]
> This library is vibe coded and not gone through elaborate testing, code review, and validation. This is being used in internal experimental projects, which are also at a similar stage. In case this is useful to you feel free to file issues, contribute, or encourage us to refine it for broader use.

```bash
npm install @ember.ngo/speech-cascade-angular @ember.ngo/speech-cascade @angular/cdk
```

```ts
import { VoiceDialog, snapshotSignal } from '@ember.ngo/speech-cascade-angular';
import { createConversation, createVoice } from '@ember.ngo/speech-cascade';
import { browserDefaultRecognition, browserLocalVoices } from '@ember.ngo/speech-cascade/browser';

@Component({
  imports: [VoiceDialog],
  template: `
    <button (click)="conversation.start()">Talk ({{ state().state }})</button>
    <button (click)="voice.openSettings()">Voice settings</button>
    <sc-voice-dialog [voice]="voice" />
  `,
})
export class Chat {
  readonly voice = createVoice({
    recognition: [browserDefaultRecognition()],
    synthesis: [browserLocalVoices()],
  });
  readonly conversation = createConversation(this.voice, {
    respond: (text) => `You said: ${text}`,
  });
  readonly state = snapshotSignal(this.voice);
}
```

See [the core's README](https://github.com/ember-ngo/speech-cascade/tree/main/packages/core#readme) for the available backends, their download sizes, and **the license of Kokoro's phonemizer**.

## What is in it

| Name                     | Purpose                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `<sc-voice-dialog>`      | Everything the voice needs to show. Opens by itself for questions and for the settings |
| `<sc-voice-settings>`    | Only the settings, for use inside a page. Add `<sc-voice-question>` for the questions  |
| `<sc-voice-question>`    | One question, from `snapshot.question`                                                 |
| `snapshotSignal(source)` | Follows a voice or a conversation as a signal                                          |
| `provideVoiceTexts({…})` | Translates or rewords any text. `VoiceTexts` lists them all                            |

Without `<sc-voice-dialog>` or your own handling of `snapshot.question`, the voice waits forever for its first answer.

## Look

The components use the app's font and text color. Set these CSS variables on any parent to change more:

| Variable       | Used for                                     |
| -------------- | -------------------------------------------- |
| `--sc-accent`  | Focus, highlighted buttons and form controls |
| `--sc-border`  | Lines                                        |
| `--sc-radius`  | Rounded corners                              |
| `--sc-surface` | Background of the dialog and the list items  |
| `--sc-text`    | Text in the dialog                           |

For dark mode, the page needs `color-scheme: light dark`, or the last two variables.

## Faster WASM

On pages without the COOP and COEP headers, WASM runs on one thread. If your app can switch them on, pass a function, and the settings offer it to the user when it would help:

```html
<sc-voice-dialog [voice]="voice" [fasterMode]="setFasterMode" fasterModeHelpUrl="/help/voice" />
```

```ts
// For example, set a cookie that makes your server send the headers, then reload.
readonly setFasterMode = (enable: boolean) => { … };
```

The choice is also saved as `voice.snapshot.settings.fasterMode`. Without this input, only development builds mention the faster mode.
