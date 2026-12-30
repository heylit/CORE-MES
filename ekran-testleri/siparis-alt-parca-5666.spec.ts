import type { Page } from '@playwright/test';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';
import { satisKaydiAc } from './satis-kayitlari.ts';
import { ALT_PARCALI_ACILIS, ALT_PARCALI_ACILMIS, ONAY_UYARILARI, siparis } from './siparis-alt-parca-5666.veri.ts';

// 5666: onayda alt parçaların seçimi, uyarıların kalması ve "Proje ve emirler" sütunu; kayıt gerçektir (ORN-), ayrıntısı ve açılış cevabı sentetiktir; onay sunucuya gitmez.
test.use({ hesap: 'ornek.yonetici' });

async function kur(page: Page, durum: 'taslak' | 'onayli', acilis: unknown): Promise<number> {
  const { id } = await satisKaydiAc(page, 'siparis');
  await page.route(`**/api/siparisler/${String(id)}`, (r) => r.fulfill({ json: siparis(id, durum) }));
  await page.route(`**/api/uretim-emirleri/siparis-acilisi/${String(id)}`, (r) => r.fulfill({ json: acilis }));
  return id;
}
async function tasmasiz(page: Page): Promise<void> {
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-sp-altparca :is(p, span, select, td)')).toEqual([]);
}

for (const buyuk of [false, true]) {
  test(`5666: onayda alt parça seçilir, eksik yazar, uyarı kapatana kadar kalır${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const id = await kur(page, 'taslak', ALT_PARCALI_ACILIS);
    let govde: unknown;
    await page.route(`**/api/siparisler/${String(id)}/onayla`, (r) => { govde = r.request().postDataJSON(); return r.fulfill({ json: { ...siparis(id, 'onayli'), acilisUyarilari: ONAY_UYARILARI } }); });
    await ac(`/siparisler/${String(id)}`);
    await page.getByRole('button', { name: 'Onayla', exact: true }).click();
    const pencere = page.getByRole('dialog', { name: 'Siparişi onayla' });
    const kol = pencere.getByRole('combobox', { name: 'Kalem 1 ORN-KOL-012 karşılama' });
    await expect(kol).toHaveValue('uret');
    await expect(pencere.getByRole('combobox', { name: 'Kalem 1 ORN-GOV-011 karşılama' })).toHaveValue('stok');
    // İlk kalemden 5 gövde kalır, ikinci kalemin 12'sine yetmez.
    await expect(pencere.getByRole('combobox', { name: 'Kalem 2 ORN-GOV-011 karşılama' })).toHaveValue('uret');
    await tasmasiz(page);
    await kol.selectOption('stok');
    await expect(pencere.getByText('50 eksik')).toBeVisible();
    await expect(pencere.getByText('Üst parçası stoktan, gerekmiyor')).toBeVisible();
    await tasmasiz(page);
    const onayla = pencere.getByRole('button', { name: 'Onayla, proje ve 3 emri aç' });
    await expect(onayla).toBeEnabled();
    await onayla.click();
    await expect(page.getByRole('dialog', { name: 'Sipariş onaylandı' }).getByRole('listitem')).toHaveText(ONAY_UYARILARI);
    expect(govde).toMatchObject({ altParcaSecimleri: [{ kalemId: 901, partiId: null, malzemeNo: 912, secim: 'stok' }] });
    await tasmasiz(page);
  });
}

test('5666: "Proje ve emirler" emrin alt parça özetini yazar', async ({ page, ac }) => {
  const id = await kur(page, 'onayli', ALT_PARCALI_ACILMIS);
  await ac(`/siparisler/${String(id)}`);
  await page.getByRole('tab', { name: /^Proje ve emirler/ }).click();
  const tablo = page.getByRole('table', { name: 'Siparişin emirleri' });
  await tablo.scrollIntoViewIfNeeded();
  await expect(tablo.getByText('2 alt parça bu emirde, 1 alt parça stoktan')).toBeVisible();
  await expect(tablo.getByText('2 alt parça stoktan', { exact: true })).toBeVisible();
  await tasmasiz(page);
});
