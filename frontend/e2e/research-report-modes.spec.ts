import { test, expect, type Locator, type Page } from '@playwright/test';
import { succeeded } from '../src/test/experimentFixtures';
import { msReviewRunV3, msftInformationalRunV3 } from '../src/test/fixtures';
import type { ResearchRun } from '../src/types/research';
import { msftPriceWindowFixture, priceWindowFixture } from '../src/test/priceBars';
import { toSymbols } from '../src/test/symbols';
import { mockAuth } from './authMocks';

// Runs only in the `report-modes` project: a dev server on :5174 with the flag on.

/** A place in the sidebar, or in the phone's bottom bar. */
const section = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });
/** A step back in the path at the top of the page. */
const pathLink = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name });

/** The symbols these runs (newest first) give. Installed after the run routes, whose pattern also matches it. */
const mockSymbols = (page: Page, runs: ResearchRun[]) =>
  page.route('**/api/v1/research-runs/symbols', (route) => route.fulfill({ json: toSymbols(runs) }));

async function installMocks(page: Page) {
  await mockAuth(page);

  const running = { ...msReviewRunV3, workflow_status: 'running', research_status: null, summary: null };
  let finished = false;

  // The created run reads as running until the test has seen it running (a cold dev server can
  // take seconds to build the report chunk); the other run is finished already.
  await page.route('**/api/v1/research-runs/*', async (route) => {
    const run = route.request().url().includes(msftInformationalRunV3.run_id) ? msftInformationalRunV3 : msReviewRunV3;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(run === msReviewRunV3 && !finished ? running : run),
    });
  });

  // The MS run has its stored window; the MSFT run has none, like a pre-snapshot run.
  await page.route('**/api/v1/research-runs/*/price-window', async (route) => {
    await route.fulfill(
      route.request().url().includes(msReviewRunV3.run_id)
        ? { status: 200, contentType: 'application/json', body: JSON.stringify(priceWindowFixture) }
        : {
            status: 404,
            contentType: 'application/json',
            body: JSON.stringify({
              detail: { code: 'PRICE_WINDOW_UNAVAILABLE', message: 'No price window.', retryable: false },
            }),
          },
    );
  });

  await page.route('**/api/v1/research-runs*', async (route) => {
    await route.fulfill(
      route.request().method() === 'POST'
        ? { status: 202, contentType: 'application/json', body: JSON.stringify(running) }
        : {
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ items: [msReviewRunV3, msftInformationalRunV3], next_cursor: null }),
          },
    );
  });
  await mockSymbols(page, [msReviewRunV3, msftInformationalRunV3]);
  return { finish: () => (finished = true) };
}

/** The page's own copy, with every string that came from the API removed (headlines may use any word). */
async function uiCopy(page: Page, run: object): Promise<string> {
  const strings = (v: unknown): string[] =>
    typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
  let text = await page.locator('main').innerText();
  for (const s of strings(run).filter((x) => x.length > 2).sort((a, b) => b.length - a.length)) {
    text = text.replaceAll(s, ' ');
  }
  return text;
}

const SEV_WARN = 'rgb(226, 184, 92)'; // --color-sev-warn #e2b85c
const OUTLINE = 'rgb(118, 117, 117)'; // --color-outline #767575

test.describe('Research report, mode D (report-modes flag on, route-mocked)', () => {
  // Below 1280 × 700 the report stacks whatever the saved mode.
  test.use({ viewport: { width: 1024, height: 768 } });

  test('creates, inspects, reopens and opens the receipt of a run', async ({ page }) => {
    const created = await installMocks(page);
    await page.goto('/app');

    // No run open: the user's own symbols.
    await expect(page.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeVisible();
    await page.getByLabel('Ticker or company').fill('MS');
    await page.getByLabel('Ticker or company').press('Enter');

    // The first wait may include the dev server building the lazy report chunk.
    await expect(page.getByText('Running research analysis for MS…')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/app\/research\/[0-9a-f-]+/i);
    // The search bar never unmounts, so it keeps the focus; one status speaks.
    await expect(page.getByLabel('Ticker or company')).toBeFocused();
    await expect(page.getByRole('status')).toHaveCount(1);
    created.finish();

    // Inspect: the stacked panels under the header strip.
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible();
    for (const name of ['Why this result?', 'Metrics', 'AI interpretation', 'Sources']) {
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    }

    // The price chart: Relative first, Price draws the run's max drawdown.
    const chart = page.getByRole('region', { name: 'Price · 21 sessions' });
    await expect(chart.locator('path[data-series="MS"]')).toBeVisible();
    await expect(chart.locator('path[data-series="SPY"]')).toBeVisible();
    await expect(chart.locator('path[data-series="XLF"]')).toBeVisible();
    const price = chart.getByRole('button', { name: 'Price', exact: true });
    await price.click();
    await expect(price).toHaveAttribute('aria-pressed', 'true');
    await expect(chart.getByRole('button', { name: 'Relative' })).toHaveAttribute('aria-pressed', 'false');
    await expect(chart.locator('[data-series="max-drawdown"]')).toBeVisible();
    await expect(chart.getByText('Max drawdown −14.59%')).toBeVisible();
    await chart.getByRole('button', { name: 'Relative' }).click();
    await expect(chart.locator('[data-series="max-drawdown"]')).toHaveCount(0);

    const metrics = page.getByRole('region', { name: 'Metrics' });
    await expect(metrics.getByText('20-session return', { exact: true })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Data quality' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your symbols' })).toHaveCount(0);
    await expect(page.getByRole('tablist')).toHaveCount(0);
    expect((await measureFit(page)).headline, 'headline cells').toEqual([]);

    // D scrolls inside `main`, never the document.
    const scroll = await page.evaluate(() => {
      const main = document.querySelector('main')!;
      return {
        page: document.scrollingElement!.scrollHeight - window.innerHeight,
        main: main.scrollHeight - main.clientHeight,
      };
    });
    expect(scroll.page).toBeLessThanOrEqual(0);
    expect(scroll.main).toBeGreaterThan(0);

    // A reason marks its metric row; severity colour wins over the outline colour in a real browser.
    const why = page.getByRole('region', { name: 'Why this result?' });
    const reasonButton = why.getByRole('button', { name: /ELEVATED_VOLATILITY/ });
    const row = metrics.getByRole('button', { name: /20-session annualized volatility/ });
    await expect(row).toHaveAttribute('aria-pressed', 'false');
    await reasonButton.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');

    const card = why.locator('li').filter({ has: page.getByRole('button', { name: /ELEVATED_VOLATILITY/ }) });
    await expect(card).toHaveCSS('border-left-color', SEV_WARN);
    // Only the left rule takes the severity colour; the selected card keeps its outline elsewhere.
    await expect(card).toHaveCSS('border-top-color', OUTLINE);
    await expect(row.locator('xpath=ancestor::td[1]')).toHaveCSS('border-left-color', SEV_WARN);

    // Cited evidence marks its source.
    const cited = msReviewRunV3.interpretation!.evidence_ids[0];
    await page.getByRole('region', { name: 'AI interpretation' }).getByRole('button').first().click();
    await expect(page.locator(`[data-evidence-id="${cited}"]`)).toHaveAttribute('aria-current', 'true');

    // Research-only copy.
    expect(await uiCopy(page, msReviewRunV3)).not.toMatch(/\b(buy|sell|approved|rejected|recommend\w*)\b|confidence/i);

    // Receipt.
    await page.getByRole('button', { name: /Receipt/ }).click();
    const receipt = page.getByRole('dialog', { name: 'Run receipt' });
    await expect(receipt.getByRole('heading', { name: 'Snapshot provenance' })).toBeVisible();
    await expect(receipt.getByRole('heading', { name: 'Run details' })).toBeVisible();
    await receipt.getByRole('button', { name: 'Close run receipt' }).click();
    await expect(receipt).toHaveCount(0);

    // Reopen another run from History: the historical marker is kept.
    await page.getByRole('button', { name: 'View History' }).click();
    await page.getByRole('link', { name: /MSFT/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'MSFT', exact: true })).toBeVisible();
    await expect(page.getByText('Historical run result')).toBeVisible();
    await expect(page.getByText(/Original as of/)).toBeVisible();
    // No stored window: the chart says so, and every other panel is still there.
    await expect(page.getByRole('region', { name: 'Price' }).getByText('No price data was saved for this run.')).toBeVisible();
    for (const name of ['Why this result?', 'Metrics', 'AI interpretation', 'Sources']) {
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    }
    expect(await uiCopy(page, msftInformationalRunV3)).not.toMatch(
      /\b(buy|sell|approved|rejected|recommend\w*)\b|confidence/i,
    );
  });
});

