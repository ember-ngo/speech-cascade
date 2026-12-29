import { ComponentFixture, TestBed } from '@angular/core/testing';

import { VoiceSettings } from './voice-settings';

describe('VoiceSettings', () => {
  let fixture: ComponentFixture<VoiceSettings>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [VoiceSettings],
    }).compileComponents();

    fixture = TestBed.createComponent(VoiceSettings);
    await fixture.whenStable();
  });

  it('marks the current state', async () => {
    fixture.componentRef.setInput('state', 'listening');
    await fixture.whenStable();

    const current = (fixture.nativeElement as HTMLElement).querySelectorAll('[aria-current]');
    expect([...current].map((item) => item.textContent)).toEqual(['listening']);
  });
});
