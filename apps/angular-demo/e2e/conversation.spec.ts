import { expect, test } from '@playwright/test';

import { fakeSpeech } from './fake-speech';

test('asks for consent, hears the user, replies aloud and listens again', async ({ page }) => {
  await fakeSpeech(page);
  await page.goto('/');
  const status = page.getByRole('status');
  const question = page.getByRole('dialog');

  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect(question).toContainText('may send what you say');
  await question.getByRole('button', { name: 'Yes' }).click();
  await expect(question).toContainText('needed to hear you');
  await question.getByRole('button', { name: 'Yes' }).click();
  await expect(status).toContainText('listening');

  await page.evaluate('hear("hello")');
  await expect(status).toContainText('speaking');
  await expect(page.getByText('You said: hello')).toBeVisible();
  await page.evaluate('finishSpeaking()');
  await expect(status).toContainText('listening');

  // The answers are remembered.
  await page.reload();
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect(status).toContainText('listening');
});

test('explains why voice is unavailable after the user says no', async ({ page }) => {
  await fakeSpeech(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('No recognition backend can be used');
  await page.getByRole('button', { name: 'Voice settings' }).click();
  await expect(page.getByText('You chose not to use it.')).toBeVisible();
});

test('reports a security policy that blocks the speech worker, instead of hanging', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
  });
  await page.route('/', async (route) => {
    const response = await route.fetch();
    const policy = "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': policy },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('No recognition backend can be used');
  await page.getByRole('button', { name: 'Voice settings' }).click();
  const whisper = page.getByRole('listitem').filter({ hasText: 'Whisper base (WASM)' });
  await expect(whisper).toContainText('It did not work on this device.');
});
