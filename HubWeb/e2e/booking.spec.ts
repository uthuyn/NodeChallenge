import { createRequire } from 'node:module';
import { expect, type Page, test } from '@playwright/test';

const axePath = createRequire(import.meta.url).resolve('axe-core');

/** axe in a real browser, so colour contrast is checked too (jsdom cannot). */
async function a11y(page: Page) {
  await page.addScriptTag({ path: axePath });
  const violations = await page.evaluate(async () => {
    const result = await (window as unknown as { axe: typeof import('axe-core') }).axe.run(document);
    return result.violations.map((v) => `${v.id}: ${v.help}`);
  });
  expect(violations).toEqual([]);
}

async function pickFirst(page: Page, field: string, option?: RegExp) {
  await page.getByRole('combobox', { name: field }).click();
  const options = page.getByRole('option', option ? { name: option } : {});
  await options.first().click();
}

test('books an oil change in Berlin through the real API', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('combobox', { name: 'Dealership' })).toBeVisible();
  await a11y(page);

  await pickFirst(page, 'Dealership', /Berlin/);
  await pickFirst(page, 'Service', /^Oil change/);
  await pickFirst(page, 'Customer');
  await pickFirst(page, 'Vehicle');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a time' })).toBeFocused();

  // A day a week ahead or later (the seed's demo bookings sit on the next Tuesday morning); then the latest start
  // that is still free, so the test can run again without re-seeding.
  const days = page.locator('[data-slot=calendar] button[data-day]:not([disabled])');
  await days.nth(Math.min(6, (await days.count()) - 1)).click();
  const slots = page.getByRole('group', { name: 'Start time' }).getByRole('button');
  const count = await slots.count();
  let previewed = false;
  for (let i = count - 1; i >= 0 && !previewed; i--) {
    await slots.nth(i).click();
    await page.getByRole('button', { name: 'Check availability' }).click();
    const outcome = await Promise.race([
      page
        .getByRole('heading', { name: 'Confirm your booking' })
        .waitFor()
        .then(() => 'ok' as const),
      page
        .getByRole('alert')
        .waitFor()
        .then(() => 'taken' as const),
    ]);
    previewed = outcome === 'ok';
  }
  expect(previewed).toBe(true);
  await a11y(page);

  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('heading', { name: 'Booking confirmed' })).toBeVisible();
  await expect(page.getByText('Booking reference')).toBeVisible();
  await expect(page.getByText(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)).toBeVisible(); // D-46
  await a11y(page);
});
