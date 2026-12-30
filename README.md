# Speech Cascade

Speech recognition and speech synthesis for any website, using the best option the device can run. The design is in [docs/HLD.md](docs/HLD.md), and progress is tracked in [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md).

> [!WARNING]
> This library is vibe coded and not gone through elaborate testing, code review, and validation. This is being used in internal experimental projects, which are also at a similar stage. In case this is useful to you feel free to file issues, contribute, or encourage us to refine it for broader use.
> 
Voice conversations work, with Whisper and Kokoro on the device or with the browser's own speech features. The Angular library adds a settings panel. Nothing is published to npm yet.

| Path                | Package                             | Purpose                                   |
| ------------------- | ----------------------------------- | ----------------------------------------- |
| `packages/core`     | `@ember.ngo/speech-cascade`         | Framework-free library                    |
| `packages/angular`  | `@ember.ngo/speech-cascade-angular` | Angular components, for Angular 21 and 22 |
| `apps/angular-demo` | not published                       | Demo app for the Angular components       |

## Development

You need Node 26 (`nvm use`) and pnpm.

```bash
pnpm install
pnpm demo:angular    # build the libraries, then serve the demo on http://localhost:4200
pnpm build           # build everything, in dependency order
pnpm test
pnpm e2e:models      # real models and recorded speech; downloads about 370 MB
pnpm e2e             # browser tests; first run: pnpm --filter angular-demo exec playwright install chromium-headless-shell
pnpm lint
pnpm typecheck
pnpm format
pnpm check:packages  # pack each library and check it with publint and Are the Types Wrong
```

The demo uses the built libraries, exactly as a published app would. Run `pnpm build:packages` before testing, linting or type checking a fresh clone. To rebuild as you edit, run `pnpm --filter @ember.ngo/speech-cascade dev` or `pnpm --filter @ember.ngo/speech-cascade-angular dev` beside the demo.

Generate a component from `packages/angular`, then export it from `src/public-api.ts`:

```bash
pnpm ng generate component my-component
```

### Licenses

The libraries are MIT. Using the Kokoro voices requires the app to install `phonemizer`, which contains GPL-3.0 code. The demo does so, and a copy of the demo is therefore subject to the GPL. See [the core's README](packages/core/README.md#on-device-synthesis) before you use Kokoro in your own app.

### Versions

`packages/angular` is built with Angular 21 because a library should be built with the oldest Angular version it supports. Angular 21 also fixes its TypeScript (5.9) and Vitest (4) versions, so those differ from the core's.

## Releasing

1. Run `pnpm changeset` with each change that users will notice, and commit the file it creates.
2. Run the Release workflow. It opens a pull request with the new versions and changelogs.
3. Merge that pull request, then run the workflow again to publish.

Before the first release, create the `ember.ngo` organization on npm, publish each package once by hand (`pnpm version-packages`, then `pnpm release`), and add `release.yml` as a trusted publisher in each package's npm settings.
