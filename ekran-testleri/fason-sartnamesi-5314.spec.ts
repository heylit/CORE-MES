import type { Page } from '@playwright/test';
import { siparisEmriKagidi, type SiparisEmriGirdisi } from '#paylasilan/satin-alma-belgeleri.ts';
import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 5314: fason kalemin iş emrine sabitlenen şartnamesi Satınalma Sipariş Emri'nde kalemde adıyla, ayrıntısı tablonun altında basılır. Kâğıt iki
// yerde çizilir: belge yazanda sunucunun PDF modeli, yalnız okuyanda tarayıcının kâğıdı; ikisi de aynı metni gösterir. Veri sentetiktir (ORN-).
const SARTNAMELER = [
  { ad: 'KPL-ORN ORN çinko kaplama, sürüm 2', ayrinti: ['Kalınlık: 8 µm · Pasivasyon: ORN siyah', 'Standart: ORN-STD-1 (yöntem: Parça bağlantı elemanıysa)', 'İstenen belge: ORN uygunluk belgesi'] },
];
const [T5, ...DIGER] = TALEPLER as [Record<string, unknown> & { kalemler: { id: string }[] }, ...Record<string, unknown>[]];
const FASON = { isEmriId: 7, uretimEmriId: 3, emirNo: 'ORN-E-GIZLI', opNo: 40, adim: 'ORN kaplama', firmaId: 11, firmaAdi: 'ORN Çelik Ticaret', sartnameler: SARTNAMELER };
const TALEP = { ...T5, kalemBaglari: [{ kalemId: T5.kalemler[1]!.id, uygulanan: null, fason: FASON }] };
const BASLIK = 'Kalem 2 şartnamesi: KPL-ORN ORN çinko kaplama, sürüm 2';
const ADI = 'Şartname: KPL-ORN ORN çinko kaplama, sürüm 2 (tablonun altında)';

async function emriAc(page: Page, ac: (yol: string) => Promise<unknown>) {
  await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilisCevabi.parse({
    kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: [TALEP, ...DIGER], tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
  }) }));
  await ac('/satin-alma/siparisler');
  await page.getByRole('button', { name: 'SP-ORN-0105 sipariş emri PDF' }).first().click();
  return page.getByRole('dialog', { name: 'Satınalma Sipariş Emri' });
}

test.describe('5314 Sipariş Emri, yalnız okuyan', () => {
  test.use({ hesap: 'ornek.mudur' });

  test('tarayıcının kâğıdında şartname kalemde adıyla, ayrıntısı tablo ile Sipariş notu arasında; iç emir no basılmaz', async ({ page, ac }) => {
    const pencere = await emriAc(page, ac);
    const kagit = pencere.locator('.doc-siparis-emri');
    await expect(kagit).toBeVisible({ timeout: 15_000 });
    await expect(kagit.locator('.ekf-kalem tbody tr').nth(1).getByText(ADI)).toBeVisible();
    await expect(kagit.locator('.ekf-kalem tbody tr').first()).not.toContainText('Şartname');
    const y = async (metin: string) => (await kagit.getByText(metin, { exact: true }).boundingBox())!.y;
    const sira = [(await kagit.locator('.ekf-kalem').boundingBox())!.y, await y(BASLIK), ...(await Promise.all(SARTNAMELER[0]!.ayrinti.map(y))), await y('Sipariş notu')];
    expect(sira).toEqual([...sira].sort((a, b) => a - b));
    await expect(kagit).not.toContainText('ORN-E-GIZLI');
    // Uzun satır kâğıttan taşmaz.
    expect(await kagit.evaluate((k) => k.scrollWidth - k.clientWidth)).toBeLessThanOrEqual(1);
  });
});

test.describe('5314 Sipariş Emri, belge yazan', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('PDF modelinden çizilen kâğıt aynı metni gösterir', async ({ page, ac }) => {
    const bos = { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '' };
    const kalem = { kod: '', ek: [], miktar: 3, birim: 'kg', net: 88, teslim: '2026-12-05' };
    const g: SiparisEmriGirdisi = {
      siparisNo: 'SP-ORN-0105', siparisTarihi: '2026-11-25', rfqNo: null, talepNo: 'ST-ORN-0205', tedarikci: { ad: 'ORN Çelik Ticaret', kod: '', eposta: '' },
      veren: { kurum: 'ORN Kurum', birim: 'Satın Alma', hazirlayan: '', eposta: '' }, odeme: '', paraBirimi: 'TRY', teslimYeri: '', not: '',
      kalemler: [{ ...kalem, ad: 'ORN-MIL' }, { ...kalem, ad: 'ORN-KAPLAMA', sartnameler: SARTNAMELER }], nakliye: null, digerMasraf: null, kdvOrani: 20, onaylayan: null,
    };
    const { logo: _l, ...kagit } = siparisEmriKagidi(g, { ...bos, teslimYeri: '', kdvOrani: '', sartname: '', genelSartlar: [] }, null);
    await page.route('**/api/satin-alma-talepleri/*/belgeler/siparis-emri/kagit**', (r) => r.fulfill({ json: { kagit, sartname: null, logo: null } }));
    const pencere = await emriAc(page, ac);
    const sayfa = pencere.locator('svg.sa-kagit-sayfa').first();
    await expect(sayfa).toBeVisible({ timeout: 20_000 });
    for (const m of [BASLIK, ...SARTNAMELER[0]!.ayrinti]) await expect(sayfa.locator('text', { hasText: m })).toHaveCount(1);
    await expect(sayfa.locator('text', { hasText: 'Şartname: KPL-ORN' })).toHaveCount(1);
    await expect(pencere.getByRole('note').filter({ hasText: 'gösterilemedi' })).toHaveCount(0);
  });
});
