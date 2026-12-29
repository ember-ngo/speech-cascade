import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  it('lists the backends with the reason each is unavailable', async () => {
    const fixture = TestBed.createComponent(App);
    const page = fixture.nativeElement as HTMLElement;
    // jsdom has no speech support, so every backend is unavailable.
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.textContent).toMatch(/Browser, on this device:\s+unavailable \(not-supported\)/);
    });
  });
});
