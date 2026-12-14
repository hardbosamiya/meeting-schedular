import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { staffLogin } from './helpers';

/** WCAG 2.1 A/AA scan; serious and critical violations fail the test. */
async function audit(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const summary = blocking.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(summary, `Accessibility violations on ${label}`).toEqual([]);
}

test.describe('accessibility (axe, WCAG 2.1 AA)', () => {
  test('landing page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await audit(page, 'landing page');
  });

  test('application form', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Apply Now' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Apply for an internship' });
    await dialog.getByRole('button', { name: 'Submit Application' }).click(); // show error states too
    await expect(dialog.getByText('Please enter your full name')).toBeVisible();
    await audit(page, 'application form');
  });

  test('booking link page and staff login', async ({ page }) => {
    await page.goto('/booking#t=invalid-token-for-a11y-check');
    await expect(page.getByText('This link has expired or is not valid')).toBeVisible();
    await audit(page, 'booking page');
    await page.goto('/staff/login');
    await expect(page.getByRole('heading', { name: 'Staff sign in' })).toBeVisible();
    await audit(page, 'staff login');
  });

  test('interviewer and admin dashboards', async ({ page }) => {
    await staffLogin(page, 'interviewer2@demo.invalid');
    await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
    await audit(page, 'interviewer dashboard');
    await page.context().clearCookies();
    await staffLogin(page, 'admin@demo.invalid');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await audit(page, 'admin dashboard');
  });

  test('keyboard: the application dialog traps focus and closes with Escape', async ({ page }) => {
    await page.goto('/');
    const opener = page.getByRole('button', { name: 'Apply Now' }).first();
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Apply for an internship' });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 25; i += 1) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused(); // focus returns to the opener
  });
});
