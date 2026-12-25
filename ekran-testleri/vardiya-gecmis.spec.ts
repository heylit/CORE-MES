import { expect, tasmaOlc, test } from './ortak.ts';

// 4931: geçmiş günün vardiya düzeni her genişlikte düzeltilir ve geri alınır; bugünkü düzen değişmez. Üç genişlik aynı anda koşar:
// her biri kendi gününü kullanır, yoksa birinin düzeltmesi ötekinin hücresini değiştirir.
test('Vardiya: geçmiş gün düzeltilir, listede görünür ve geri alınır', async ({ page, ag, ac }) => {
  await ac('/ik/vardiya');
  const bugunku = page.locator('button.tc-vr-hucre-ac').first();
  await expect(bugunku).toBeVisible();
  const bugun = await bugunku.getAttribute('aria-label');
  await page.getByRole('button', { name: 'Geçmişi düzelt' }).click();
  const gerekce = `ORN düzeltme ${String(page.viewportSize()?.width)} ${String(Date.now())}`; // saat-serbest: yalnız kaydı ayırt eder
  const [g = 1, a = 1, y = 2026] = (await page.getByLabel('İlk gün').inputValue()).split('.').map(Number);
  const geri = { 360: 1, 768: 2 }[page.viewportSize()?.width ?? 0] ?? 3;
  const gun = new Date(Date.UTC(y, a - 1, g - geri)).toLocaleDateString('tr-TR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
  for (const alan of ['İlk gün', 'Son gün']) { await page.getByLabel(alan).fill(gun); await page.getByLabel(alan).press('Enter'); }
  await expect(page.getByText(`Aşağıda ${gun} gününün düzeni görünür.`)).toBeVisible();
  const hucre = page.locator('button.tc-vr-hucre-ac').first();
  await hucre.click();
  await page.getByRole('dialog').getByRole('switch').first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tamam' }).click();
  await expect(hucre).not.toHaveAttribute('aria-label', bugun ?? '');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
  await page.getByRole('button', { name: 'Düzeltmeyi kaydet (1)' }).click();
  const pencere = page.getByRole('dialog');
  await expect(pencere).toContainText('1 gün. 1 kayıt değişecek');
  await pencere.getByLabel(/Gerekçe/).fill(gerekce);
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  const kayit = page.getByRole('listitem').filter({ hasText: gerekce });
  await expect(kayit).toContainText(gun);
  await kayit.getByRole('button', { name: 'Geri al' }).click();
  await page.getByRole('dialog').getByLabel(/Gerekçe/).fill('ORN vazgeçildi');
  await page.getByRole('dialog').getByRole('button', { name: 'Geri al' }).click();
  await expect(kayit).toContainText('Geri alındı');
  await page.getByRole('button', { name: 'Bugünden' }).click();
  await expect(page.locator('button.tc-vr-hucre-ac').first()).toHaveAttribute('aria-label', bugun ?? '');
  expect(ag.hatalar).toEqual([]);
});
