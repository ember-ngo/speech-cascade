import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('App', () => {
  it('starts idle, and offers to talk', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('[role=status]')?.textContent).toContain('idle');
    expect(page.querySelector('button')?.textContent).toBe('Talk');
  });
});
