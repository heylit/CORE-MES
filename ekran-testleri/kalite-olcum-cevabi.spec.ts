import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4877 D3b: sınır dışı ölçü ölçüm panelinde değerin altında, sonra Kalite işleri listesinde cevaplanır.
// Cevaplar sahte ve sentetiktir; gerçek uçlar sunucu testindedir (ilk-parca-karari.test.ts KM-OC1..4).
const BEKLEYEN = {
  olcumId: 91, uretimEmriId: 7, emirNo: 'ORN-UE-0208', opNo: 20, parcaNo: 'ORN-FLN-80', balonNo: 1, nominal: 'Dış çap Ø40', alt: '39.95', ust: '40.05', deger: '40.5', nitel: null,
  kaynak: 'operator', kisi: 'Deneme Operatör', zaman: '2026-12-24T05:40:00.000Z', yanlisSayisi: 1, emirKapandi: false, cevaplayabilir: true,
};
const IS = {
  numuneId: 41, uretimEmriId: 7, emirNo: 'ORN-UE-0208', opNo: 20, malzemeNo: 5, parcaNo: 'ORN-FLN-80', parcaAd: 'Deneme flanş', ilkParca: false, neden: 'Her 20 parça',
  parcaSayisi: 40, kritik: false, isteyen: 'Deneme Operatör', istendi: '2026-12-24T05:00:00.000Z', emirBitti: false, beklenen: 2, girilen: 2, sinirDisi: 2,
};
const ONIZLEME = { ayrilacak: 8, kalan: [{ yer: 'sonraki-adim', adet: 3 }], neden: null, yerler: [{ yer: 'ORN istasyon', adet: 8 }], baskaMakine: false };
const son = (olcumId: number, deger: string) => ({ deger, nitel: null, uygun: false, kisi: 'Deneme Operatör', zaman: BEKLEYEN.zaman, kaynak: 'operator', olcumId, cevap: 'bekliyor', cevaplayabilir: true });
const satirlar = (dustu: boolean) => [
  { balonId: 101, no: 1, nominal: 'Dış çap Ø40', alt: '39.95', ust: '40.05', kritik: true, son: son(91, '40.5'), yanlislar: [{ deger: '4.01', nitel: null, kisi: 'Deneme Operatör', zaman: '2026-12-24T05:35:00.000Z' }] },
  { balonId: 102, no: 2, nominal: 'Delik çapı Ø20', alt: '19.98', ust: '20.02', kritik: false, son: dustu ? null : son(92, '200.1'), yanlislar: dustu ? [{ deger: '200.1', nitel: null, kisi: 'Deneme Operatör', zaman: BEKLEYEN.zaman }] : [] },
];

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  test(`Kalite işleri: sınır dışı ölçünün cevabı${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const cevaplar: unknown[] = [];
    let bekleyen = [BEKLEYEN];
    let dustu = false;
    for (const yol of ['ilk-parca/bekleyenler', 'hatali/bekleyenler', 'giris/bekleyenler', 'alet-etkileri']) {
      await page.route(`**/api/kalite-merkezi/${yol}`, (r) => r.fulfill({ json: { emirler: [], kayitlar: [], fason: [], kaynakta: [], etkiler: [] } }));
    }
    await page.route('**/api/kalite-merkezi/olcum-isleri', (r) => r.fulfill({ json: { isler: [IS] } }));
    await page.route('**/api/kalite-merkezi/olcum-isleri/41', (r) => r.fulfill({ json: { is: IS, olculer: satirlar(dustu), sonOlcumId: 92 } }));
    await page.route('**/api/kalite-merkezi/olcum-cevaplari', (r) => r.fulfill({ json: { olcumler: bekleyen } }));
    await page.route('**/api/kalite-merkezi/olcum-cevaplari/*', (r) => {
      const olcumId = Number(r.request().url().split('/').at(-1));
      cevaplar.push([olcumId, r.request().postDataJSON()]);
      if (olcumId === 92) dustu = true; else bekleyen = [];
      return r.fulfill({ json: { tamam: true, ayrilan: olcumId === 91 ? 8 : null } });
    });
    await page.route('**/api/kalite-merkezi/olcum-cevaplari/91/ayirma', (r) => r.fulfill({ json: ONIZLEME }));
    await page.route('**/api/kalite-merkezi/ayirmalar', (r) => r.fulfill({ json: { ayirmalar: [] } }));

    await ac('/kalite-merkezi');
    const satir = (metin: string) => page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: metin });
    await satir('Her 20 parça').getByRole('button', { name: 'Aç' }).click();
    const olcum = page.getByRole('dialog', { name: 'Ölçüm · ORN-UE-0208 · Op 20' });
    const soru = olcum.getByRole('group', { name: 'Balon 2 sınır dışı, değer doğru mu?' });
    await soru.getByRole('button', { name: 'Değer doğru' }).scrollIntoViewIfNeeded();
    for (const ad of ['Yanlış yazıldı', 'Değer doğru']) await expect(soru.getByRole('button', { name: ad })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await soru.getByRole('button', { name: 'Yanlış yazıldı' }).click();
    await expect(olcum.getByText(/^Yanlış yazım: 200,1/)).toBeVisible();
    await expect(olcum.getByLabel('Ölçülen değer')).toBeVisible();
    await olcum.getByRole('button', { name: 'Kapat', exact: true }).click();

    await expect(satir('Sınır dışı ölçü')).toContainText('Balon 1: 40,5');
    await satir('Sınır dışı ölçü').scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await satir('Sınır dışı ölçü').getByRole('button', { name: 'Cevapla' }).click();
    const panel = page.getByRole('dialog', { name: 'Sınır dışı ölçü · ORN-UE-0208 · Op 20' });
    for (const ad of ['Yanlış yazıldı', 'Değer doğru']) await expect(panel.getByRole('button', { name: ad })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('button', { name: 'Değer doğru' }).click();
    await expect(panel.getByText('En çok 8 parça kalite kararına ayrılacak.')).toBeVisible();
    await expect(panel.getByText('3 adet sonraki adımda')).toBeVisible();
    for (const ad of ['Vazgeç', '8 parçayı ayır']) await expect(panel.getByRole('button', { name: ad })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    expect(cevaplar).toHaveLength(1);
    await panel.getByRole('button', { name: '8 parçayı ayır' }).click();
    await expect(satir('Sınır dışı ölçü')).toHaveCount(0);
    expect(cevaplar).toEqual([[92, { cevap: 'yanlis-yazim' }], [91, { cevap: 'dogru', gorulen: { ayrilacak: 8, kalan: ONIZLEME.kalan } }]]);
  });
}

for (const buyuk of [false, true]) {
  test(`Sınır dışı ölçü: kapanan emir ve cevap veremeyen${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    for (const yol of ['ilk-parca/bekleyenler', 'hatali/bekleyenler', 'giris/bekleyenler', 'alet-etkileri']) {
      await page.route(`**/api/kalite-merkezi/${yol}`, (r) => r.fulfill({ json: { emirler: [], kayitlar: [], fason: [], kaynakta: [], etkiler: [] } }));
    }
    const [bir, iki] = satirlar(false);
    const olculer = [{ ...bir, son: { ...son(91, '40.5'), cevap: 'dogru', cevaplayabilir: false } }, { ...iki, son: { ...son(92, '200.1'), cevaplayabilir: false } }];
    await page.route('**/api/kalite-merkezi/olcum-isleri', (r) => r.fulfill({ json: { isler: [IS] } }));
    await page.route('**/api/kalite-merkezi/olcum-isleri/41', (r) => r.fulfill({ json: { is: IS, olculer, sonOlcumId: 92 } }));
    await page.route('**/api/kalite-merkezi/olcum-cevaplari', (r) => r.fulfill({ json: { olcumler: [{ ...BEKLEYEN, emirKapandi: true }] } }));

    await ac('/kalite-merkezi');
    const satir = (metin: string) => page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: metin });
    await satir('Her 20 parça').getByRole('button', { name: 'Aç' }).click();
    const olcum = page.getByRole('dialog', { name: 'Ölçüm · ORN-UE-0208 · Op 20' });
    await expect(olcum.getByText(/, değer doğru denildi$/)).toBeVisible();
    await olcum.getByText('Sınır dışı; doğru mu, ölçenin ya da kalitenin cevabı bekleniyor.').scrollIntoViewIfNeeded();
    await expect(olcum.getByRole('button', { name: 'Değer doğru', exact: true })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBe(0);
    await olcum.getByRole('button', { name: 'Kapat', exact: true }).click();

    await expect(satir('Sınır dışı ölçü')).toContainText('Emir kapandı');
    await satir('Sınır dışı ölçü').scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await satir('Sınır dışı ölçü').getByRole('button', { name: 'Cevapla' }).click();
    const panel = page.getByRole('dialog', { name: 'Sınır dışı ölçü · ORN-UE-0208 · Op 20' });
    await expect(panel.getByText('Emir kapandı: değer artık düşürülemez.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Yanlış yazıldı' })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}
