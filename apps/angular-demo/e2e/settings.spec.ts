import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { fakeSpeech } from './fake-speech';

const names = (page: Page) =>
  page.locator('sc-backend-list').first().locator('li strong').allInnerTexts();

test.beforeEach(async ({ page }) => {
  await fakeSpeech(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Voice settings' }).click();
  await expect(page.getByRole('dialog')).toContainText('Browser voices, on this device');
});

test('has no accessibility problems, in light and dark', async ({ page }) => {
  await page.getByText('Advanced').click();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const { violations } = await new AxeBuilder({ page }).include('dialog').analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
  }
});

test('reorders by keyboard, keeps the focus, and remembers the order', async ({ page }) => {
  const before = await names(page);
  const name = before[1]!;
  const down = page.getByRole('button', { name: `Move ${name} down` });
  await down.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await names(page)).indexOf(name)).toBe(2);
  await expect(down).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await names(page)).indexOf(name)).toBe(3);
  // It is last now, so "down" is disabled and "up" takes over.
  await expect(page.getByRole('button', { name: `Move ${name} up` })).toBeFocused();

  const after = await names(page);
  await page.reload();
  await page.getByRole('button', { name: 'Voice settings' }).click();
  await expect.poll(() => names(page)).toEqual(after);
});

test('reorders by dragging', async ({ page }) => {
  const [first, second] = await names(page);
  const items = page.locator('sc-backend-list').first().locator('li');
  const handle = (await items.first().locator('.handle').boundingBox())!;
  const target = (await items.nth(1).boundingBox())!;
  await page.mouse.move(handle.x + 5, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle.x + 5, target.y + target.height / 2, { steps: 10 });
  await page.mouse.move(handle.x + 5, target.y + target.height - 5, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await names(page)).slice(0, 2)).toEqual([second, first]);
});

test('tries recognition, with its questions, without closing the settings', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Try it: Browser', exact: true }).click();
  await expect(dialog).toContainText('may send what you say');
  await dialog.getByRole('button', { name: 'Yes' }).click();
  await dialog.getByRole('button', { name: 'Yes' }).click();
  await expect(dialog).toContainText('Say something now.');
  await page.evaluate('hear("testing")');
  await expect(dialog).toContainText('Heard: “testing”');
});

test('tries a voice, and can cancel it', async ({ page }) => {
  const item = page.getByRole('listitem').filter({ hasText: 'Browser voices, on this device' });
  await item.getByRole('button', { name: /^Try/ }).click();
  await expect(item).toContainText('In use');
  await item.getByRole('button', { name: 'Cancel' }).click();
  await expect(item.getByRole('button', { name: /^Try/ })).toBeVisible();
});

test('builds controls from the options, and saves them', async ({ page }) => {
  const item = page.getByRole('listitem').filter({ hasText: 'Browser voices, on this device' });
  await item.getByText('Options').click();
  await expect(item.getByRole('combobox', { name: 'Voice' })).toHaveValue('v');
  await item.getByLabel('Speed').fill('1.5');
  await page.getByLabel('Only when I press the button').check();
  await page.getByText('Advanced').click();
  await page.getByLabel('Graphics memory').selectOption('Exact amount');
  await page.getByLabel('Graphics memory, in MB').fill('6000');
  await page.getByLabel('Graphics memory, in MB').blur();
  expect(await page.evaluate(() => JSON.parse(localStorage['speech-cascade']!))).toMatchObject({
    options: { 'browser-local': { rate: 1.5 } },
    listeningMode: 'push-to-talk',
    gpuMemoryMB: 6000,
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });
  test('fits without scrolling sideways', async ({ page }) => {
    const overflow = await page
      .locator('dialog')
      .evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
