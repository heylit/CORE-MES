import type { Locator, Page } from '@playwright/test';
import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';

// MSA / GRR penceresi (3848-4): Resim ve modeller ekranında araç çubuğundan açılır; liste, sonuç ve ölçüm girişi üç genişlikte
// yatay taşmaz; giriş kaydetmeden kapanır.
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

const CALISMA = {
  id: 5, resimId: 1, balonNo: 1, olcu: 'Ø10', alet: 'ORN- mikrometre', parcaSayisi: 10, tekrarSayisi: 2, operatorler: ['A', 'B', 'C'],
  olcumler: [0, 1, 2].map((o) => Array.from({ length: 10 }, (_, p) => [10 + p * 0.002 + o * 0.0002, 10 + p * 0.002 + o * 0.0002 + 0.0003].map((v) => Number(v.toFixed(4))))),
  surum: 2, guncellendi: '2026-11-29T10:00:00.000Z', durum: 'sartli',
  sonuc: { ev: 0.00049, av: 0.00032, grr: 0.00059, pv: 0.00295, tv: 0.00301, yuzdeEv: 16.3, yuzdeAv: 10.6, yuzdeGrr: 19.6, yuzdePv: 98, tolerans: 0.025, yuzdeGrrTolerans: 14.2, ndc: 7 },
};
const MSA = { calismalar: [CALISMA, { ...CALISMA, id: 6, balonNo: 2, olcu: 'Ø20', durum: null, sonuc: null, alet: null }], esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } };

async function sahte(page: Page): Promise<void> {
  // 4061 d: kontrol planı sekmesi açılışta açıktır, PFMEA bağını okur.
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: PARCA }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: PDF, contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/msa?*', (r) => r.fulfill({ json: MSA }));
}

// 4207 C, 4307 c: tablolar Tablo kipindeki çalışma alanının sekmeleridir (üç genişlikte aynı yol; sayfa kip=tablo ile açılır).
async function isSekmesi(page: Page, ad: string): Promise<Locator> {
  const alan = page.getByRole('region', { name: 'Çalışma alanı' });
  // 4307 c: sekmeler resmin üstündeki tek sıradadır, paneller çalışma alanında.
  await page.getByRole('tablist', { name: 'Çalışma alanı' }).getByRole('tab', { name: ad, exact: true }).click();
  const panel = alan.getByRole('tabpanel', { name: ad, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

test.use({ hesap: 'ornek.yonetici' });
test('MSA listesi, sonuç ve ölçüm girişi açılır; yatay taşma yok; giriş kaydetmeden kapanır', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
  const p = await isSekmesi(page, 'MSA / GRR');
  await expect(p.getByText('%14,2 (tolerans)').first()).toBeVisible();
  await expect(p.getByText('Eksik ölçüm').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (liste)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('msa-liste.png'), fullPage: true });
  await p.getByRole('button', { name: 'Aç' }).first().click();
  await expect(p.getByLabel('GRR sonucu').getByText('Şartlı')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma (sonuç)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('msa-sonuc.png'), fullPage: true });
  await p.getByRole('button', { name: 'Ölçümleri düzenle' }).click();
  await p.getByRole('tab', { name: 'B' }).click();
  await p.getByLabel('Tekrar sayısı').selectOption('3');
  await p.getByLabel('B parça 1 tekrar 3').fill('10,0003');
  // Yazılan değer hücrede tam görünür (kesilmez) ve odaktaki hücre pencerenin içinde kalır.
  const hucre = p.getByLabel('B parça 1 tekrar 3');
  expect(await hucre.evaluate((e: HTMLInputElement) => e.scrollWidth <= e.clientWidth), 'hücre değeri kesilmez').toBe(true);
  const kutu = await hucre.boundingBox();
  const pencere = await p.boundingBox();
  expect(kutu && pencere ? kutu.x >= pencere.x : false, 'odaktaki hücre görünür').toBe(true);
  expect((await tasmaOlc(page)).belge, 'yatay taşma (giriş)').toBeLessThanOrEqual(0);
  expect(await kesilenBasliklar(page)).toEqual([]);
  await page.screenshot({ path: bilgi.outputPath('msa-giris.png'), fullPage: true });
  await p.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(p.getByRole('button', { name: 'Ölçümleri düzenle' })).toBeVisible();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar.filter((y) => y.includes('/msa/')), 'vazgeçince yazılmaz').toEqual([]);
});
