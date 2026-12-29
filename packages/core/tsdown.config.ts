import { defineConfig } from 'tsdown';

export default defineConfig({
  // Each backend becomes its own entry here, so apps load only the ones they use.
  entry: { index: 'src/index.ts', browser: 'src/browser/index.ts' },
  platform: 'browser',
  target: 'es2022',
  dts: true,
  sourcemap: true,
  // Keeps the package.json "exports" field in step with the entries.
  exports: true,
});
