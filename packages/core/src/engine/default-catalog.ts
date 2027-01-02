import type { Accent, Catalog, CatalogFile, CatalogModel, CatalogVoice } from '../catalog.js';

/** Pinned to one revision, so that the files always match their hashes. */
const from =
  (repository: string, revision: string) =>
  (path: string, bytes: number, sha256: string): CatalogFile => ({
    url: `https://huggingface.co/onnx-community/${repository}/resolve/${revision}/${path}`,
    bytes,
    sha256,
  });

const file = from('whisper-base', '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c');
const kokoroFile = from('Kokoro-82M-v1.0-ONNX', '1939ad2a8e416c0acfeecc08a694d14ef25f2231');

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

const voice = (id: string, name: string, language: string, sha256: string): CatalogVoice => ({
  id,
  name,
  language,
  file: kokoroFile(`voices/${id}.bin`, 522240, sha256),
});

const voices: CatalogVoice[] = [
  voice(
    'af_heart',
    'Heart',
    'en-US',
    'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
  ),
  voice(
    'af_bella',
    'Bella',
    'en-US',
    'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b',
  ),
  voice(
    'af_nicole',
    'Nicole',
    'en-US',
    'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a',
  ),
  voice(
    'am_fenrir',
    'Fenrir',
    'en-US',
    'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43',
  ),
  voice(
    'am_michael',
    'Michael',
    'en-US',
    '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1',
  ),
  voice(
    'am_puck',
    'Puck',
    'en-US',
    'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0',
  ),
  voice(
    'bf_emma',
    'Emma',
    'en-GB',
    '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73',
  ),
  voice(
    'bm_george',
    'George',
    'en-GB',
    'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc',
  ),
];

const kokoroShared: CatalogFile[] = [
  kokoroFile('config.json', 44, 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f'),
  kokoroFile(
    'tokenizer.json',
    3497,
    '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34',
  ),
  kokoroFile(
    'tokenizer_config.json',
    113,
    'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20',
  ),
];

const dictionary = (path: string, bytes: number, sha256: string): CatalogFile => ({
  url: `https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data/${path}`,
  bytes,
  sha256,
});

/** From misaki, Apache-2.0. */
export const defaultDictionaries: Record<Accent, CatalogFile[]> = {
  'en-US': [
    dictionary(
      'us_gold.json',
      3000469,
      'dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f',
    ),
    dictionary(
      'us_silver.json',
      3099517,
      'de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475',
    ),
  ],
  'en-GB': [
    dictionary(
      'gb_gold.json',
      2838552,
      '29e62f4b60261c88f7f3c2c7811ca3825978948090b72d2b27d565b729282f71',
    ),
    dictionary(
      'gb_silver.json',
      3663898,
      '48131e2d92ccc41655f4543e87e0f938e71463eb5a54be7f0693bb712ebb6bce',
    ),
  ],
};

/**
 * Kokoro at full precision, for apps that choose to offer it. It is not in the default catalog,
 * because some GPUs compute broken audio. The library notices and moves on to the next backend, but
 * only after the large download. The speed and memory were measured on one of those GPUs, an AMD
 * Radeon 890M, where the amount of work is the same.
 */
export const kokoroWebGpu: CatalogModel = {
  id: 'kokoro-webgpu',
  name: 'Kokoro (WebGPU)',
  task: 'synthesis',
  languages: ['en'],
  runtime: 'webgpu',
  files: [
    ...kokoroShared,
    kokoroFile(
      'onnx/model.onnx',
      325532232,
      '8fbea51ea711f2af382e88c833d9e288c6dc82ce5e98421ea61c058ce21a34cb',
    ),
  ],
  memoryMB: 500,
  realTimeFactor: 0.4,
  license: 'Apache-2.0',
  voices,
};

/** The models that ship with the library. The memory figures are rough guesses. */
export const defaultCatalog: Catalog = {
  version: 1,
  dictionaries: defaultDictionaries,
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
    // `kokoroWebGpu` is left out on purpose. See its comment. The speeds below were measured on a
    // Ryzen AI 9 HX 370.
    {
      id: 'kokoro-wasm',
      name: 'Kokoro (WASM)',
      task: 'synthesis',
      languages: ['en'],
      runtime: 'wasm',
      files: [
        ...kokoroShared,
        kokoroFile(
          'onnx/model_quantized.onnx',
          92361116,
          'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478',
        ),
      ],
      memoryMB: 600,
      realTimeFactor: 1.7,
      threadedRealTimeFactor: 0.7,
      license: 'Apache-2.0',
      voices,
    },
  ],
};
