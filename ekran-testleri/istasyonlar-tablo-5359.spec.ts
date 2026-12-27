import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';
import { tasmaOlc } from './tasma.ts';

// 5359: İstasyonlar sayfaları tek tablo kalıbında. Hiçbir adım yazmaz: hücreler açılır, değer değiştirilmez.
test.use({ hesap: 'ornek.yonetici' });

const YOLLAR = [
  '/istasyonlar', '/istasyonlar?suzgec=makine', '/istasyonlar/personel', '/istasyonlar/yetkinlik', '/istasyonlar/yetkinlik?sekme=makine', '/istasyonlar/yetkinlik?sekme=liste',
  '/istasyonlar/operasyon-tipleri',
] as const;

const tasmaz = async (page: Page, ne: string): Promise<void> => {
  const o = await tasmaOlc(page);
  expect([o.belgeFazla, o.anaFazla], ne).toEqual([0, 0]);
};

for (const yol of YOLLAR) {
  test(`düzenleme açıkken sayfa taşmaz, her alan ekrandadır ve adı vardır: ${yol}`, async ({ page, ac, ag }) => {
    await ac(yol);
    await expect(page.locator('tr[data-satir]').first()).toBeVisible();
    await tasmaz(page, 'okurken');
    // Telefonda düzenleme tablo seçeneklerindedir.
    const dugme = page.getByRole('button', { name: 'Düzenle', exact: true });
    if (await dugme.count() > 0) await dugme.click();
    else {
      await page.locator('summary[aria-label="Tablo seçenekleri"]').click();
      await page.getByRole('button', { name: 'Hücrelerde düzenle' }).click();
    }
    await expect(page.getByRole('button', { name: 'Bitti' })).toBeVisible();
    const hucreler = page.locator('tr[data-satir] td button');
    await expect(hucreler.first()).toBeVisible();
    expect(await hucreler.evaluateAll((l) => l.filter((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === '').length), 'adsız düğme').toBe(0);
    expect(await hucreler.evaluateAll((l) => l.filter((b) => !b.checkVisibility()).map((b) => b.getAttribute('aria-label'))), 'ekranda olmayan alan').toEqual([]);
    await tasmaz(page, 'düzenlerken');
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}

test('adresle açılan süzgeç telefonda da ekrandadır', async ({ page, ac }) => {
  await ac('/istasyonlar?suzgec=girilmemis');
  const secili = page.getByRole('group', { name: 'Süzgeç' }).getByRole('button', { pressed: true });
  await expect(secili).toHaveText(/^Durumu girilmemiş/);
  await expect(secili).toBeInViewport({ ratio: 0.9 });
});

test('eski adresten gelince Geri önceki sayfaya döner', async ({ page, ac }) => {
  await ac('/profil');
  await page.evaluate(() => { history.pushState({ idx: 1 }, '', '/istasyonlar/makineler?ara=ORN'); dispatchEvent(new PopStateEvent('popstate', { state: { idx: 1 } })); });
  await expect(page).toHaveURL(/\/istasyonlar\?/);
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ suzgec: 'makine', ara: 'ORN' });
  await page.goBack();
  await expect(page).toHaveURL(/\/profil$/);
});
