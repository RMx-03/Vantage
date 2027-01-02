import { expect, test, type Page } from '@playwright/test';
import { mockAuth } from './authMocks';

const SIZES = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
  { width: 360, height: 740 },
];
const STEPS = ['prices', 'figures', 'ai-reading', 'checks', 'lost-price', 'receipt'];

const open = async (page: Page) => {
  await page.route('**/api/v1/auth/refresh', (route) => route.fulfill({ status: 401, body: '{}' }));
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
};
/** Goes to a step and waits for the glide to end: a button that is still moving can miss its click. */
const goTo = async (page: Page, step: string) => {
  const link = page.getByRole('list', { name: 'Steps' }).getByRole('link', { name: step });
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'step');
  let last = -1;
  await expect
    .poll(async () => {
      const before = last;
      last = await page.evaluate(() => window.scrollY);
      return last === before;
    })
    .toBe(true);
};
const report = (page: Page) => page.getByRole('group', { name: 'Example report' });

/** Text in the scene on show that runs past the scene or past its own box. */
const cutOff = (page: Page) =>
  report(page)
    .locator('[data-scene]:not([inert])')
    .evaluate((scene) => {
      const edge = scene.getBoundingClientRect();
      return [...scene.querySelectorAll('p, b, span, strong, dt, dd, time')]
        .filter((el) => el.textContent?.trim() && !el.closest('.sr-only, [aria-hidden=true]'))
        .filter((el) => {
          const box = el.getBoundingClientRect();
          const clipped = getComputedStyle(el).display !== 'inline' && el.scrollWidth > el.clientWidth + 1;
          return clipped || box.right > edge.right + 1 || box.bottom > edge.bottom + 1;
        })
        .map((el) => el.textContent);
    });

for (const size of SIZES) {
  test.describe(`landing page at ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size });

    if (size.width >= 1024) {
      test('shows the headline and the whole report on the first screen', async ({ page }) => {
        await open(page);
        await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole('main').getByRole('link', { name: 'Create account' }).first()).toBeInViewport({ ratio: 1 });
        await expect(report(page)).toBeInViewport({ ratio: 1 });
        await expect.poll(() => cutOff(page)).toEqual([]);
      });
    }

    test('scrolls by wheel and keyboard, and never sideways', async ({ page }) => {
      await open(page);
      await page.mouse.move(size.width / 2, size.height / 2);
      await page.mouse.wheel(0, 500);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
      await page.keyboard.press('End');
      await expect(page.getByRole('contentinfo')).toBeInViewport();
      await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toHaveCSS('white-space', 'nowrap');
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(extra).toBe(0);
    });

    test('keeps the report in view and changes it at every step', async ({ page }) => {
      await open(page);
      const links = page.getByRole('list', { name: 'Steps' }).getByRole('link');
      await expect(report(page).getByText(/an invented company/i).filter({ visible: true })).toHaveCount(1);
      const scenes = ['67.48', '20 days', 'Coverage centred', 'Must stay under 40%', 'Dec 18 never arrived', 'Content hash'];
      for (const [i, id] of STEPS.entries()) {
        await links.nth(i).click();
        await expect(links.nth(i)).toHaveAttribute('aria-current', 'step');
        await expect(page.locator(`#${id}`).getByRole('heading')).toBeInViewport({ ratio: 1 });
        await expect(report(page).getByText(scenes[i]).first()).toBeInViewport();
        await expect.poll(() => cutOff(page), `text cut off at "${id}"`).toEqual([]);
        // The line ends in the ticker, which shows only once the scroll has drawn all of it.
        if (id === 'prices') await expect(report(page).getByText('HLDN').last().locator('..')).toHaveCSS('opacity', '1');
      }
    });

    test('shows what each broken input does', async ({ page }) => {
      await open(page);
      await goTo(page, 'A lost price');
      await expect(report(page).getByText('insufficient data')).toBeVisible();
      for (const [name, status, volatility] of [
        ['Fall 11% in a day', 'review', '47.96%'],
        ['Cut the news', 'review', '21.58%'],
        ['Cut the AI', 'review', '21.58%'],
        ['As it arrived', 'informational', '21.58%'],
        ['Lose one price', 'insufficient data', 'Unavailable'],
      ]) {
        await page.getByRole('button', { name }).click();
        await expect(report(page).getByText(status, { exact: true })).toBeInViewport();
        await expect(
          report(page).locator('dl', { hasText: 'Deepest fall' }).locator('div', { hasText: 'Volatility' }),
        ).toContainText(volatility);
        await expect.poll(() => cutOff(page), `text cut off with "${name}"`).toEqual([]);
      }
    });
  });
}

test('a phone held sideways scrolls the report away, so the steps can be read', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page);
  await page.locator('#checks').scrollIntoViewIfNeeded();
  await expect(page.locator('#checks').getByRole('heading')).toBeInViewport({ ratio: 1 });
  await expect(report(page)).not.toBeInViewport();
});

test('with reduced motion the line is drawn from the start and changes are immediate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await goTo(page, 'A lost price');
  await page.getByRole('button', { name: 'Fall 11% in a day' }).click();
  await expect(report(page).getByText('47.96%')).toBeVisible({ timeout: 300 });
});

test('Create account leads to the sign-up form, and back', async ({ page }) => {
  await open(page);
  await page.getByRole('banner').getByRole('link', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/auth$/);
  await expect(page.getByRole('button', { name: 'Create Account', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Return to overview' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('research you can check');
});

test('someone signed in is offered the app', async ({ page }) => {
  await mockAuth(page);
  await page.goto('/');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Open Vantage' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create account' })).toHaveCount(0);
});
