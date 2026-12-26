import { expect, tasmaOlc, test } from './ortak.ts';

// 4318: Üretim Emirleri > Haftalık rapor. Dolu hafta cevabı ORN- sahte (örnek veride geçen hafta bitmiş emir olmayabilir); bölümler
// 360, 768 ve 1280'de taşmadan görünür, sayfa yazmaz. Operatörün menüsünde madde yoktur, adres 403 metni verir.
const GUNLER = ['2030-01-07', '2030-01-08', '2030-01-09', '2030-01-10', '2030-01-11', '2030-01-12', '2030-01-13'];
const HUCRELER = GUNLER.map((_, i) => (i < 4 ? { hedef: 50, yapilan: 45, hedefsiz: i === 0 ? 12 : 0, neden: null } : { hedef: null, yapilan: 0, hedefsiz: 0, neden: 'Planda iş yok' }));
const rapor = {
  hafta: '2030-W02', baslangic: '2030-01-07', bitis: '2030-01-13', onceki: '2030-W01', sonraki: null, suruyor: false,
  hedef: {
    ilkKayit: '2030-01-07', hedef: 200, yapilan: 180, hedefsiz: 12, devreden: 30,
    gunler: GUNLER.map((tarih, i) => ({ ...HUCRELER[i], tarih, hal: i < 4 ? 'kayit' : 'plansiz' })),
    kaynaklar: [
      { tur: 'makine', id: 1, kod: 'ORN-M1', ad: 'ORN-Torna', istasyon: 'ORN-Torna istasyonu', makineler: [], hedef: 200, yapilan: 180, hedefsiz: 12, devreden: 30, gunler: HUCRELER },
      { tur: 'kisi', id: 7, kod: 'ORN-7', ad: 'ORN Kişi Uzunsoyad', istasyon: null, makineler: ['ORN-M1'], hedef: 200, yapilan: 180, hedefsiz: 12, devreden: 30, gunler: HUCRELER },
    ],
    eksikler: [{ isEmriId: 5, emirId: 3, emirNo: 'ORN-UE-0003', parca: 'ORN-Gelecek parça', opNo: 20, opAd: 'CNC Freze', kaynak: 'ORN-M1', hedef: 60, yapilan: 40 }],
  },
  oncekiOzet: { hafta: '2030-W01', tamamlanan: 3, zamaninda: 1, saglam: 90, hurda: { hurda: 1, sayilan: 100, oran: 0.01 }, geciken: null, hedef: 100, yapilan: 95 },
  ozet: { tamamlanan: 2, zamaninda: 0.5, terminiYok: 0, saglam: 110, hurda: { hurda: 6, sayilan: 240, oran: 0.025 }, bitenAdim: 9, geciken: null, nedensiz: null },
  tamamlananlar: [
    { emirId: 1, emirNo: 'ORN-UE-0001', parca: `ORN-${'Uzun parça adı '.repeat(5)}son`, adet: 100, saglam: 98, hurda: 2, termin: '2030-01-09', bitis: '2030-01-09', sapma: 0 },
    { emirId: 2, emirNo: 'ORN-UE-0002', parca: 'ORN-Kısa', adet: 14, saglam: 12, hurda: 2, termin: '2030-01-08', bitis: '2030-01-10', sapma: 2 },
  ],
  gecikenGruplari: [], gecikenler: [],
  gelecek: [{ emirId: 3, emirNo: 'ORN-UE-0003', parca: 'ORN-Gelecek parça', termin: '2030-01-16', kalanAdim: 3, planBitis: null, risk: false }],
  istasyonlar: [{ ad: 'ORN-Torna', adim: 9 }],
};

test('dolu hafta: hedef karnesi, makine ve kişi tablosu, ayrıntı tabloları; taşma yok, yazma yok', async ({ page, ac, ag }) => {
  await page.route('**/api/uretim-emirleri/haftalik-rapor**', (r) => r.fulfill({ json: rapor }));
  await ac('/uretim-emirleri/haftalik-rapor');
  const karne = page.getByRole('region', { name: 'Haftanın üretim hedefi' });
  await expect(karne.locator('.tc-hr-ozet-sayi')).toHaveText('%90');
  await expect(karne.locator('.tc-hr-gun-oran')).toHaveText(['%90', '%90', '%90', '%90', '—', '—', '—']);
  await expect(page.getByText('Termininde biten')).toBeVisible();
  await expect(page.getByText('%50')).toBeVisible();
  await expect(page.locator('.tc-hr-tablo tbody tr')).toContainText('ORN-M1');
  await page.getByRole('button', { name: 'Kişiler' }).click();
  await expect(page.locator('.tc-hr-tablo tbody tr')).toContainText('ORN Kişi Uzunsoyad');
  await expect(page.locator('.tc-hr-eksik-sayi b')).toHaveText('20 eksik');
  await expect(page.getByRole('link', { name: 'Haftalık rapor' }), 'ikinci menüde madde').toHaveCount(1);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.getByText('Ayrıntı tabloları').click();
  for (const ad of ['Tamamlanan emirler', 'Gelecek hafta termini olan açık emirler']) await expect(page.getByText(ad, { exact: true })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma, tablolar açık').toBeLessThanOrEqual(0);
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
