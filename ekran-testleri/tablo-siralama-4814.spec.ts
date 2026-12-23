import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4814: ekran ayrıca açmasa da ortak tabloda her sütun sıralanır. Araçlar ekranı tabloya sıralama vermez; kapasite "1.200 kg · 2 palet"
// diye biçimli yazılır, harf sırasında 1.200, 900'den önce gelirdi.
test.use({ hesap: 'ornek.yonetici' });

const ARACLAR: readonly [string, number][] = [
  ['ORN Şerit', 900], ['ORN Zımba', 12_000], ['ORN Çubuk', 1200], ['ORN Cıvata', 80], ['ORN Sac', 3500], ['ORN İğne', 750], ['ORN Ispatula', 5000],
];

async function araclar(page: Page): Promise<void> {
  await page.route('**/api/sevkiyat/araclar', (r) => r.fulfill({
    json: {
      ornekMaliyetler: null,
      araclar: ARACLAR.map(([ad, kapasiteKilogram], i) => ({
        id: 9000 + i, ad, tur: 'kamyonet', plaka: `ORN-${String(i + 1)}`, kapasiteKilogram, kapasitePalet: 2,
        musaitBaslangic: '08:00', musaitBitis: '17:00', aktif: true, kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null, varsayilanMaliyet: null,
      })),
    },
  }));
}

const adlar = (page: Page) => page.getByRole('table', { name: 'Araçlar' }).locator('tbody tr .tc-sevkiyat-arac-etiketi').allTextContents();
const HARF = ['ORN Cıvata', 'ORN Çubuk', 'ORN Ispatula', 'ORN İğne', 'ORN Sac', 'ORN Şerit', 'ORN Zımba'];
const KAPASITE = ['ORN Cıvata', 'ORN İğne', 'ORN Şerit', 'ORN Çubuk', 'ORN Sac', 'ORN Ispatula', 'ORN Zımba'];

test('sıralama vermeyen ekranda sütunlar Türkçe harf ve sayı sırasıyla dizilir; telefonda "Sırala" alanıyla', async ({ page, ag, ac }) => {
  await araclar(page);
  await ac('/sevkiyat/araclar');
  await expect(page.getByRole('table', { name: 'Araçlar' }).locator('tbody tr')).toHaveCount(ARACLAR.length);
  const telefon = (page.viewportSize()?.width ?? 0) < 768;
  if (telefon) {
    const sirala = page.getByLabel('Sırala', { exact: true });
    await sirala.selectOption({ label: 'Araç' });
    await expect.poll(() => adlar(page)).toEqual(HARF);
    await sirala.selectOption({ label: 'Kapasite' });
    await expect.poll(() => adlar(page)).toEqual(KAPASITE);
  } else {
    const baslik = (ad: string) => page.getByRole('columnheader', { name: ad });
    await baslik('Araç').getByRole('button').click();
    await expect.poll(() => adlar(page)).toEqual(HARF);
    await baslik('Kapasite').getByRole('button').click();
    await expect.poll(() => adlar(page)).toEqual(KAPASITE);
    await baslik('Kapasite').getByRole('button').click();
    await expect.poll(() => adlar(page)).toEqual([...KAPASITE].reverse());
    await baslik('Kapasite').getByRole('button').click();
    await expect.poll(() => adlar(page)).toEqual(ARACLAR.map(([ad]) => ad));
    await expect(baslik('İşlem').getByRole('button')).toHaveCount(0);
  }
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});