/** Both fixture runs, always finished: the fit checks open a run directly. */
async function installFinishedRuns(page: Page) {
  await mockAuth(page);
  await page.route('**/api/v1/research-runs*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [msReviewRunV3, msftInformationalRunV3], next_cursor: null }),
    }),
  );
  await page.route('**/api/v1/research-runs/*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        route.request().url().includes(msftInformationalRunV3.run_id) ? msftInformationalRunV3 : msReviewRunV3,
      ),
    }),
  );
  // Each run's own stored window, so the fit is measured with the chart drawn.
  await page.route('**/api/v1/research-runs/*/price-window', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        route.request().url().includes(msftInformationalRunV3.run_id) ? msftPriceWindowFixture : priceWindowFixture,
      ),
    }),
  );
  await mockSymbols(page, [msReviewRunV3, msftInformationalRunV3]);
}

/**
 * Page and `main` overflow, every horizontal scroller under `main` that actually overflows, and
 * every header-strip headline cell whose content is wider than the cell (values must not touch).
 */
const measureFit = (page: Page) =>
  page.evaluate(async () => {
    // Until the icon font is here, an icon is as wide as its name.
    await document.fonts.ready;
    const main = document.querySelector('main')!;
    const headline = [...main.querySelectorAll('dl > div[title]')]
      .filter((c) => c.scrollWidth > c.clientWidth)
      .map((c) => `${c.getAttribute('title')} +${c.scrollWidth - c.clientWidth}px`);
    const horizontal = [...main.querySelectorAll('*')]
      .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1)
      .map((e) => {
        const panel = e.closest('section')?.querySelector('h2,[aria-selected=true]')?.textContent;
        return `${panel} ${e.getAttribute('role') ?? e.tagName} +${e.scrollWidth - e.clientWidth}px`;
      });
    return {
      page: document.scrollingElement!.scrollHeight - window.innerHeight,
      main: main.scrollHeight - main.clientHeight,
      horizontal,
      headline,
    };
  });

/**
 * The chart's date row is either inside the chart panel's visible body, or that body scrolls and
 * shows it once scrolled: never clipped. Returns the price lines' span (lowest to highest gridline).
 */
async function expectChartDatesReachable(chart: Locator, label: string) {
  // The chart redraws when its ResizeObserver reports the box; measure only once the drawn size matches it.
  await expect
    .poll(
      () =>
        chart
          .locator('svg[role="group"]')
          .evaluate((el) => Math.abs(el.getBoundingClientRect().height - el.parentElement!.clientHeight)),
      { message: `${label}: chart drawn to its box` },
    )
    .toBeLessThanOrEqual(1);
  const look = () =>
    chart.evaluate((el) => {
      const body = el.querySelector<HTMLElement>('div[role="group"][tabindex="0"]')!;
      const date = el.querySelector('svg text[text-anchor="start"]')!.getBoundingClientRect();
      const box = body.getBoundingClientRect();
      const grid = [...el.querySelectorAll('svg g > line')].map((l) => Number(l.getAttribute('y1')));
      return {
        scroll: body.scrollHeight - body.clientHeight,
        inside: date.top >= box.top && date.bottom <= box.bottom,
        priceSpan: Math.round(Math.max(...grid) - Math.min(...grid)),
      };
    });
  const first = await look();
  // A panel may scroll only because the chart sits at its 100 px floor, never because the chart kept a taller size.
  if (first.scroll > 0) {
    const svgHeight = await chart.locator('svg[role="group"]').evaluate((el) => el.getBoundingClientRect().height);
    expect(svgHeight, `${label}: a scrolling chart panel holds the chart at its floor`).toBeLessThanOrEqual(101);
  }
  if (!first.inside) {
    expect(first.scroll, `${label}: a clipped date row must scroll into view`).toBeGreaterThan(0);
    await chart.evaluate((el) => {
      const body = el.querySelector<HTMLElement>('div[role="group"][tabindex="0"]')!;
      body.scrollTop = body.scrollHeight;
    });
    expect((await look()).inside, `${label}: date row after scrolling`).toBe(true);
    await chart.evaluate((el) => (el.querySelector<HTMLElement>('div[role="group"][tabindex="0"]')!.scrollTop = 0));
  }
  return first;
}

test.describe('Research report, mode A (fits one screen)', () => {
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [1280, 700],
  ]) {
    for (const [state, run] of [
      ['review', msReviewRunV3],
      ['informational', msftInformationalRunV3],
    ] as const) {
      test(`${run.symbol} ${state} fits ${width} × ${height} with no overflow in any tab`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await installFinishedRuns(page);
        await page.goto(`/app/research/${run.run_id}`);

        // The first visit may wait for the dev server to build the lazy report chunk.
        await expect(page.getByRole('heading', { level: 1, name: run.symbol, exact: true })).toBeVisible({
          timeout: 15_000,
        });
        await expect(page.getByRole('region', { name: 'Why this result?' })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Metrics' })).toBeVisible();
        const chart = page.getByRole('region', { name: 'Price · 21 sessions' });
        await expect(chart.locator(`path[data-series="${run.symbol}"]`)).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const panels = await page.evaluate(() =>
          ['Price · 21 sessions', 'Why this result?'].map((name) => {
            const h2 = [...document.querySelectorAll('h2')].find((h) => h.textContent === name)!;
            return `${name} ${Math.round(h2.closest('section')!.getBoundingClientRect().height)}px`;
          }),
        );
        const dates = await expectChartDatesReachable(chart, `A ${width}×${height}`);
        const svg = await chart.locator('svg[role="group"]').boundingBox();
        info.annotations.push({
          type: 'chart',
          description: `svg ${svg?.width}×${svg?.height}; price lines ${dates.priceSpan}px; body scroll ${dates.scroll}px; ${panels.join('; ')}`,
        });

        for (const name of ['AI', `Sources ${run.sources.length}`]) {
          const tab = page.getByRole('tab', { name, exact: true });
          await tab.click();
          await expect(tab).toHaveAttribute('aria-selected', 'true');
          const fit = await measureFit(page);
          info.annotations.push({ type: 'fit', description: `${name}: ${JSON.stringify(fit)}` });
          expect(fit.page, `${name}: page scroll`).toBeLessThanOrEqual(0);
          expect(fit.main, `${name}: main scroll`).toBeLessThanOrEqual(0);
          expect(fit.horizontal, `${name}: horizontal overflow`).toEqual([]);
          expect(fit.headline, `${name}: headline cells`).toEqual([]);
        }

        await page.getByRole('tab', { name: 'AI', exact: true }).click();
        await page.screenshot({ path: info.outputPath(`A-${state}-${width}x${height}.png`) });
      });
    }
  }

  test('the chart shrinks with the window as well as growing', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFinishedRuns(page);
    await page.goto(`/app/research/${msReviewRunV3.run_id}`);
    const chart = page.getByRole('region', { name: 'Price · 21 sessions' });
    await expect(chart.locator(`path[data-series="${msReviewRunV3.symbol}"]`)).toBeVisible({ timeout: 15_000 });
    const svgHeight = () => chart.locator('svg[role="group"]').evaluate((el) => el.getBoundingClientRect().height);
    await expectChartDatesReachable(chart, 'A 1440×900');
    const tall = await svgHeight();

    await page.setViewportSize({ width: 1440, height: 700 });
    await expect.poll(svgHeight, { message: 'chart height after the window shrinks' }).toBeLessThan(tall - 50);
    await expectChartDatesReachable(chart, 'A 1440×700');
  });
});

const MODES = {
  B: { name: 'Quadrants', tabs: ['Why this result?', 'AI'] },
  C: { name: 'Snapshot sheet', tabs: ['Why', 'AI', 'Sources'] },
} as const;

