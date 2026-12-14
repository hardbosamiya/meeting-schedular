import { expect, test } from '@playwright/test';
import { apiBooking, staffLogin } from './helpers';

test.describe('staff', () => {
  test('interviewer sees only their interview, adds a meeting link and cannot reach admin pages', async ({ page }) => {
    // Rotation: find which demo interviewer receives the booking by checking each login's list.
    const { bookingId, candidate } = await apiBooking({ mode: 'online', dayIndex: 1 });
    let found = false;
    for (let i = 1; i <= 5 && !found; i += 1) {
      await page.context().clearCookies();
      await staffLogin(page, `interviewer${i}@demo.invalid`);
      await expect(page.getByRole('heading', { name: /Welcome, Interviewer/ })).toBeVisible();
      await page.goto('/interviewer/interviews');
      const searched = page.waitForResponse((r) => r.url().includes('/api/interviewer/interviews') && r.url().includes('q='));
      await page.getByLabel('Search').fill(candidate.fullName);
      const body = await (await searched).json();
      found = body.total > 0;
      if (found) await expect(page.getByRole('link', { name: 'View details' }).first()).toBeVisible();
    }
    expect(found).toBe(true);

    await page.getByRole('link', { name: 'View details' }).first().click();
    await expect(page.getByRole('heading', { name: candidate.fullName })).toBeVisible();
    await page.getByPlaceholder('https://meet.google.com/…').fill('http://insecure.example.com');
    await page.getByRole('button', { name: 'Add Meeting Link' }).click();
    await expect(page.getByText('Please enter a valid https:// meeting link')).toBeVisible();
    await page.getByPlaceholder('https://meet.google.com/…').fill('https://meet.google.com/abc-defg-hij');
    await page.getByRole('button', { name: 'Add Meeting Link' }).click();
    await expect(page.getByText('Meeting link saved and emailed to the candidate.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit Meeting Link' })).toBeVisible();
    await expect(page.getByText('You can record the evaluation once the interview has started.')).toBeVisible();

    await page.goto('/admin');
    await expect(page).toHaveURL(/\/interviewer$/);
    await page.goto(`/interviewer/interviews/${bookingId.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A'))}`);
    await expect(page.getByText('This interview was not found or is not assigned to you.')).toBeVisible();
  });

  test('administrator: dashboard, calendar, eligibility safeguard and an export', async ({ page }) => {
    await apiBooking({ domains: ['iot'], mode: 'offline', dayIndex: 2, slotId: 3 });
    await staffLogin(page, 'admin@demo.invalid');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('Slot utilisation · next 7 days')).toBeVisible();

    await page.getByRole('link', { name: 'Interview Calendar' }).click();
    await expect(page.getByText('Closed · no interviews').first()).toBeVisible();

    await page.getByRole('link', { name: 'Domain Eligibility' }).click();
    await page.getByRole('checkbox', { name: 'Interviewer 4 interviews for Internet of Things (IoT)' }).uncheck();
    await page.getByRole('button', { name: /Review & save/ }).click();
    await expect(page.getByText('These changes cannot be saved yet')).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'Discard changes' }).click();

    await page.getByRole('link', { name: 'Reports and Exports' }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download report' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^data-vidwan-applications-\d{4}-\d{2}-\d{2}\.xlsx$/);
  });

  test('wrong password shows one generic message', async ({ page }) => {
    await page.goto('/staff/login');
    await page.getByLabel('Email').fill('admin@demo.invalid');
    await page.getByLabel('Password').fill('Wrong-Password-1');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Invalid email or password.')).toBeVisible();
  });
});
