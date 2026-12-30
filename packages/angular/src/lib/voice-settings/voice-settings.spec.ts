import { TestBed } from '@angular/core/testing';
import { createVoice, type SynthesisBackend, type VoiceConfig } from '@ember.ngo/speech-cascade';

import { provideVoiceTexts } from '../texts';
import { VoiceSettings } from './voice-settings';

const slow: SynthesisBackend = {
  id: 'slow',
  task: 'synthesis',
  name: 'Slow model',
  dataLocation: { kind: 'cloud', provider: 'Example', privacyUrl: 'https://example.com/privacy' },
  usesWasmThreads: true,
  options: [],
  check: async () => ({
    status: 'available',
    estimate: {
      downloadMB: 90,
      memoryMB: 1,
      memoryPool: 'system',
      realTimeFactor: 2,
      source: 'estimated',
    },
  }),
  load: () => Promise.reject(new Error('not used')),
};

async function render(config: VoiceConfig = {}, inputs: Record<string, unknown> = {}) {
  const voice = createVoice({
    synthesis: [slow, { ...slow, id: 'other', name: 'Other' }],
    storage: null,
    ...config,
  });
  await voice.check();
  const fixture = TestBed.createComponent(VoiceSettings);
  fixture.componentRef.setInput('voice', voice);
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  await fixture.whenStable();
  const page = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...page.querySelectorAll('button')].find((item) => item.textContent?.trim() === text);
  return { voice, fixture, page, button };
}

describe('VoiceSettings', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives the reason, the location and the privacy policy', async () => {
    const { page } = await render();
    expect(page.textContent).toContain('Probably too slow on this device.');
    expect(page.textContent).toContain('Sent to Example');
    expect(page.querySelector('a')?.href).toBe('https://example.com/privacy');
  });

  it('lets the user override a failed estimate', async () => {
    const { voice, page } = await render();
    page.querySelector<HTMLInputElement>('.override input')!.click();
    expect(voice.snapshot.settings.overrides).toEqual(['slow']);
  });

  it('hides what the developer locked', async () => {
    const { page } = await render({
      locked: ['order', 'overrides', 'listeningMode', 'maxDownloadMB', 'gpuMemoryMB'],
    });
    expect(page.querySelectorAll('button, input, .handle')).toHaveLength(0);
  });

  it('uses the app’s own texts', async () => {
    TestBed.configureTestingModule({
      providers: [provideVoiceTexts({ synthesis: 'Voorlezen', reason: ({ code }) => `<${code}>` })],
    });
    const { page } = await render();
    expect(page.textContent).toContain('Voorlezen');
    expect(page.textContent).toContain('<too-slow>');
    expect(page.textContent).toContain('Advanced');
  });

  it('offers the faster mode only if the app handles it, and saves the choice', async () => {
    vi.stubGlobal('crossOriginIsolated', false);
    const developer = await render();
    expect(developer.page.textContent).toContain('Only developers see this');
    expect(developer.button('Turn on faster mode')).toBeUndefined();

    const fasterMode = vi.fn();
    const { voice, button } = await render({}, { fasterMode });
    button('Turn on faster mode')!.click();
    expect(fasterMode).toHaveBeenCalledWith(true);
    expect(voice.snapshot.settings.fasterMode).toBe(true);
  });
});
