import type { Locator, Page } from '@playwright/test';
import { expect, kesilenBasliklar, tasmaOlc, test, yazi130 } from './ortak.ts';

// Proses yeterliliği penceresi (3848-5): Resim ve modeller ekranında araç çubuğundan açılır; tablo üç genişlikte yatay taşmaz,
// başlık kesilmez; salt okumadır, yazma isteği gitmez.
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

const seri = (n: number, taban: number, adim: number) => Array.from({ length: n }, (_, i) => Number((taban + ((i * 7) % 5) * adim).toFixed(4)));
const YETERLILIK = {
  balonlar: [
    { no: 1, degerler: seri(40, 9.996, 0.002), emirSayisi: 3, ilk: '2026-11-01T08:00:00.000Z', son: '2026-11-28T08:00:00.000Z', kirpildi: false },
    { no: 2, degerler: seri(12, 9.99, 0.004), emirSayisi: 1, ilk: '2026-11-20T08:00:00.000Z', son: '2026-11-21T08:00:00.000Z', kirpildi: false },
    { no: 3, degerler: seri(250, 0.8, 0.1), emirSayisi: 9, ilk: '2026-10-01T08:00:00.000Z', son: '2026-11-28T08:00:00.000Z', kirpildi: true },
  ],
  esikler: { ppkEnAz: 1.67, enAzOlcum: 25 },
};

async function sahte(page: Page): Promise<void> {
  // 4061 d: kontrol planı sekmesi açılışta açıktır, PFMEA bağını okur.
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: PARCA }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: PDF, contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/yeterlilik?*', (r) => r.fulfill({ json: YETERLILIK }));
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
test('Proses yeterliliği tablosu açılır; yatay taşma yok; kesilen başlık yok; yazma yok', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001&kip=tablo');
  const p = await isSekmesi(page, 'Cp / Cpk');
  await expect(p.getByText(/Eşik: Ppk en az 1,67\. En az 25 ölçüm\./)).toBeVisible();
  await expect(p.getByText('Sınır yok').first()).toBeVisible();
  await expect(p.getByText('250 (son) · 9 emir').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kesilenBasliklar(page)).toEqual([]);
  const pencere = await p.boundingBox();
  for (const ad of ['Ppk', 'Cpk', 'Pp', 'Cp', 'Ortalama']) {
    const k = await p.getByText(ad, { exact: true }).first().boundingBox();
    expect(k, `${ad} görünür`).not.toBeNull();
    if (k !== null && pencere !== null) expect(k.x + k.width, `${ad} kaydırmadan pencere içinde`).toBeLessThanOrEqual(pencere.x + pencere.width);
  }
  await page.screenshot({ path: bilgi.outputPath('yeterlilik.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'salt okuma').toEqual([]);
});

// 4877 D4b: Ölçüm analizi aynı ölçümlerden okur; seçilen karakteristiğin grafiği tablonun altında açılır.
for (const buyuk of [false, true]) {
  test(`Ölçüm analizi emir ölçümleri${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await sahte(page);
    const sinirli = { ...RESIM, balonlar: RESIM.balonlar.map((b) => (b.no === 2 ? { ...b, alt: '9.95', ust: '10.05' } : b)) };
    await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: { ...PARCA, resimler: [sinirli] } }));
    await page.route('**/api/kalite-merkezi/studyo/parcalar', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, resim: 1, model: 0, balon: 3, numunePlani: 1, merkezde: 1 }] } }));
    await ac('/kalite-merkezi/olcum-analizi');
    const alan = page.getByRole('region', { name: 'Emirlerde girilen ölçümler' });
    await alan.getByRole('button', { name: /^Parça/ }).click();
    await page.getByRole('option', { name: /ORN-PRC-1042/ }).click();
    const tablo = alan.getByRole('table', { name: 'Proses yeterliliği' });
    const satir = (ad: string) => tablo.getByRole('row').filter({ hasText: ad });
    await expect(satir('1 · Ø10')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await satir('1 · Ø10').click();
    await expect(alan.getByRole('heading', { name: 'ORN-PRC-1042: 1 · Ø10' })).toBeInViewport({ ratio: 1 });
    await expect(alan.getByText('Bireysel değerler (I) grafiği')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBe(0);
    await satir('2 · Ø20').click();
    await expect(alan.getByText(/yetersiz veri\. 12 ölçüm var, en az 25 gerekir/)).toBeInViewport({ ratio: 1 });
    await expect(alan.getByText('Bireysel değerler (I) grafiği')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBe(0);
  });
}
