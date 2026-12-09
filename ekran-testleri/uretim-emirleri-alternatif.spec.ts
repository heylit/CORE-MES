import { emirAlternatifleriCevabi } from '#paylasilan/sozlesme/emir-alternatifleri.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4280 D4: emrin Malzeme sekmesinde "Alternatif malzeme" bölümü ve seçim penceresi. Sunucu cevabı yolda verilir (ortak veritabanı
// değişmez); sentetik ORN- örnekler sözleşmeye karşı doğrulanır. Üç genişlikte taşma yok, yazma isteği gitmez.
const ONAY = { id: 51, onayNo: 'ORN-ONAY-1', firmaAd: 'ORN-FIRMA', baslangic: '2026-01-01', bitis: null, kalan: '20.000', neden: null, ozetDegisti: false };
const CEVAP = emirAlternatifleriCevabi.parse({
  emirId: 2, surum: 3, acik: true,
  bilesenler: [
    {
      anaNo: 10, anaKod: 'ORN-HAM-1', anaAd: 'Ornek cubuk uzun adli hammadde karti', birim: 'kg', ihtiyac: '12.500', ikame: null, satinAlmaUymayan: null,
      secenekler: [
        { no: 21, kod: 'ORN-ALT-1', ad: 'Ornek alternatif', setId: 3, setAdi: 'ORN-SET', kosul: { sonuc: 'gecer', nedenler: [] }, ekIslem: 'Isil islem', onaylar: [], engel: null, ppap: false },
        { no: 22, kod: 'ORN-ALT-2', ad: null, setId: 3, setAdi: 'ORN-SET', kosul: { sonuc: 'onay-ister', nedenler: ['müşteri onayı gerekir'] }, ekIslem: null,
          onaylar: [ONAY, { ...ONAY, id: 52, onayNo: 'ORN-ONAY-2', ozetDegisti: true }], engel: null, ppap: false },
        { no: 23, kod: 'ORN-ALT-3', ad: null, setId: 4, setAdi: 'ORN-SET-2', kosul: { sonuc: 'belirsiz', nedenler: ['siparişsiz emirde müşteri bilinmiyor'] }, ekIslem: null, onaylar: [], engel: null, ppap: false },
        { no: 24, kod: 'ORN-ALT-4', ad: null, setId: 4, setAdi: 'ORN-SET-2', kosul: { sonuc: 'gecmez', nedenler: ['mamul kapsam dışı'] }, ekIslem: null, onaylar: [], engel: 'Koşul dışı: mamul kapsam dışı', ppap: false },
      ],
    },
    {
      anaNo: 11, anaKod: 'ORN-HAM-2', anaAd: null, birim: 'adet', ihtiyac: '4.000', secenekler: [], satinAlmaUymayan: null,
      ikame: { alternatifNo: 31, kod: 'ORN-ALT-9', kart: 'ORN-SET', kaynak: 'Üretim emri', zaman: '2026-12-09T08:00:00+03:00', onayNo: 'ORN-ONAY-1', miktar: '4.000', asim: true, geriAlinir: true },
    },
  ],
});

test('4280 emir Malzeme sekmesi: alternatif bölümü, koşul rozetleri ve seçim penceresi', async ({ page, ag, ac }, bilgi) => {
  await page.route(/\/api\/uretim-emirleri\/2\/alternatifler$/, (r) => r.fulfill({ json: CEVAP }));
  await ac('/uretim-emirleri/2?sekme=malzeme');
  const bolum = page.getByRole('region', { name: 'Alternatif malzeme' });
  await expect(bolum.getByText('ORN-HAM-1').first()).toBeVisible();
  await expect(bolum.getByText('İhtiyaç onaydan düşülen miktarı aştı')).toBeVisible();
  await expect(bolum.getByRole('button', { name: 'Geri al' })).toBeVisible();
  await bolum.scrollIntoViewIfNeeded();
  expect((await tasmaOlc(page)).belge, 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('4280-emir-alternatif.png'), fullPage: true });

  await bolum.getByRole('button', { name: 'Alternatif seç' }).click();
  const pencere = page.getByRole('dialog');
  for (const r of ['Geçer', 'Müşteri onayıyla', 'Koşul doğrulanamadı', 'Koşul dışı']) await expect(pencere.getByText(r, { exact: true })).toBeVisible();
  await expect(pencere.getByRole('radio', { name: /ORN-ALT-4/ })).toBeDisabled();
  await pencere.getByRole('radio', { name: /ORN-ALT-2/ }).check();
  await pencere.getByRole('radio', { name: /ORN-ONAY-2/ }).check();
  await expect(pencere.getByRole('alert')).toContainText('kapsamı değişti');
  await expect(pencere.getByRole('button', { name: 'Alternatifle değiştir' })).toBeDisabled();
  expect((await tasmaOlc(page)).belge, 'pencere açıkken sayfa yatay taşmaz').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('4280-emir-alternatif-pencere.png'), fullPage: true });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'seçim yapılmadan yazma yok').toEqual([]);
});