for (const [mode, { name: modeName, tabs }] of Object.entries(MODES)) {
  test.describe(`Research report, mode ${mode} (${modeName}, fits one screen)`, () => {
    for (const [width, height] of [
      [1440, 900],
      [1280, 800],
      [1280, 700],
    ]) {
      for (const [state, run] of [
        ['review', msReviewRunV3],
        ['informational', msftInformationalRunV3],
      ] as const) {
        test(`${run.symbol} ${state} fits ${width} × ${height} with no overflow in any tab`, async ({ page }, info) => {
          await page.setViewportSize({ width, height });
          await page.addInitScript(
            (m) => localStorage.setItem('vantage:display', JSON.stringify({ direction: 'greenred', mode: m })),
            mode,
          );
          await installFinishedRuns(page);
          await page.goto(`/app/research/${run.run_id}`);

          await expect(page.getByRole('heading', { level: 1, name: run.symbol, exact: true })).toBeVisible({
            timeout: 15_000,
          });
          await expect(page.getByRole('button', { name: modeName, exact: true })).toHaveAttribute('aria-pressed', 'true');
          const chart = page.getByRole('region', { name: 'Price · 21 sessions' });
          await expect(chart.locator(`path[data-series="${run.symbol}"]`)).toBeVisible();
          await page.evaluate(() => document.fonts.ready);
          const dates = await expectChartDatesReachable(chart, `${mode} ${width}×${height}`);
          const svg = await chart.locator('svg[role="group"]').boundingBox();
          info.annotations.push({
            type: 'chart',
            description: `svg ${svg?.width}×${svg?.height}; price lines ${dates.priceSpan}px; body scroll ${dates.scroll}px`,
          });

          // A narrow label truncates its text, never the severity icon beside it.
          if (run === msReviewRunV3 && width === 1280 && height === 800) {
            const cell =
              mode === 'B'
                ? page.getByRole('region', { name: 'Metrics' }).locator('td').filter({ hasText: '20-session annualized volatility' })
                : page.locator('[data-metric-key="annualized_volatility_20"]');
            const icon = await cell.locator('.material-symbols-outlined', { hasText: 'warning' }).boundingBox();
            const box = (await cell.boundingBox())!;
            expect(icon, 'severity icon').not.toBeNull();
            expect(icon!.x).toBeGreaterThanOrEqual(box.x);
            expect(icon!.x + icon!.width, 'severity icon inside its cell').toBeLessThanOrEqual(box.x + box.width);
          }

          if (mode === 'B') {
            await expect(page.getByRole('region', { name: 'Metrics' }).getByRole('table')).toHaveCount(2);
            await expect(page.getByRole('region', { name: 'Sources' })).toBeVisible();
          } else {
            await expect(page.getByRole('region', { name: 'Metrics snapshot' })).toBeVisible();
          }

          for (const tabName of tabs.map((t) => (t === 'Sources' ? `Sources ${run.sources.length}` : t))) {
            const tab = page.getByRole('tab', { name: tabName, exact: true });
            await tab.click();
            await expect(tab).toHaveAttribute('aria-selected', 'true');
            const fit = await measureFit(page);
            info.annotations.push({ type: 'fit', description: `${tabName}: ${JSON.stringify(fit)}` });
            expect(fit.page, `${tabName}: page scroll`).toBeLessThanOrEqual(0);
            expect(fit.main, `${tabName}: main scroll`).toBeLessThanOrEqual(0);
            expect(fit.horizontal, `${tabName}: horizontal overflow`).toEqual([]);
            expect(fit.headline, `${tabName}: headline cells`).toEqual([]);
          }

          await page.getByRole('tab', { name: tabs[0], exact: true }).click();
          await page.screenshot({ path: info.outputPath(`${mode}-${state}-${width}x${height}.png`) });
        });
      }
    }
  });
}

test('Snapshot sheet: fewer, wider columns on a narrow window, so names are not cut', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('vantage:display', JSON.stringify({ direction: 'greenred', mode: 'C' })),
  );
  await installFinishedRuns(page);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto(`/app/research/${msReviewRunV3.run_id}`);
  const cells = page.locator('[data-metric-key]');
  await expect(cells).toHaveCount(msReviewRunV3.metrics.length, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const sheet = () =>
    cells.evaluateAll((all) => ({
      columns: new Set(all.map((c) => Math.round(c.getBoundingClientRect().left))).size,
      cut: all.filter((c) => [...c.querySelectorAll('.truncate')].some((t) => t.scrollWidth > t.clientWidth)).length,
    }));
  // The one name still cut is 284 px long ("Largest adjusted-close gap vs the cross-check source").
  for (const [width, columns] of [
    [2200, 6],
    [1920, 5],
    [1440, 4],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(sheet, `${width} px`).toEqual({ columns, cut: 1 });
  }
  // A short window keeps six columns: more rows would push the chart out of view.
  await page.setViewportSize({ width: 1440, height: 700 });
  await expect.poll(async () => (await sheet()).columns).toBe(6);
});

