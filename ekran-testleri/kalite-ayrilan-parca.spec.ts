import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 4877 D3c: sınır dışı ölçümle ayrılan parçanın kararı Kalite işleri listesinden verilir.
// Cevaplar sahte ve sentetiktir; gerçek uçlar sunucu testindedir (sunucu/moduller/kalite-merkezi/ayirma).
const AYIRMA = {
  id: 5, uretimEmriId: 7, emirNo: 'ORN-UE-0208', parcaNo: 'ORN-FLN-80', isEmriId: 70, opNo: 20, makine: { id: 3, ad: 'ORN torna' }, balonNo: 1, nominal: 'Dış çap Ø40', alt: '39.95', ust: '40.05',
  deger: '40.5', nitel: null, olcumZamani: '2026-12-24T05:35:00.000Z', kisi: 'Deneme Operatör', zaman: '2026-12-24T05:40:00.000Z', acik: 8, sonradanSayilan: 2,
  kalan: [{ yer: 'sonraki-adim', adet: 3 }, { yer: 'fasonda', adet: 2 }], neden: null,
};
const LOTLAR = [{ refakatPartisiId: 41, etiket: 'ORN-L1', adet: 5 }, { refakatPartisiId: 42, etiket: 'ORN-L2', adet: 3 }];
const ayrinti = (acik: number) => ({
  ...AYIRMA, acik, lotlar: acik === 8 ? LOTLAR : LOTLAR.slice(1), yerinde: acik, yolda: 0, hataliYolu: 'hatali', hurdaNedenleri: [{ kod: 'ORN-CZ', ad: 'Çizik' }], kararlar: [], adimlar: [],
});

test.use({ hesap: 'ornek.yonetici' });

for (const buyuk of [false, true]) {
  test(`Kalite işleri: ayrılan parçanın kararı${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const kararlar: unknown[] = [];
    let acik = 8;
    for (const yol of ['ilk-parca/bekleyenler', 'hatali/bekleyenler', 'giris/bekleyenler', 'alet-etkileri', 'olcum-isleri', 'olcum-cevaplari']) {
      await page.route(`**/api/kalite-merkezi/${yol}`, (r) => r.fulfill({ json: { emirler: [], kayitlar: [], fason: [], kaynakta: [], etkiler: [], isler: [], olcumler: [] } }));
    }
    await page.route('**/api/kalite-merkezi/ayirmalar', (r) => r.fulfill({ json: { ayirmalar: acik === 0 ? [] : [{ ...AYIRMA, acik }] } }));
    await page.route('**/api/kalite-merkezi/ayirmalar/5', (r) => r.fulfill({ json: ayrinti(acik) }));
    await page.route('**/api/kalite-merkezi/ayirmalar/5/karar', (r) => {
      const g = r.request().postDataJSON() as { karar: string; adet: number };
      kararlar.push(g);
      acik -= g.adet;
      return r.fulfill({ json: { karar: g.karar, acik, uyari: null, ncr: null, hedefEmir: g.karar === 'hatali' ? { id: 71, emirNo: 'ORN-UE-0208-K1' } : null } });
    });

    await ac('/kalite-merkezi');
    const satir = page.getByRole('region', { name: 'Kalite işleri' }).getByRole('row').filter({ hasText: 'Ayrılan parça' });
    await expect(satir).toContainText('Balon 1: 40,5');
    await satir.scrollIntoViewIfNeeded();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await satir.getByRole('button', { name: 'Karar ver' }).click();

    const panel = page.getByRole('dialog', { name: 'Ayrılan parça · ORN-UE-0208 · Op 20' });
    await expect(panel.getByText('3 adet sonraki adımda, 2 adet fasonda')).toBeVisible();
    await panel.getByRole('button', { name: /^Sağlam/ }).click();
    await panel.getByLabel('Lot').selectOption('41');
    await panel.getByLabel('Adet').fill('5');
    await expect(panel.getByRole('button', { name: 'Sağlam: 5 adet' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('button', { name: 'Sağlam: 5 adet' }).click();

    // Kalan parçanın işi pencereyi yeniden açar; önceki pencerede yapılan seçim ona taşınmaz.
    await expect(panel.getByText('5 adet sağlam, üretime döndü; 3 adet karar bekliyor')).toBeVisible();
    await panel.getByRole('button', { name: /^Hatalı/ }).click();
    await panel.getByLabel(/Hatanın nedeni/).selectOption('ORN-CZ');
    await panel.getByLabel(/Hatanın nedeni/).scrollIntoViewIfNeeded();
    await expect(panel.getByRole('button', { name: 'Hatalı: 3 adet' })).toBeInViewport({ ratio: 1 });
    expect((await tasmaOlc(page)).belge).toBe(0);
    await panel.getByRole('button', { name: 'Hatalı: 3 adet' }).click();
    await expect(satir).toHaveCount(0);
    expect(kararlar).toEqual([{ karar: 'saglam', adet: 5, refakatPartisiId: 41 }, { karar: 'hatali', hurdaNedeniKodu: 'ORN-CZ', adet: 3 }]);
  });
}
