import { expect, test } from '@playwright/test';
import { samplePdf, uniqueCandidate } from './helpers';

test.describe('candidate journey', () => {
  test('apply for two domains, book an interview, open Manage Booking and reschedule once', async ({ page }) => {
    const c = uniqueCandidate('Asha');
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Build Your Future with');

    // Apply from the AI/ML card: AI/ML is preselected, add Data Science.
    await page.getByRole('button', { name: 'Apply now for AI/ML' }).click();
    const dialog = page.getByRole('dialog', { name: 'Apply for an internship' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Remove AI/ML' })).toBeVisible();
    await dialog.getByRole('combobox', { name: /Internship domains/ }).click();
    await dialog.getByRole('option', { name: 'Data Science' }).click();
    await page.keyboard.press('Escape'); // closes the dropdown, not the dialog
    await expect(dialog).toBeVisible();

    await dialog.getByLabel(/Full name/).fill(c.fullName);
    await dialog.getByLabel(/Email address/).fill(c.email);
    await dialog.getByLabel(/Phone number/).fill(c.phone);
    await dialog.locator('input[type=file]').setInputFiles({ name: 'My Resume.pdf', mimeType: 'application/pdf', buffer: samplePdf() });
    await expect(dialog.getByText('My Resume.pdf')).toBeVisible();
    await dialog.getByRole('button', { name: 'Submit Application' }).click();

    // The booking popup opens automatically.
    const booking = page.getByRole('dialog', { name: 'Book your interview' });
    await expect(booking.getByText('Application submitted successfully')).toBeVisible();
    await expect(booking.getByText(`Book your interview, ${c.fullName}`)).toBeVisible();
    await expect(booking.getByText('AI/ML, Data Science')).toBeVisible();
    await expect(booking.getByText('Closed').first()).toBeVisible(); // weekend days in the 7-day strip

    await booking.getByText('Online', { exact: true }).click();
    await booking.getByRole('radio', { name: /seats? available/ }).first().click();
    await booking.getByRole('button', { name: 'Confirm Booking' }).click();

    // After confirming, the same dialog shows the confirmation (its accessible name changes).
    const confirmed = page.getByRole('dialog', { name: 'Interview booked' });
    await expect(confirmed.getByRole('heading', { name: 'Your interview is booked' })).toBeVisible();
    await expect(confirmed.getByText('Meeting link pending')).toBeVisible();
    await confirmed.getByRole('link', { name: 'Manage booking' }).click();

    await expect(page).toHaveURL(/\/booking$/);
    await expect(page.getByText('Booking details')).toBeVisible();
    await page.getByRole('button', { name: 'Reschedule' }).click();
    const firstFree = page.getByRole('radio', { name: /seats? available/ }).first();
    await firstFree.click();
    await page.getByRole('button', { name: 'Confirm New Time' }).click();
    await expect(page.getByText(/Done\./)).toBeVisible();
    await expect(page.getByText('You have already rescheduled this interview once.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reschedule' })).toHaveCount(0);
  });

  test('shows inline validation, rejects non-PDF files, and requires the custom field for Other', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Apply Now' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Apply for an internship' });
    await dialog.getByRole('button', { name: 'Submit Application' }).click();
    await expect(dialog.getByText('Please select at least one internship domain')).toBeVisible();
    await expect(dialog.getByText('Please enter your full name')).toBeVisible();
    await expect(dialog.getByText('Please upload your resume (PDF)')).toBeVisible();

    await dialog.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await expect(dialog.getByText('Only PDF files are accepted')).toBeVisible();

    await dialog.getByRole('tab', { name: 'AI in my field' }).click();
    await dialog.getByRole('combobox', { name: /Your field/ }).click();
    await dialog.getByRole('option', { name: 'Other' }).click();
    await page.keyboard.press('Escape');
    await expect(dialog.getByLabel(/Please specify your field/)).toBeVisible();
  });

  test('a second application with the same phone number is refused and offers a secure link', async ({ page }) => {
    const first = uniqueCandidate('Dup');
    for (const attempt of [1, 2]) {
      await page.goto('/');
      await page.getByRole('button', { name: 'Apply now for BDE' }).click();
      const dialog = page.getByRole('dialog', { name: 'Apply for an internship' });
      await dialog.getByLabel(/Full name/).fill(first.fullName);
      await dialog.getByLabel(/Email address/).fill(attempt === 1 ? first.email : `other.${first.email}`);
      await dialog.getByLabel(/Phone number/).fill(first.phone);
      await dialog.locator('input[type=file]').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: samplePdf() });
      await dialog.getByRole('button', { name: 'Submit Application' }).click();
      if (attempt === 1) {
        await expect(page.getByRole('dialog', { name: 'Book your interview' })).toBeVisible();
        await page.keyboard.press('Escape');
      }
    }
    const dialog = page.getByRole('dialog', { name: 'Apply for an internship' });
    await expect(dialog.getByText('You have already applied')).toBeVisible();
    await dialog.getByRole('button', { name: 'Email me a secure link' }).click();
    await expect(dialog.getByText(/we have sent a secure link to its registered email address/)).toBeVisible();
  });

  test('an invalid booking link offers a new link', async ({ page }) => {
    await page.goto('/booking#t=not-a-valid-token-value-123');
    await expect(page.getByText('This link has expired or is not valid')).toBeVisible();
    await expect(page).toHaveURL(/\/booking$/); // token removed from the address bar
  });
});
