import type { Page } from '@playwright/test';
import { izlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { expect, test } from './ortak.ts';

// 5368: açık emirler sayfa başına 50 satır çizer. Liste cevabı sabittir; yazma ucu çağrılmaz.
test.use({ hesap: 'ornek.planlama' });

const EMIRLER = Array.from({ length: 120 }, (_, i) => i + 1).map((n) => ({
  id: 900_000 + n, emirNo: `ORN-UE-26-12-${String(n).padStart(3, '0')}`, parcaNo: `ORN-P-${String(n)}`, parcaAd: `ORN Flanş ${String(n)}`, adet: 60, durum: 'planli',
  istasyon: null, acan: { id: 1, ad: 'ORN Planlamacı' }, acilma: '2026-12-01T08:00:00+03:00', baslama: null, bitis: null, iptal: null, saglamAdet: null,
}));
const kayitlar = (page: Page) => page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^ORN-UE-/ });

test('120 açık emir: 50 satır çizilir, sayfa çubuğu ekrana sığar, arama bütün emirlerde; emirden Geri aynı sayfaya döner', async ({ page, ac }) => {
  await page.route(/\/api\/uretim-emirleri\?/, (r) => r.fulfill({ json: izlemeListeCevabi.parse({ emirler: EMIRLER }) }));
  await ac('/uretim-emirleri');
  const cubuk = page.getByRole('navigation', { name: 'Açık emir sayfaları' });
  await expect(kayitlar(page)).toHaveCount(50);
  await cubuk.scrollIntoViewIfNeeded();
  await expect(cubuk).toContainText('120 kayıttan 1–50');
  const k = await cubuk.boundingBox();
  expect(k!.x, 'çubuk solda taşmaz').toBeGreaterThanOrEqual(0);
  expect(k!.x + k!.width, 'çubuk sağda taşmaz').toBeLessThanOrEqual(page.viewportSize()!.width);

  await cubuk.getByRole('button', { name: 'Sonraki sayfa' }).click();
  await cubuk.getByRole('button', { name: 'Sonraki sayfa' }).click();
  await expect(kayitlar(page)).toHaveCount(20);
  await expect(page).toHaveURL(/[?&]sayfa=3/);
  const no = await kayitlar(page).first().innerText();
  await kayitlar(page).first().click();
  await expect(page).toHaveURL(/\/uretim-emirleri\/900\d+/);
  await page.goBack();
  await expect(kayitlar(page).first()).toHaveText(no);
  await expect(kayitlar(page)).toHaveCount(20);
  await kayitlar(page).first().click();
  await page.getByRole('navigation', { name: 'Emrin bağlantıları' }).getByRole('button', { name: 'Üretim emirleri' }).click();
  await expect(kayitlar(page).first()).toHaveText(no);

  await page.getByRole('searchbox', { name: 'Emirlerde ara' }).fill('ORN-UE-26-12-007');
  await expect(kayitlar(page)).toHaveText(['ORN-UE-26-12-007']);
  await expect(cubuk).toHaveCount(0);
});