test.describe('Research report, header mode buttons', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('switch the mode for the session by mouse and keyboard, keeping the selection', async ({ page }) => {
    await installFinishedRuns(page);
    await page.goto(`/app/research/${msReviewRunV3.run_id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible({ timeout: 15_000 });

    const modes = page.getByRole('group', { name: 'Report mode' });
    const pressed = modes.getByRole('button', { pressed: true });
    await expect(pressed).toHaveAccessibleName('Workstation');

    // Select a reason in A; its metric row stays marked in every mode.
    await page
      .getByRole('region', { name: 'Why this result?' })
      .getByRole('button', { name: /ELEVATED_VOLATILITY/ })
      .click();
    const flagged = page.getByRole('button', { name: /20-session annualized volatility/ });
    await expect(flagged).toHaveAttribute('aria-pressed', 'true');

    await modes.getByRole('button', { name: 'Quadrants' }).click();
    await expect(pressed).toHaveAccessibleName('Quadrants');
    await expect(page.getByRole('tablist', { name: 'Reasons and interpretation' })).toBeVisible();
    await expect(flagged).toHaveAttribute('aria-pressed', 'true');

    // Evidence chosen from the AI tab marks its item in the Sources quadrant; the AI tab stays open.
    await page.getByRole('tab', { name: 'AI', exact: true }).click();
    const cited = msReviewRunV3.interpretation!.evidence_ids[0];
    await page.getByRole('tabpanel').getByRole('button').first().click();
    await expect(page.getByRole('region', { name: 'Sources' }).locator(`[data-evidence-id="${cited}"]`)).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(page.getByRole('tab', { name: 'AI', exact: true })).toHaveAttribute('aria-selected', 'true');

    await modes.getByRole('button', { name: 'Snapshot sheet' }).focus();
    await page.keyboard.press('Enter');
    await expect(pressed).toHaveAccessibleName('Snapshot sheet');
    await expect(page.getByRole('region', { name: 'Metrics snapshot' })).toBeVisible();
    await expect(flagged).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: `Sources ${msReviewRunV3.sources.length}` }).click();
    await expect(page.locator(`[data-evidence-id="${cited}"]`)).toHaveAttribute('aria-current', 'true');

    await modes.getByRole('button', { name: 'Stacked' }).click();
    await expect(pressed).toHaveAccessibleName('Stacked');
    await expect(page.getByRole('region', { name: 'AI interpretation' })).toBeVisible();
    await expect(flagged).toHaveAttribute('aria-pressed', 'true');

    // The session choice is never saved.
    expect(await page.evaluate(() => localStorage.getItem('vantage:display'))).toBeNull();

    // Below 1280 × 700 every mode stacks, and the buttons say why they are off.
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.getByText('Stacked below 1280 × 700')).toBeVisible();
    await expect(modes.getByRole('button', { name: 'Quadrants' })).toBeDisabled();
  });
});

test.describe('Settings (report-modes flag on)', () => {
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [390, 844],
  ]) {
    test(`${width} × ${height}: one page, with the password form open and the history over it`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await installFinishedRuns(page);
      // An address from when Settings had tabs.
      await page.goto('/app/settings/runs');
      await expect(page).toHaveURL(/\/app\/settings$/, { timeout: 15_000 });
      await page.getByRole('button', { name: 'Change your password' }).click();
      await expect(page.getByLabel('Current password')).toBeFocused();
      const fit = await measureFit(page);
      expect(fit.horizontal, 'nothing scrolls sideways').toEqual([]);
      if (width > 1000) expect(fit.main, 'the page does not scroll').toBeLessThanOrEqual(0);
      await info.attach('settings', { body: await page.screenshot(), contentType: 'image/png' });

      // The history opens here; a run takes its place, and Back returns to Settings without it.
      await page.getByRole('button', { name: 'Open research history' }).click();
      const history = page.getByRole('dialog', { name: 'Research History' });
      await history.getByRole('link', { name: /^MSFT/ }).first().click();
      await expect(page.getByRole('heading', { level: 1, name: 'MSFT', exact: true })).toBeVisible({ timeout: 15_000 });
      await page.goBack();
      await expect(page).toHaveURL(/\/app\/settings$/);
      await expect(page.getByRole('region', { name: 'Account' })).toBeVisible();
      await expect(history).toHaveCount(0);
    });
  }
});

test.describe('Settings › Display (report-modes flag on)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('saves the direction colours and the default mode across a reload', async ({ page }, info) => {
    await installFinishedRuns(page);
    await page.goto('/app/settings');
    await expect(page.getByRole('heading', { name: 'Display', exact: true })).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-dir');
    await page.screenshot({ path: info.outputPath('display-greenred.png'), fullPage: true });

    // The radios are visually hidden; their cards are the labels.
    await page.getByText('Blue / orange', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-dir', 'blueorange');
    await page.getByText('Stacked', { exact: true }).click();

    await page.reload();
    await expect(page.getByRole('radio', { name: 'Blue / orange' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Stacked' })).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-dir', 'blueorange');
    // Each preview keeps its own colours, whatever <html> uses.
    const up = (dir: string) => page.locator(`span[data-dir="${dir}"] .text-pos`);
    await expect(up('greenred')).toHaveCSS('color', 'rgb(95, 199, 154)'); // #5fc79a
    await expect(up('blueorange')).toHaveCSS('color', 'rgb(122, 179, 255)'); // #7ab3ff
    await page.screenshot({ path: info.outputPath('display-blueorange.png'), fullPage: true });

    // The saved default mode: the report opens stacked although the screen fits A.
    await page.goto(`/app/research/${msReviewRunV3.run_id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible({ timeout: 15_000 });
    for (const name of ['Why this result?', 'Metrics', 'AI interpretation', 'Sources']) {
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    }
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-dir', 'blueorange');
  });
});

test.describe('Research report, in-app navigation (report-modes flag on)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('keeps the open run and the session mode across a new run, Back and the sidebar', async ({
    page,
  }) => {
    await installFinishedRuns(page);
    // Creating MSFT waits until the test releases it, so its progress can be seen.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/v1/research-runs', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await gate;
      await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify(msftInformationalRunV3) });
    });

    await page.goto(`/app/research/${msReviewRunV3.run_id}`);
    const msUrl = page.url();
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible({ timeout: 15_000 });
    const modes = page.getByRole('group', { name: 'Report mode' });
    await modes.getByRole('button', { name: 'Quadrants' }).click();

    await page.getByLabel('Ticker or company').fill('MSFT');
    await page.getByRole('button', { name: /Run research/i }).click();
    await expect(page.getByText(/Running research analysis for MSFT/)).toBeVisible();

    release();
    await expect(page.getByRole('heading', { level: 1, name: 'MSFT', exact: true })).toBeVisible();
    await expect(modes.getByRole('button', { pressed: true })).toHaveAccessibleName('Quadrants');
    await expect(page.getByText(/Historical run result/i)).not.toBeVisible();

    // Back returns to the run open before the new one.
    await page.goBack();
    await expect(page).toHaveURL(msUrl);
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible();

    // Leaving through the sidebar and coming back reopens the run this tab last showed.
    await section(page, 'Settings').click();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await section(page, 'Research').click();
    await expect(page).toHaveURL(msUrl);
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible();
  });

  test('keeps the report view and the workbench draft across the sidebar and a reload', async ({ page }) => {
    await installFinishedRuns(page);
    await page.route('**/api/v1/experiments**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );

    await page.goto(`/app/research/${msReviewRunV3.run_id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('tab', { name: /^Sources/ }).click();
    await page.getByRole('button', { name: /^Cited/ }).click();
    const chartModes = page.getByRole('group', { name: 'Chart mode' });
    await chartModes.getByRole('button', { name: 'Price' }).click();
    await expect(page).toHaveURL(/\?tab=sources&filter=cited&chart=price$/);
    const viewUrl = page.url();

    const expectSameView = async () => {
      await expect(page).toHaveURL(viewUrl);
      await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('tab', { name: /^Sources/ })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('button', { name: /^Cited/ })).toHaveAttribute('aria-pressed', 'true');
      await expect(chartModes.getByRole('button', { name: 'Price' })).toHaveAttribute('aria-pressed', 'true');
    };

    // A half-filled Workbench form, then back to the research page through the sidebar.
    await section(page, 'Workbench').click();
    await page.getByRole('link', { name: 'New experiment' }).click();
    await page.getByLabel(/^Question/).fill('Half a question');
    await section(page, 'Research').click();
    await expectSameView();

    // The draft is still there on the way back to the Workbench.
    await section(page, 'Workbench').click();
    await page.getByRole('link', { name: 'Continue draft' }).click();
    await expect(page.getByLabel(/^Question/)).toHaveValue('Half a question');

    await page.goBack();
    await page.goBack();
    await expectSameView();
    await page.reload();
    await expectSameView();
  });
});

const symbols = (page: Page) => page.getByRole('region', { name: 'Your symbols' });
const companies = (page: Page) => page.getByRole('region', { name: 'US-listed companies' });

/** Rows of a list wholly inside both its own scroll box and the window. */
const rowsInView = (list: Locator) =>
  list.locator('tbody').evaluate((body) => {
    const table = body.parentElement!;
    const box = table.parentElement!.getBoundingClientRect();
    const top = table.querySelector('thead')!.getBoundingClientRect().bottom;
    const bottom = Math.min(box.bottom, window.innerHeight);
    return [...body.children].filter((row) => {
      const r = row.getBoundingClientRect();
      return r.top >= top - 1 && r.bottom <= bottom + 1;
    }).length;
  });

const heightOf = async (list: Locator) => (await list.boundingBox())!.height;

/** Researched symbols, by default more than half of the home page shows, and 300 companies. */
async function installFullHome(page: Page, symbolCount = 37) {
  await installFinishedRuns(page);
  await mockSymbols(
    page,
    Array.from({ length: symbolCount }, (_, i) => ({
      ...msftInformationalRunV3,
      symbol: i ? `SYM${i}` : 'MSFT',
      run_id: i ? `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}` : msftInformationalRunV3.run_id,
    })),
  );
  await page.route('**/api/v1/companies', (route) =>
    route.fulfill({
      json: {
        updated: '2026-12-24',
        companies: Array.from({ length: 300 }, (_, i) => [
          `T${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`,
          `Company ${i} With A Rather Long Registered Name Holdings Incorporated`,
          i % 2 ? 'NYSE' : 'Nasdaq',
          i % 3 ? 'National Commercial Banks' : 'Services-Computer Integrated Systems Design',
          i % 5 ? 'NY' : 'Ontario, Canada',
          [],
        ]),
      },
    }),
  );
}

test.describe('Company list on the research home (report-modes flag on)', () => {
  for (const [width, height] of [
    [1440, 900],
    [1280, 700],
    [1024, 768],
    [390, 844],
  ]) {
    test(`${width} × ${height}: both lists show on one screen and scroll on their own`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await installFullHome(page);
      await page.goto('/app/research');
      await expect(companies(page).getByRole('button', { name: 'TAA', exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(symbols(page).getByRole('link', { name: 'MSFT', exact: true })).toBeVisible();

      const fit = await measureFit(page);
      expect(fit.page, 'the page does not scroll').toBeLessThanOrEqual(0);
      expect(fit.main, 'main does not scroll').toBeLessThanOrEqual(0);
      expect(fit.horizontal, 'nothing scrolls sideways').toEqual([]);
      expect(Math.abs((await heightOf(symbols(page))) - (await heightOf(companies(page)))), 'the lists are the same height').toBeLessThanOrEqual(1);
      expect(await rowsInView(symbols(page)), 'symbols in view').toBeGreaterThanOrEqual(4);
      expect(await rowsInView(companies(page)), 'companies in view').toBeGreaterThanOrEqual(3);
      await expect(page.getByText(/Source: SEC/)).toBeInViewport({ ratio: 1 });
      await info.attach('home', { body: await page.screenshot(), contentType: 'image/png' });

      const bar = await page.getByLabel('Ticker or company').boundingBox();
      await companies(page).getByRole('row').nth(5).hover();
      await page.mouse.wheel(0, 900);
      await expect(companies(page).getByRole('button', { name: 'TAA', exact: true })).not.toBeInViewport();
      await expect(companies(page).getByRole('columnheader', { name: 'Ticker' })).toBeInViewport();
      await symbols(page).getByRole('row').nth(3).hover();
      await page.mouse.wheel(0, 5000);
      await expect(symbols(page).getByRole('link', { name: 'SYM36' })).toBeInViewport();
      await expect(symbols(page).getByRole('columnheader', { name: 'Symbol' })).toBeInViewport();
      expect(await page.getByLabel('Ticker or company').boundingBox()).toEqual(bar);
    });
  }

  test('a few symbols take only the room they need, and the companies get the rest', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFullHome(page, 3);
    await page.goto('/app/research');
    await expect(companies(page).getByRole('button', { name: 'TAA', exact: true })).toBeVisible({ timeout: 15_000 });
    expect(await rowsInView(symbols(page))).toBe(3);
    expect(await heightOf(symbols(page))).toBeLessThan((await heightOf(companies(page))) / 2);
    await expect(page.getByText(/Source: SEC/)).toBeInViewport({ ratio: 1 });
  });

  test('a run that cannot start leaves both lists readable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installFullHome(page);
    await page.route('**/api/v1/research-runs', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 503, json: { detail: { code: 'BUSY', message: 'Try later.', retryable: true } } })
        : route.fallback(),
    );
    await page.goto('/app/research');
    await expect(companies(page).getByRole('button', { name: 'TAA', exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByLabel('Ticker or company').fill('MS');
    await page.getByLabel('Ticker or company').press('Enter');
    await expect(page.getByText('Failed to complete research run')).toBeVisible();
    await page.getByText(/Source: SEC/).scrollIntoViewIfNeeded();
    await expect(page.getByText(/Source: SEC/)).toBeInViewport({ ratio: 1 });
    expect(await rowsInView(companies(page)), 'companies in view').toBeGreaterThanOrEqual(3);
  });

  test('a window too short for both lists scrolls to them', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 420 });
    await installFullHome(page);
    await page.goto('/app/research');
    await expect(companies(page).getByRole('button', { name: 'TAA', exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByText(/Source: SEC/).scrollIntoViewIfNeeded();
    await expect(page.getByText(/Source: SEC/)).toBeInViewport({ ratio: 1 });
    expect(await rowsInView(companies(page))).toBeGreaterThanOrEqual(3);
  });

  test('a company fills the search box without starting a run, and the list comes back as it was left', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFullHome(page);
    const posts: string[] = [];
    page.on('request', (r) => r.method() === 'POST' && r.url().includes('research-runs') && posts.push(r.url()));
    await page.goto('/app/research');
    const box = page.getByLabel('Ticker or company');
    await companies(page).getByRole('searchbox').fill('bank');
    await companies(page).getByRole('row').nth(3).hover();
    await page.mouse.wheel(0, 700);
    const scroller = companies(page).locator('table').locator('..');
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(700);

    const row = companies(page).getByRole('row', { name: /Company 40 / });
    await row.getByRole('cell').first().click();
    await expect(box).toHaveValue('TOB');
    await expect(box).toBeFocused();
    await expect(page).toHaveURL(/\/app\/research$/);
    expect(posts).toEqual([]);

    // The click may have scrolled its row into view first.
    const left = await scroller.evaluate((el) => el.scrollTop);
    expect(left).toBeGreaterThanOrEqual(700);
    await symbols(page).getByRole('link', { name: 'MSFT', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'MSFT', exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(companies(page)).toHaveCount(0);
    await page.goBack();
    await expect(companies(page).getByRole('searchbox')).toHaveValue('bank');
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(left);
  });

  test('a list that cannot load leaves the rest of the page working', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFullHome(page);
    await page.route('**/api/v1/companies', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"updated":"2026-12-24","compa' }));
    await page.goto('/app/research');
    await expect(companies(page).getByRole('alert')).toContainText('could not be loaded', { timeout: 15_000 });
    await expect(symbols(page).getByRole('link', { name: 'MSFT', exact: true })).toBeVisible();
    await page.unroute('**/api/v1/companies');
    await installFullHome(page);
    await companies(page).getByRole('button', { name: 'Try again' }).click();
    await expect(companies(page).getByRole('button', { name: 'TAA', exact: true })).toBeVisible();
  });
});

test.describe('Every symbol and the search box (report-modes flag on)', () => {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    test(`${width} × ${height}: either list expands over the other, and comes back as it was left`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await installFullHome(page);
      await page.goto('/app/research');
      const box = page.getByLabel('Ticker or company');
      const expand = (list: Locator) => list.getByRole('link', { name: /^Expand / });
      const fits = async () => {
        const fit = await measureFit(page);
        expect(fit.main, 'main does not scroll').toBeLessThanOrEqual(0);
        expect(fit.horizontal, 'nothing scrolls sideways').toEqual([]);
        expect(await box.boundingBox(), 'the search box does not move').toEqual(before);
      };
      await expect(companies(page).getByRole('button', { name: 'TAA', exact: true })).toBeVisible({ timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const before = await box.boundingBox();
      await symbols(page).getByRole('button', { name: 'Symbol' }).click();
      await companies(page).getByRole('row').nth(3).hover();
      await page.mouse.wheel(0, 700);
      const companyScroll = companies(page).locator('table').locator('..');
      await expect.poll(() => companyScroll.evaluate((el) => el.scrollTop)).toBe(700);

      await expand(symbols(page)).click();
      await expect(page).toHaveURL(/\/app\/research\/symbols$/);
      // The address changes a moment before the page does.
      await expect(companies(page).getByRole('table')).toHaveCount(0);
      await fits();
      expect(await rowsInView(symbols(page)), 'symbols in view').toBeGreaterThanOrEqual(10);
      await expect(expand(companies(page))).toBeInViewport({ ratio: 1 });

      const last = symbols(page).getByRole('link', { name: 'SYM9', exact: true });
      await last.scrollIntoViewIfNeeded();
      const symbolScroll = symbols(page).locator('table').locator('..');
      const top = await symbolScroll.evaluate((el) => el.scrollTop);
      expect(top).toBeGreaterThan(0);
      await last.click();
      await expect(page.getByRole('button', { name: 'Run again' })).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await expect(page).toHaveURL(/\/app\/research\/symbols$/);
      await expect.poll(() => symbolScroll.evaluate((el) => el.scrollTop)).toBe(top);

      await expand(companies(page)).click();
      await expect(page).toHaveURL(/\/app\/research\/companies$/);
      await expect(symbols(page).getByRole('table')).toHaveCount(0);
      await fits();
      expect(await rowsInView(companies(page)), 'companies in view').toBeGreaterThanOrEqual(10);
      await expect.poll(() => companyScroll.evaluate((el) => el.scrollTop)).toBe(700);
    });

    test(`${width} × ${height}: Back, the icon and a reload keep the size and the filter`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await installFullHome(page);
      await page.goto('/app/research');
      const expand = (list: Locator) => list.getByRole('link', { name: /^Expand / });
      const table = (list: Locator) => list.getByRole('table');
      await expect(table(symbols(page))).toBeVisible({ timeout: 15_000 });
      await expand(symbols(page)).click();
      await expect(table(companies(page))).toHaveCount(0);
      await expand(companies(page)).click();
      await expect(table(symbols(page))).toHaveCount(0);
      await page.reload();
      await expect(table(companies(page))).toBeVisible({ timeout: 15_000 });
      await expect(table(symbols(page))).toHaveCount(0);

      // One step from either list to both.
      await page.goBack();
      await expect(page).toHaveURL(/\/app\/research$/);
      await expect(table(symbols(page))).toBeVisible();
      await expect(table(companies(page))).toBeVisible();
      await expand(symbols(page)).click();
      await expect(table(companies(page))).toHaveCount(0);
      await symbols(page).getByRole('searchbox').fill('sym3');
      await page.getByRole('link', { name: 'Show both lists' }).click();
      await expect(page).toHaveURL(/\/app\/research$/);
      await expect(table(companies(page))).toBeVisible();
      await expect(symbols(page).getByRole('row')).toHaveCount(9);
      // A filter in use stays in sight, on a phone too.
      await expect(symbols(page).getByRole('searchbox')).toHaveValue('sym3');
      await expect(symbols(page).getByRole('searchbox')).toBeVisible();
    });

    test(`${width} × ${height}: the search box finds a company and a saved run`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await installFullHome(page);
      const posts: string[] = [];
      page.on('request', (r) => r.method() === 'POST' && r.url().includes('research-runs') && posts.push(r.url()));
      await page.goto('/app/research');
      await expect(companies(page).getByRole('button', { name: 'TAA', exact: true })).toBeVisible({ timeout: 15_000 });
      await page.keyboard.press('/');
      const box = page.getByLabel('Ticker or company');
      await expect(box).toBeFocused();

      await page.keyboard.type('company 4');
      const list = page.getByRole('listbox', { name: 'Suggestions' });
      await expect(list.getByRole('option')).toHaveCount(5);
      // On top of everything it covers, and inside the window.
      for (const option of await list.getByRole('option').all()) await option.click({ trial: true });
      const edge = (await list.boundingBox())!;
      expect(edge.x).toBeGreaterThanOrEqual(0);
      expect(edge.x + edge.width).toBeLessThanOrEqual(width);
      await page.keyboard.press('Enter');
      await expect(box).toHaveValue('TEA');
      await expect(list).toHaveCount(0);

      await box.fill('msf');
      await list.getByRole('option', { name: /MSFT/ }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'MSFT', exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(box).toHaveValue('');
      await page.getByRole('button', { name: 'Run again' }).click();
      await expect(box).toHaveValue('MSFT');
      await expect(box).toBeFocused();
      expect(posts).toEqual([]);
    });
  }
});

test.describe('Research home (report-modes flag on)', () => {
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [390, 844],
  ]) {
    test(`${width} × ${height}: the search box does not move from the symbols to a report`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const created = await installMocks(page);
      await page.goto('/app/research');
      const symbol = page.getByLabel('Ticker or company');
      await expect(page.getByRole('link', { name: 'MSFT', exact: true })).toBeVisible({ timeout: 15_000 });
      // The table itself fits: no sideways scrolling, even on a phone.
      expect(
        await symbols(page).getByRole('table').evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth),
      ).toBeLessThanOrEqual(0);

      // The label beside the box narrows when its web font arrives, which moves the box.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const home = await symbol.boundingBox();
      await symbol.fill('MS');
      await symbol.press('Enter');
      await expect(page.getByText('Running research analysis for MS…')).toBeVisible({ timeout: 15_000 });
      expect(await symbol.boundingBox(), 'while running').toEqual(home);
      created.finish();
      await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Metrics' }).first()).toBeVisible();
      expect(await symbol.boundingBox(), 'with the report').toEqual(home);
      await expect(symbol).toBeFocused();
    });
  }

  test('a row opens that symbol’s saved run, and Back returns to the symbols', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFinishedRuns(page);
    await page.goto('/app/research');
    await symbols(page).getByRole('row', { name: /MSFT/ }).getByRole('cell').last().click();
    await expect(page).toHaveURL(new RegExp(msftInformationalRunV3.run_id));
    await expect(page.getByRole('heading', { level: 1, name: 'MSFT', exact: true })).toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeVisible();
  });
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  test(`${width} × ${height}: the path, Back and New stay put on every page`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installFinishedRuns(page);
    const experiment = {
      id: 'e1',
      status: 'succeeded',
      research_status: 'informational',
      created_at: '2026-11-21T10:00:00Z',
      question: 'How did an equal-weight hold of thirty large companies do through the last five years, costs included?',
      template: 'buy_and_hold',
      symbols: ['AAPL', 'MSFT'],
      start: '2020-01-02',
      end: null,
    };
    await page.route('**/api/v1/experiments**', (route) =>
      route.fulfill({ json: Array.from({ length: 25 }, (_, i) => ({ ...experiment, id: `e${i}` })) }),
    );
    const path = page.getByRole('navigation', { name: 'Breadcrumb' });
    // Below a top page, the row starts with Back.
    const back = page.getByRole('button', { name: 'Back', exact: true });
    const at = async () => {
      const box = (await path.boundingBox())!;
      const start = (await back.isVisible()) ? (await back.boundingBox())!.x : box.x;
      return [start, box.y, box.height];
    };

    /** The right edge and top of the section's New button. */
    const newAt = async (name: string) => {
      const link = page.getByRole('link', { name });
      await expect(link).toBeInViewport({ ratio: 1 });
      const box = (await link.boundingBox())!;
      return [Math.round(box.x + box.width), box.y, box.height];
    };

    await page.goto('/app/research');
    await expect(path).toHaveText('Research', { timeout: 15_000 });
    const home = await at();
    const start = await newAt('New research');
    await page.getByRole('link', { name: 'MSFT', exact: true }).click();
    await expect(path).toHaveText(/^Research›MSFT · \w+ \d+, 2026$/);
    expect(await at(), 'run').toEqual(home);
    expect(await newAt('New research'), 'run').toEqual(start);
    expect((await measureFit(page)).horizontal, 'run').toEqual([]);
    await section(page, 'Workbench').click();
    await expect(path).toHaveText('Workbench');
    expect(await at(), 'Workbench').toEqual(home);
    await expect(page.getByRole('row')).toHaveCount(26);
    const create = page.getByRole('link', { name: 'New experiment' });
    expect(await newAt('New experiment'), 'Workbench').toEqual(start);
    expect((await measureFit(page)).horizontal).toEqual([]);

    // A pick does not open the result, and the form leads back to it.
    await page.getByRole('checkbox').first().click();
    await expect(page).toHaveURL(/\/app\/workbench\?pick=e0$/);
    await create.click();
    await expect(path).toHaveText('Workbench›New experiment');
    expect(await at(), 'form').toEqual(home);
    await pathLink(page, 'Workbench').click();
    await expect(page.getByRole('checkbox').first()).toBeChecked();
    await section(page, 'Settings').click();
    await expect(path).toHaveText('Settings');
    expect(await at(), 'Settings').toEqual(home);
  });
}

test.describe('Workbench', () => {
  const plan = {
    end: '2026-12-24',
    fetch_start: '2021-03-12',
    sessions: 1255,
    warmup_sessions: 200,
    windows: 3,
    candidates: 12,
    engine_invocations: 17,
    warnings: [],
  };
  const experiments = Array.from({ length: 25 }, (_, i) => ({
    id: `e${i}`,
    status: 'succeeded',
    research_status: i % 3 ? 'review' : 'insufficient_data',
    created_at: '2026-12-21T10:00:00Z',
    question: `Experiment ${i}: how did an equal-weight hold of large companies do, costs included?`,
    template: 'momentum_top_k',
    symbols: ['NVDA', 'AVGO', 'AMD', 'MSFT'],
    start: '2021-12-24',
    end: null,
  }));

  async function install(page: Page) {
    await installFullHome(page);
    await page.route('**/api/v1/experiments**', (route) =>
      route.fulfill({ json: route.request().url().endsWith('/plan') ? plan : experiments }),
    );
    await page.route('**/api/v1/experiments/e24', (route) => route.fulfill({ json: { ...succeeded, id: 'e24' } }));
  }

  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [390, 844],
  ]) {
    test(`${width} × ${height}: the form and the list fit`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await install(page);
      const wide = width > 1000;

      await page.goto('/app/workbench/new');
      await page.getByLabel(/^Question/).fill('How did a crossover of these names behave?', { timeout: 15_000 });
      // The text turns into chips as the button is pressed, and the press still counts.
      await page.getByLabel(/^Symbols/).fill('NVDA AVGO AMD MSFT AAPL TSLA');
      await page.getByRole('button', { name: 'Last 5 years' }).click();
      await expect(page.getByRole('button', { name: 'Last 5 years' })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: 'Remove TSLA' })).toBeVisible();
      // The template with the most settings.
      await page.getByText('Moving-average crossover', { exact: true }).click();
      await page.getByLabel(/^Candidates/).fill('20 / 100');
      await page.getByLabel(/^Candidates/).press('Enter');
      const run = page.getByRole('button', { name: 'Run simulation' });
      await expect(page.getByRole('region', { name: 'Plan' })).toContainText('1,255');
      const form = await measureFit(page);
      expect(form.horizontal, 'nothing scrolls sideways').toEqual([]);
      if (wide) {
        expect(form.main, 'the form does not scroll').toBeLessThanOrEqual(0);
        await expect(run).toBeInViewport({ ratio: 1 });
      }
      await info.attach('form', { body: await page.screenshot(), contentType: 'image/png' });

      await page.goto('/app/workbench');
      const link = (i: number) => page.getByRole('link', { name: `Experiment ${i}:` });
      await expect(link(0)).toBeVisible({ timeout: 15_000 });
      const list = await measureFit(page);
      expect(list.horizontal, 'nothing scrolls sideways').toEqual([]);
      expect(list.main, 'main does not scroll').toBeLessThanOrEqual(0);
      await expect(page.getByText('Exploratory: list chosen today, survivorship bias possible')).toBeInViewport({ ratio: 1 });
      await info.attach('list', { body: await page.screenshot(), contentType: 'image/png' });

      // Its rows scroll under the headings, and Back returns to the row that was opened.
      await link(24).scrollIntoViewIfNeeded();
      await expect(page.getByRole('columnheader', { name: 'Question' })).toBeInViewport();
      await link(24).click();
      await expect(page).toHaveURL(/\/app\/workbench\/e24$/);
      await page.goBack();
      await expect(link(24)).toBeInViewport();
    });

    test(`${width} × ${height}: a result and a comparison fit`, async ({ page }, info) => {
      const wide = width >= 1280;
      await page.setViewportSize({ width, height });
      await install(page);
      const question = 'Did a 50/200 crossover cut the drawdown of three large chip names after costs?';
      for (const id of ['e0', 'e1']) {
        const spec = { ...succeeded.spec, question, cost_bps: id === 'e0' ? 10 : 20 };
        await page.route(`**/api/v1/experiments/${id}`, (route) => route.fulfill({ json: { ...succeeded, id, spec } }));
      }

      await page.goto('/app/workbench/e0');
      await expect(page.getByRole('heading', { level: 1, name: question })).toBeVisible({ timeout: 15_000 });
      const chart = page.getByRole('img', { name: /Simulated value/ });
      for (const tab of ['Costs', 'Walk-forward', 'Trades', 'Versions', 'Metrics']) {
        await page.getByRole('tab', { name: tab }).click();
        const result = await measureFit(page);
        if (wide) {
          expect(result.horizontal, `${tab}: nothing scrolls sideways`).toEqual([]);
          expect(result.main, `${tab}: the result does not scroll`).toBeLessThanOrEqual(0);
        }
      }
      expect((await chart.boundingBox())!.height, 'room for the chart').toBeGreaterThan(200);
      if (wide) {
        await expect(chart).toBeInViewport({ ratio: 1 });
        await expect(page.getByText('MSFT is missing 2 sessions.')).toBeInViewport({ ratio: 1 });
      }
      await info.attach('result', { body: await page.screenshot(), contentType: 'image/png' });

      // The open tab is part of the address, so a reload keeps it.
      await page.getByRole('tab', { name: 'Trades' }).click();
      await page.reload();
      await expect(page.getByRole('tab', { name: 'Trades' })).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });

      await page.goto('/app/workbench/compare?ids=e0,e1');
      await expect(page.getByRole('row', { name: /Cost per side.*differs/i })).toBeVisible({ timeout: 15_000 });
      const compare = await measureFit(page);
      expect(compare.page, 'the document never scrolls').toBeLessThanOrEqual(0);
      if (wide) {
        expect(compare.horizontal, 'nothing scrolls sideways').toEqual([]);
        expect(compare.main, 'the comparison does not scroll').toBeLessThanOrEqual(0);
      }
      await info.attach('compare', { body: await page.screenshot(), contentType: 'image/png' });
    });
  }
});

test('Back never leaves the app: from its first page, or after a reload, it goes up a page', async ({ page }) => {
  await installFinishedRuns(page);
  const back = page.getByRole('button', { name: 'Back', exact: true });
  const home = page.getByRole('heading', { level: 1, name: 'Your symbols' });
  const run = `/app/research/${msReviewRunV3.run_id}`;

  await page.goto(run);
  await expect(back).toBeVisible({ timeout: 15_000 });
  await back.click();
  await expect(home).toBeVisible();

  // The landing page opens the app on the tab's last run.
  await page.goto(run);
  await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: 'Launch Terminal' }).click();
  await expect(page).toHaveURL(new RegExp(`${run}$`));
  await back.click();
  await expect(home).toBeVisible();

  await page.getByRole('link', { name: 'MS', exact: true }).click();
  await expect(back).toBeVisible();
  await page.reload();
  await back.click();
  await expect(page).toHaveURL(/\/app\/research$/);
  await expect(home).toBeVisible();
});

test.describe('Starting fresh (report-modes flag on)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Start fresh opens a blank search and forgets the tab', async ({ page }) => {
    await installFinishedRuns(page);
    await page.route('**/api/v1/experiments**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );
    const blank = page.getByRole('heading', { level: 1, name: 'Your symbols' });
    const symbol = page.getByLabel('Ticker or company');

    await page.goto(`/app/research/${msReviewRunV3.run_id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible({ timeout: 15_000 });
    // A Workbench draft makes Start fresh ask first.
    await section(page, 'Workbench').click();
    await page.getByRole('link', { name: 'New experiment' }).click();
    await page.getByLabel(/^Question/).fill('Half a question');
    await section(page, 'Settings').click();
    await page.getByRole('main').getByRole('button', { name: 'Start fresh' }).click();
    await expect(page.getByText('Your Workbench draft will be discarded.')).toBeVisible();
    await page.getByRole('button', { name: 'Discard draft and start fresh' }).click();
    await expect(page).toHaveURL(/\/app\/research$/);
    await expect(blank).toBeVisible();
    await expect(symbol).toBeFocused();

    // Nothing is remembered: Research stays blank and the Workbench form is empty.
    await section(page, 'Workbench').click();
    await page.getByRole('link', { name: 'New experiment' }).click();
    await expect(page.getByLabel(/^Question/)).toHaveValue('');
    await section(page, 'Research').click();
    await expect(blank).toBeVisible();
  });
});

test.describe('Sidebar shell (report-modes flag on)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('no top bar; the sidebar holds places only, and the rail keeps every control', async ({ page }) => {
    await installFinishedRuns(page);
    await page.route('**/api/v1/experiments**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );
    const sidebar = page.getByRole('complementary', { name: 'Sidebar' });

    await page.goto(`/app/research/${msReviewRunV3.run_id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible({ timeout: 15_000 });
    // The report starts at the top of the window: nothing sits above main.
    await expect(page.locator('header')).toHaveCount(0);
    expect(await page.getByRole('main').evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
    await expect(sidebar.getByText('operator@example.com')).toBeVisible();

    await expect(sidebar.getByRole('link')).toHaveText([/Research/, /Workbench/, /Settings/]);

    // Collapsed to the rail: same controls, named, and the preference survives a reload.
    await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect.poll(() => sidebar.evaluate((el) => el.getBoundingClientRect().width)).toBe(56);
    await page.reload();
    await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    for (const name of ['Research', 'Workbench', 'Settings']) {
      await expect(sidebar.getByRole('link', { name })).toBeVisible();
    }
    await expect(sidebar.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await page.keyboard.press('Control+b');
    await expect.poll(() => sidebar.evaluate((el) => el.getBoundingClientRect().width)).toBe(208);

    // A short window still reaches Settings and Sign out.
    await page.setViewportSize({ width: 1280, height: 260 });
    await expect(sidebar.getByRole('link', { name: 'Settings' })).toBeInViewport({ ratio: 1 });
    await expect(sidebar.getByRole('button', { name: 'Sign out' })).toBeInViewport({ ratio: 1 });
  });

  test('390 × 844: no top bar or sidebar, the bottom bar shows, and signing out is in Settings', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installFinishedRuns(page);
    await page.goto('/app/research');
    await expect(page.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('header')).toHaveCount(0);
    await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeHidden();
    const bottom = page.getByRole('navigation', { name: 'Main' });
    await expect(bottom).toBeVisible();
    await bottom.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('main').getByRole('button', { name: 'Sign out' })).toBeVisible();
  });
});

for (const [device, width, height] of [
  ['desktop', 1440, 900],
  ['phone', 390, 844],
] as const) {
  test.describe(`Ways back on ${device} (report-modes flag on)`, () => {
    test.use({ viewport: { width, height } });

    const home = (page: Page) => page.getByRole('heading', { level: 1, name: 'Your symbols' });
    const report = (page: Page, symbol: string) => page.getByRole('heading', { level: 1, name: symbol, exact: true });
    /** Settings, then the home page through Research, then the MSFT run from its row. */
    async function openFromHome(page: Page) {
      await installFinishedRuns(page);
      await page.goto('/app/settings');
      await section(page, 'Research').click();
      await page.getByRole('link', { name: 'MSFT', exact: true }).click();
      await expect(report(page, 'MSFT')).toBeVisible({ timeout: 15_000 });
    }

    test('Research in the sidebar and in the path leave a run for the symbols, and each is one Back step', async ({ page }) => {
      await openFromHome(page);
      await section(page, 'Research').click();
      await expect(home(page)).toBeVisible();
      await page.goBack();
      await expect(report(page, 'MSFT')).toBeVisible();
      await pathLink(page, 'Research').click();
      await expect(home(page)).toBeVisible();

      // Leaving research from the symbols and returning shows the symbols; from a run, the run.
      await section(page, 'Settings').click();
      await section(page, 'Research').click();
      await expect(home(page)).toBeVisible();
      await page.getByRole('link', { name: 'MSFT', exact: true }).click();
      await expect(report(page, 'MSFT')).toBeVisible();
      await section(page, 'Settings').click();
      await section(page, 'Research').click();
      await expect(report(page, 'MSFT')).toBeVisible();
    });

    test('Back from a run started on the symbols returns to them', async ({ page }) => {
      await installFinishedRuns(page);
      await page.route('**/api/v1/research-runs', (route) =>
        route.request().method() === 'POST' ? route.fulfill({ status: 202, json: msReviewRunV3 }) : route.fallback(),
      );
      await page.goto('/app/settings');
      await section(page, 'Research').click();
      await page.getByLabel('Ticker or company').fill('MS');
      await page.getByLabel('Ticker or company').press('Enter');
      await expect(report(page, 'MS')).toBeVisible({ timeout: 15_000 });
      await page.goBack();
      await expect(home(page)).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/\/app\/settings$/);
    });

    test('Back closes History and the Receipt before it leaves the run', async ({ page }) => {
      await openFromHome(page);
      for (const [button, panel] of [
        ['View History', 'Research History'],
        ['Receipt', 'Run receipt'],
      ]) {
        const dialog = page.getByRole('dialog', { name: panel });
        await page.getByRole('button', { name: button }).click();
        await expect(dialog).toBeVisible();
        await page.goBack();
        await expect(dialog).toHaveCount(0);
        await expect(report(page, 'MSFT')).toBeVisible();

        // Two quick presses of the close control still leave the run open.
        await page.getByRole('button', { name: button }).click();
        await page.getByRole('button', { name: `Close ${panel.toLowerCase()}` }).dblclick();
        await expect(dialog).toHaveCount(0);
        await expect(report(page, 'MSFT')).toBeVisible();
      }

      // A run opened from History is one step from the run before it, with no drawer between.
      await page.getByRole('button', { name: 'View History' }).click();
      await page.getByRole('dialog').getByRole('link', { name: /^MS -/ }).click();
      await expect(report(page, 'MS')).toBeVisible();
      await page.goBack();
      await expect(report(page, 'MSFT')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.goBack();
      await expect(home(page)).toBeVisible();
    });

    test('a double click in History opens the run and stays there', async ({ page }) => {
      await openFromHome(page);
      await page.getByRole('button', { name: 'View History' }).click();
      await page.getByRole('dialog').getByRole('link', { name: /^MS -/ }).dblclick();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(report(page, 'MS')).toBeVisible();
      await page.goBack();
      await expect(report(page, 'MSFT')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // Back closes the drawer; a click while it slides away does not leave the page.
      await page.getByRole('button', { name: 'View History' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.evaluate(async () => {
        const backdrop = document.querySelector<HTMLElement>('[data-testid="drawer-backdrop"]')!;
        history.back();
        await new Promise((done) => setTimeout(done, 60));
        backdrop.click();
      });
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(report(page, 'MSFT')).toBeVisible();
    });

    test('a run that lands under an open drawer leaves no drawer behind Back', async ({ page }) => {
      await installFinishedRuns(page);
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/api/v1/research-runs', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        await gate;
        await route.fulfill({ status: 202, json: msReviewRunV3 });
      });
      await page.goto('/app/research');
      await page.getByLabel('Ticker or company').fill('MS');
      await page.getByLabel('Ticker or company').press('Enter');
      await page.getByRole('button', { name: 'View History' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      // The drawer covers the whole window, the phone's bottom bar included.
      expect(
        await page.evaluate(() => {
          const at = document.elementFromPoint(innerWidth / 2, innerHeight - 20);
          return Boolean(at?.closest('[role="dialog"], [data-testid="drawer-backdrop"]'));
        }),
      ).toBe(true);
      release();
      await expect(report(page, 'MS')).toBeVisible({ timeout: 15_000 });
      await page.goBack();
      await expect(home(page)).toBeVisible();
      await expect(dialog).toHaveCount(0);
    });

    test('a run that cannot be loaded still offers the symbols', async ({ page }) => {
      await installFinishedRuns(page);
      await page.route('**/api/v1/research-runs/missing', (route) =>
        route.fulfill({ status: 404, json: { detail: { code: 'NOT_FOUND', message: 'Run not found.', retryable: false } } }),
      );
      await page.goto('/app/research/missing');
      await expect(page.getByText('Failed to load research run.')).toBeVisible({ timeout: 30_000 });
      await pathLink(page, 'Research').click();
      await expect(home(page)).toBeVisible();
    });

    test('a run opens at its top, and Back returns to the place left', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 700 });
      await openFromHome(page);
      const main = page.getByRole('main');
      const top = () => main.evaluate((el) => el.scrollTop);
      // Fonts that arrive later change the page's height, and the browser moves the scroll to match.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await main.evaluate((el) => el.scrollTo(0, 600));
      await expect.poll(top).toBe(600);
      await page.getByRole('button', { name: 'View History' }).evaluate((el: HTMLElement) => el.click());
      await page.getByRole('dialog').getByRole('link', { name: /^MS -/ }).click();
      await expect(report(page, 'MS')).toBeVisible();
      await expect.poll(top).toBe(0);
      await page.goBack();
      await expect(report(page, 'MSFT')).toBeVisible();
      await expect.poll(top).toBe(600);
    });
  });
}

test('Back from a cited source returns to the text that cited it (report-modes flag on)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installFinishedRuns(page);
  await page.goto('/app/research');
  await page.getByRole('link', { name: 'MS', exact: true }).click();
  const tab = (name: RegExp) => page.getByRole('tab', { name });
  await expect(tab(/^AI/)).toHaveAttribute('aria-selected', 'true', { timeout: 15_000 });
  await page.getByRole('tabpanel').getByRole('button', { name: /#\d+/ }).first().click();
  await expect(tab(/^Sources/)).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(tab(/^AI/)).toHaveAttribute('aria-selected', 'true');
  // A tab the user picks is not a Back step.
  await tab(/^Sources/).click();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Your symbols' })).toBeVisible();
});
