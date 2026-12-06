import { test, expect, type Page } from '@playwright/test';
import { msReviewRunV3, msftInformationalRunV3 } from '../src/test/fixtures';
import { mockAuth } from './authMocks';

// Runs only in the `report-modes` project: a dev server on :5174 with the flag on.

async function installMocks(page: Page) {
  await mockAuth(page);

  const running = { ...msReviewRunV3, workflow_status: 'running', research_status: null, summary: null };
  const reads = new Map<string, number>();

  // The created run reads as running once, then finished; the other run is finished already.
  await page.route('**/api/v1/research-runs/*', async (route) => {
    const run = route.request().url().includes(msftInformationalRunV3.run_id) ? msftInformationalRunV3 : msReviewRunV3;
    const count = (reads.get(run.run_id) ?? 0) + 1;
    reads.set(run.run_id, count);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(run === msReviewRunV3 && count === 1 ? running : run),
    });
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
  test('creates, inspects, reopens and opens the receipt of a run', async ({ page }) => {
    await installMocks(page);
    await page.goto('/app');

    // No run open: today's hero.
    await expect(page.getByText('Agentic Quant Terminal')).toBeVisible();
    await page.getByLabel(/US equity symbol/i).fill('MS');
    await page.getByRole('button', { name: /Run research/i }).click();

    await expect(page.getByText('Running research analysis for MS…')).toBeVisible();
    await expect(page).toHaveURL(/\/app\/research\/[0-9a-f-]+/i);

    // Inspect: the stacked panels under the header strip.
    await expect(page.getByRole('heading', { level: 1, name: 'MS', exact: true })).toBeVisible();
    for (const name of ['Why this result?', 'Metrics', 'AI interpretation', 'Sources']) {
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    }
    const metrics = page.getByRole('region', { name: 'Metrics' });
    await expect(metrics.getByText('20-session return', { exact: true })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Data quality' })).toBeVisible();
    await expect(page.getByText('Agentic Quant Terminal')).toHaveCount(0);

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
    expect(await uiCopy(page, msftInformationalRunV3)).not.toMatch(
      /\b(buy|sell|approved|rejected|recommend\w*)\b|confidence/i,
    );
  });
});
