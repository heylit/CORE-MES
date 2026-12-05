import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4206 D1a: PPAP dosyasında öğe seçilince o adımın gerçek verisi (1 balon listesi, 8 MSA, 14 numuneler) ayrıntıda tablo olarak görünür.
// Üç genişlikte yatay taşma yok, yazma yok. Cevap sahte veridir (ORN-).
const oge = (n: number, ek: Record<string, unknown> = {}) => ({
  oge: n, ad: `ORN- öğe ${String(n)}`, gerek: n === 15 || n === 16 ? 'sakla' : 'gonder', kaynak: 'elle', durum: null, ozet: null, yol: null,
  elleDurum: null, musteriGeregi: null, aciklama: null, guncelleyenAd: null, guncelleme: null, ...ek,
});
const DOSYA = {
  dosya: {
    id: 7, resimId: 3, malzemeNo: 40, parcaKodu: 'ORN-001', parcaAdi: 'ORN- Flanş', revizyon: 'B', seviye: 3, neden: 'yeni-parca', pswDurumu: 'hazirlaniyor',
    acilis: '2026-11-30T07:30:00.000Z', aciklama: null, acanAd: 'Deneme Mühendis', surum: 4, kapali: false, gonderilecek: 16, hazir: 2,
  },
  ogeler: Array.from({ length: 18 }, (_, i) => {
    const n = i + 1;
    if (n === 1) return oge(1, { ad: 'Tasarım kaydı (balonlu resim)', kaynak: 'resim', durum: 'tamam', ozet: 'Rev B, 3 balon' });
    if (n === 8) return oge(8, { ad: 'Ölçüm sistemi analizi (MSA)', kaynak: 'msa', durum: 'bekliyor', ozet: '2 çalışma, 1 ölçümü eksik' });
    if (n === 14) return oge(14, { ad: 'Örnek parçalar' });
    return oge(n);
  }),
};
const ICERIK: Record<number, unknown> = {
  1: { tur: 'resim', resimId: 3, revizyon: 'B', balonlar: [
    { no: 1, nominal: 'Ø10', tolerans: null, alt: '9.95', ust: '10.05', tur: null, kritik: false, sinif: 'CC' },
    { no: 2, nominal: 'Ra 1,6', tolerans: null, alt: null, ust: '1.6', tur: 'Yüzey', kritik: true, sinif: null },
    { no: 3, nominal: '45°', tolerans: '±0,5°', alt: null, ust: null, tur: null, kritik: false, sinif: 'SC' },
  ] },
  8: { tur: 'msa', calismalar: [
    { id: 21, balonNo: 1, olcu: 'Ø10', alet: 'ORN- mikrometre 0-25', yuzdeGrr: 12.5, yuzdeGrrTolerans: 8.25, ndc: 7, durum: 'yeterli', guncellendi: '2026-11-28T08:00:00.000Z' },
    { id: 23, balonNo: 3, olcu: '45°', alet: 'ORN- açı ölçer', yuzdeGrr: 21.4, yuzdeGrrTolerans: null, ndc: 4, durum: 'sartli', guncellendi: '2026-11-28T09:00:00.000Z' },
    { id: 22, balonNo: 4, olcu: null, alet: null, yuzdeGrr: null, yuzdeGrrTolerans: null, ndc: null, durum: null, guncellendi: '2026-11-29T08:00:00.000Z' },
  ] },
  14: { tur: 'numune', numuneler: [
    { id: 31, emirNo: 'ORN-UE-0042', opNo: 10, neden: 'İlk parça', balonSayisi: 3, parcaSayisi: 5, karar: 'onay', istendi: '2026-11-27T08:00:00.000Z' },
    { id: 32, emirNo: null, opNo: 20, neden: 'Periyodik kontrol', balonSayisi: 1, parcaSayisi: null, karar: null, istendi: '2026-11-26T08:00:00.000Z' },
  ] },
};

async function sahte(page: Page): Promise<void> {
  await page.route(/\/api\/kalite-merkezi\/ppap(\?.*)?$/, (r) => r.fulfill({ json: { dosyalar: [DOSYA.dosya] } }));
  await page.route('**/api/kalite-merkezi/ppap/7', (r) => r.fulfill({ json: DOSYA }));
  await page.route(/\/api\/kalite-merkezi\/ppap\/7\/ogeler\/\d+\/icerik$/, (r) => {
    const n = Number(/ogeler\/(\d+)\//.exec(r.request().url())?.[1]);
    return r.fulfill({ json: { icerik: ICERIK[n] ?? { tur: 'yok' } } });
  });
}

test.use({ hesap: 'ornek.yonetici' });
test('PPAP öğe ayrıntısında balon listesi, MSA ve numuneler tablo olarak görünür; taşma yok, yazma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/ppap');
  await page.getByText('PPAP-7').first().click();
  const nav = page.getByRole('navigation', { name: 'PPAP öğeleri' });
  await expect(nav).toBeVisible();
  const genis = (page.viewportSize()?.width ?? 0) >= 768;
  const sec = async (ad: string) => {
    if (!genis && await page.getByRole('button', { name: 'Öğeler' }).isVisible()) await page.getByRole('button', { name: 'Öğeler' }).click();
    await nav.getByText(ad).click();
  };
  await sec('Tasarım kaydı (balonlu resim)');
  const balon = page.getByRole('table', { name: 'Balon listesi' });
  await expect(balon).toBeVisible();
  await expect(balon.getByText('9,95 – 10,05')).toBeVisible();
  await expect(balon.getByText('≤ 1,6')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (balon listesi)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-balon.png'), fullPage: true });
  await sec('Ölçüm sistemi analizi (MSA)');
  const msa = page.getByRole('table', { name: 'MSA çalışmaları' });
  await expect(msa.getByText('Değerlendirilmedi')).toBeVisible();
  await expect(msa.getByText('Balon kaldırıldı')).toBeVisible();
  // %GRR tabanı satırda yazılır: toleranslı çalışma "tolerans", toleranssız "toplam".
  await expect(msa.getByRole('row', { name: /Ø10/ })).toContainText('8,25 tolerans');
  await expect(msa.getByRole('row', { name: /45°/ })).toContainText('21,40 toplam');
  expect((await tasmaOlc(page)).belge, 'yatay taşma (MSA)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-msa.png'), fullPage: true });
  await sec('Örnek parçalar');
  const numune = page.getByRole('table', { name: 'Numuneler' });
  await expect(numune.getByText('ORN-UE-0042')).toBeVisible();
  await expect(numune.getByText('Kararsız')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (numuneler)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('ppap-numune.png'), fullPage: true });
  await sec('ORN- öğe 3');
  await expect(page.getByRole('heading', { name: '3. ORN- öğe 3' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Öğenin verisi' })).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'yazma yok').toEqual([]);
});
