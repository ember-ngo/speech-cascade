import type { Catalog, CatalogFile } from '../catalog.js';

/** Pinned to one revision, so that the files always match their hashes. */
const base =
  'https://huggingface.co/onnx-community/whisper-base/resolve/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c/';

const file = (path: string, bytes: number, sha256: string): CatalogFile => ({
  url: base + path,
  bytes,
  sha256,
});

const shared: CatalogFile[] = [
  file('config.json', 2243, 'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b'),
  file(
    'generation_config.json',
    3832,
    '61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0',
  ),
  file(
    'preprocessor_config.json',
    339,
    'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d',
  ),
  file(
    'tokenizer.json',
    2480466,
    '27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566',
  ),
  file(
    'tokenizer_config.json',
    282682,
    '2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573',
  ),
];

/** The models that ship with the library. Speed and memory are rough until step 5's table exists. */
export const defaultCatalog: Catalog = {
  version: 1,
  models: [
    {
      id: 'whisper-base-webgpu',
      name: 'Whisper base (WebGPU)',
      task: 'recognition',
      languages: ['en'],
      runtime: 'webgpu',
      files: [
        ...shared,
        file(
          'onnx/encoder_model_fp16.onnx',
          41332612,
          'ffba51b20185377c1b89362b1128148d0132de936a32b200af973da2a11a5369',
        ),
        file(
          'onnx/decoder_model_merged_fp16.onnx',
          104727818,
          '2078fb08b753e3a74120e6a52446eef1b98f6152d1da43658731367a93fd71a4',
        ),
      ],
      memoryMB: 500,
      realTimeFactor: 0.2,
      license: 'Apache-2.0',
    },
    {
      id: 'whisper-base-wasm',
      name: 'Whisper base (WASM)',
      task: 'recognition',
      languages: ['en'],
      runtime: 'wasm',
      files: [
        ...shared,
        file(
          'onnx/encoder_model_quantized.onnx',
          23201314,
          '5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46',
        ),
        file(
          'onnx/decoder_model_merged_quantized.onnx',
          53693315,
          'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b',
        ),
      ],
      memoryMB: 500,
      realTimeFactor: 0.8,
      threadedRealTimeFactor: 0.4,
      license: 'Apache-2.0',
    },
  ],
};
