import { expect, tasmaOlc, test } from './ortak.ts';

// 4931: gelecek bir günün düzeni her genişlikte yazılır, bekleyenlerde görünür ve iptal edilir; bugünkü düzen değişmez. Üç genişlik aynı
// anda koşar: her biri kendi haftasını kullanır, yoksa birinin değişikliği ötekinin hücresini değiştirir. Haftalar plan ufkunun (120 gün) ötesindedir, plan testlerine değmez.
test('Vardiya: ileri tarihli değişiklik yazılır, bugünkü ekranda bekler ve iptal edilir', async ({ page, ag, ac }) => {
  await ac('/ik/vardiya');
  const hucre = page.locator('button.tc-vr-hucre-ac').first();
  await expect(hucre).toBeVisible();
  const bugun = await hucre.getAttribute('aria-label');
  await page.getByRole('button', { name: 'İleri tarihten' }).click();
  const alan = page.getByLabel('İlk gün');
  const [g = 1, a = 1, y = 2026] = (await alan.inputValue()).split('.').map(Number);
  const hafta = { 360: 20, 768: 30 }[page.viewportSize()?.width ?? 0] ?? 40;
  const gun = new Date(Date.UTC(y, a - 1, g + hafta * 7)).toLocaleDateString('tr-TR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
  await alan.fill(gun);
  await alan.press('Enter');
  await expect(page.getByText(`Aşağıda ${gun} Pzt gününün düzeni görünür`)).toBeVisible();
  // Yedi gün tek satırdadır: bölünen haftada yanlış güne basılır.
  const gunler = page.locator('.tc-vr-duzen tbody tr').first().locator('td[data-gun]');
  await expect(gunler).toHaveCount(7);
  const ustler = await gunler.evaluateAll((d) => d.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ustler).size).toBe(1);
  const once = await hucre.getAttribute('aria-label');
  await hucre.click();
  await page.getByRole('dialog').getByRole('switch').first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tamam' }).click();
  await expect(hucre).not.toHaveAttribute('aria-label', once ?? '');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
  await page.getByRole('button', { name: 'Değişikliği kaydet (1)' }).click();
  await expect(page.getByRole('dialog')).toContainText('1 kayıt değişecek');
  await page.getByRole('dialog').getByRole('button', { name: 'Kaydet' }).click();
  const kayit = page.getByRole('listitem', { name: `${gun} Pzt değişikliği` });
  await expect(kayit).toBeVisible();
  await page.getByRole('button', { name: 'Bugünden' }).click();
  await expect(hucre).toHaveAttribute('aria-label', bugun ?? '');
  await expect(page.getByRole('region', { name: 'Bekleyen değişiklikler' })).toBeVisible();
  // Öteki genişliğin kaydı da bekliyorsa bölüm kapalı başlar; iptal, hepsinin açık durduğu ileri kipte yapılır.
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'İleri tarihten' }).click();
  await kayit.getByRole('button', { name: 'İptal et' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'İptal et' }).click();
  await expect(kayit).toHaveCount(0);
  await page.getByRole('button', { name: 'Bugünden' }).click();
  await expect(hucre).toHaveAttribute('aria-label', bugun ?? '');
  expect(ag.hatalar).toEqual([]);
});
