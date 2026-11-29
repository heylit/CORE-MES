import type { Page } from '@playwright/test';
import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';

// Kontrol planı penceresi (3848-3): Resim ve modeller ekranında araç çubuğundan açılır; üç genişlikte yatay taşma yok; düzenleme
// açılır ve kaydetmeden kapanır (onaysız hesabın düzenleyememesi istemci testinde: örnek hesapların hepsi onaylıdır ya da sayfayı görmez). Cevap sahte veridir: örnek veride balonlu resim yoktur; biçim sunucu testiyle (kontrol-plani.test.ts) aynıdır.
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const balon = (no: number, o: Record<string, unknown> = {}) => ({
  id: no, no, nominal: `Ø${String(no)}0`, tolerans: null, alt: '9.98', ust: '10.02', alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 20 * no, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null, ...o,
});
const RESIM = {
  id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'a'.repeat(64), ad: 'ORN- gövde resmi', revizyon: 'C', aktif: true, surum: 3,
  eklendi: '2026-11-20T08:00:00.000Z', gruplarSurum: 2, karakteristikSurum: 2, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 4,
  balonlar: [
    balon(1, { kritik: true, sinif: 'CC', alet: 'ORN- mikrometre', yontem: 'elle', olusturanOperasyonId: 101, tepkiPlani: 'ORN- tezgâhı durdur, son 50 parçayı ayır, kaliteye haber ver' }),
    balon(2, { tolerans: '±0,05', alt: null, ust: null, sinif: 'SC', yontem: 'cmm', olusturanOperasyonId: 102, siklik: 'Her 20 parça' }),
    balon(3, { nominal: 'Ra 1,6', tur: 'Yüzey', alt: null, ust: '1.6' }),
  ],
  gruplar: [
    { id: 5, ad: 'Çaplar', balonlar: [1, 2], operasyonlar: [{ operasyonId: 101, opNo: 10 }, { operasyonId: 102, opNo: 20 }] },
  ],
};
const PARCA = {
  resimler: [RESIM], alinmamis: 0,
  operasyonlar: [{ operasyonId: 101, opNo: 10, ad: 'Torna ön işleme' }, { operasyonId: 102, opNo: 20, ad: 'Freze son işleme' }],
  numunePlanlari: [
    { opNo: 10, surum: 1, kurallar: [{ kimlik: 'a', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }, { kimlik: 'b', ne: 'her', n: 50, kim: ['operator'], balonlar: 'kritik' }] },
  ],
};

async function sahte(page: Page): Promise<void> {
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: PARCA }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: PDF, contentType: 'application/pdf' }));
}

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('kontrol planı açılır: aşama, sütunlar, tepki planı; yatay taşma yok; düzenleme penceresi kaydetmeden kapanır', async ({ page, ag, ac }, bilgi) => {
    await sahte(page);
    await ac('/kalite-merkezi/resimler?parca=900001');
    // Genişte araç çubuğu sol panelde, telefonda Parça sekmesindedir.
    const panel = page.getByRole('button', { name: 'Yan panelleri göster' });
    // 3913: isVisible() beklemez; sayfa çizilmeden bakılırsa g768'de düğme sonradan gelir ve sekme yolu boşa bekler. Önce ikisinden biri görünür.
    const parcaSekmesi = page.getByRole('tab', { name: 'Parça', exact: true });
    await expect(panel.or(parcaSekmesi).first()).toBeVisible();
    if (await panel.isVisible()) await panel.click();
    else await parcaSekmesi.click();
    await page.getByRole('button', { name: 'Kontrol planı' }).click();
    const p = page.getByRole('dialog', { name: 'Kontrol planı' });
    await expect(p.getByText(/Aşama: Ön seri/)).toBeVisible();
    await expect(p.getByText('ORN- tezgâhı durdur, son 50 parçayı ayır, kaliteye haber ver').first()).toBeVisible();
    await expect(p.getByText('Ölçüm tanımlı değil').first()).toBeVisible();
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(await kesilenBasliklar(page)).toEqual([]);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani.png'), fullPage: true });
    await p.getByRole('button', { name: 'Aşama ve tepki planını düzenle' }).click();
    await expect(p.getByLabel('Aşama')).toHaveValue('on_seri');
    await p.getByLabel('Balon 3 tepki planı').fill('ORN- yeniden işle');
    expect((await tasmaOlc(page)).belge, 'yatay taşma (düzenleme)').toBeLessThanOrEqual(0);
    // Odaktaki alanın satırı yana kaymaz: tabloda kaydırma eylemi yok, alan pencerenin içinde kalır.
    const alan = await p.getByLabel('Balon 3 tepki planı').boundingBox();
    const pencere = await p.boundingBox();
    expect(alan && pencere ? alan.x >= pencere.x : false, 'odaktaki tepki alanı görünür').toBe(true);
    await page.screenshot({ path: bilgi.outputPath('kontrol-plani-duzenle.png'), fullPage: true });
    await p.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(p.getByRole('button', { name: 'Aşama ve tepki planını düzenle' })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => y.includes('kontrol-tablosu')), 'vazgeçince yazılmaz').toEqual([]);
  });
});
