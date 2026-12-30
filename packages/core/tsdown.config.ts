import { build } from 'rolldown';
import { defineConfig } from 'tsdown';

const suffix = '?worker-text';

export default defineConfig({
  // Each backend is its own entry, so apps load only the ones they use.
  entry: {
    index: 'src/index.ts',
    browser: 'src/browser/index.ts',
    whisper: 'src/whisper/index.ts',
    kokoro: 'src/kokoro/index.ts',
  },
  platform: 'browser',
  target: 'es2022',
  dts: true,
  sourcemap: true,
  // Keeps the package.json "exports" field in step with the entries.
  exports: true,
  plugins: [
    {
      // Bundles a worker with everything it needs, and imports the result as text.
      name: 'worker-text',
      async resolveId(id, importer) {
        if (!id.endsWith(suffix)) return null;
        const file = await this.resolve(id.slice(0, -suffix.length), importer);
        return file && { id: file.id + suffix, moduleSideEffects: false };
      },
      async load(id) {
        if (!id.endsWith(suffix)) return null;
        const { output } = await build({
          input: id.slice(0, -suffix.length),
          platform: 'browser',
          write: false,
          output: { format: 'esm', minify: true, codeSplitting: false },
        });
        return { code: `export default ${JSON.stringify(output[0].code)};`, moduleType: 'js' };
      },
    },
  ],
});
