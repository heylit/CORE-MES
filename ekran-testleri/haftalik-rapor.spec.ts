import { expect, tasmaOlc, test } from './ortak.ts';

// 4318: Üretim Emirleri > Haftalık rapor. Dolu hafta cevabı ORN- sahte (örnek veride geçen hafta bitmiş emir olmayabilir); bölümler
// 360, 768 ve 1280'de taşmadan görünür, sayfa yazmaz. Operatörün menüsünde madde yoktur, adres 403 metni verir.
const rapor = {
  hafta: '2030-W02', baslangic: '2030-01-07', bitis: '2030-01-13', onceki: '2030-W01', sonraki: null,
  ozet: { tamamlanan: 2, zamaninda: 0.5, terminiYok: 0, saglam: 110, hurda: 4, bitenAdim: 9, geciken: null, nedensiz: null },
  tamamlananlar: [
    { emirId: 1, emirNo: 'ORN-UE-0001', parca: `ORN-${'Uzun parça adı '.repeat(5)}son`, adet: 100, saglam: 98, hurda: 2, termin: '2030-01-09', bitis: '2030-01-09', sapma: 0 },
    { emirId: 2, emirNo: 'ORN-UE-0002', parca: 'ORN-Kısa', adet: 14, saglam: 12, hurda: 2, termin: '2030-01-08', bitis: '2030-01-10', sapma: 2 },
  ],
  gecikenGruplari: [], gecikenler: [],
  gelecek: [{ emirId: 3, emirNo: 'ORN-UE-0003', parca: 'ORN-Gelecek parça', termin: '2030-01-16', kalanAdim: 3, planBitis: null, risk: false }],
  istasyonlar: [{ ad: 'ORN-Torna', adim: 9 }],
};

test('dolu hafta: özet, tamamlananlar, gelecek hafta ve istasyonlar; taşma yok, yazma yok', async ({ page, ac, ag }) => {
  await page.route('**/api/uretim-emirleri/haftalik-rapor**', (r) => r.fulfill({ json: rapor }));
  await ac('/uretim-emirleri/haftalik-rapor');
  await expect(page.getByText('Termininde biten')).toBeVisible();
  await expect(page.getByText('%50')).toBeVisible();
  await expect(page.getByText('Gecikme verisi yok.')).toBeVisible();
  for (const ad of ['Tamamlanan emirler', 'Gelecek hafta termini olan açık emirler']) await expect(page.getByText(ad, { exact: true })).toBeVisible();
  await expect(page.getByText('ORN-UE-0003')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Haftalık rapor' }), 'ikinci menüde madde').toHaveCount(1);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('operatör: ikinci menüde madde yok', async ({ page, ac }) => {
    await ac('/uretim-emirleri');
    await expect(page.getByRole('link', { name: 'Haftalık rapor' })).toHaveCount(0);
  });
});
