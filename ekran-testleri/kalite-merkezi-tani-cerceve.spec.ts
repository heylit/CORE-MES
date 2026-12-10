import type { Page } from '@playwright/test';
import { expect, test, YAZI_130 } from './ortak.ts';

// 4342: çerçeveli yazılar. Kutulu temel ölçü referans gibi seçilmemiş gelir; altıgen sınıf işareti ölçü sayılmaz, yanındaki ölçüye "Sınıf"
// notu olur; "(2 YERDE)" ölçü değildir. Resim testte üretilen sentetik PDF'tir (ORN- yazılar, çerçeveler çizgi).
// yorumlar: serbest metin yorumu (FreeText) kutusu ve metni (4346); sayfa metin katmanında yoktur.
function sentetikPdf(ek: readonly [number, number, number, string][] = [], yorumlar: readonly [readonly number[], string][] = []): Buffer {
  // En az 8 yazı: daha azında okuyucu metin katmanını yok sayıp görüntüden (OCR) okur.
  const yazilar: [number, number, number, string][] = [...ek,
    [620, 60, 9, 'MALZEME: ORN-AL6061'], [620, 45, 9, 'ORN-PRC-0002 REV A'], [620, 30, 9, 'OLCEK 2:1'], [60, 80, 8, 'NOTLAR'],
    [60, 68, 8, '1. KESKIN KENARLARI KIR'], [200, 420, 11, '52 ±0,1'], [244, 420, 11, '(104)'], [420, 420, 11, '24.5'], [420, 300, 11, '(2 YERDE)'],
    [200, 300, 11, 'Ø12 H7'],
  ];
  const kac = (t: string) => t.replace(/[\\()]/g, (c) => '\\' + c);
  // Altıgen "(104)" çevresinde (x 241-273, üst 430, alt 417.5), kutu "24.5" çevresinde (x 417-443).
  const cerceveler = ['241 423.75 m 246 430 l 268 430 l 273 423.75 l 268 417.5 l 246 417.5 l h S', '417 417.5 26 12.5 re S'];
  const akis = Buffer.from(['0.6 w 40 20 762 555 re S', '120 412 m 700 412 l S', ...cerceveler,
    ...yazilar.map(([x, y, b, t]) => `BT /F1 ${String(b)} Tf ${String(x)} ${String(y)} Td (${kac(t)}) Tj ET`)].join('\n'), 'latin1');
  const nesneler = [
    Buffer.from('<</Type/Catalog/Pages 2 0 R>>'), Buffer.from('<</Type/Pages/Kids[3 0 R]/Count 1>>'),
    Buffer.from(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 595]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R${yorumlar.length ? `/Annots[${yorumlar.map((_, i) => `${String(6 + i)} 0 R`).join(' ')}]` : ''}>>`),
    Buffer.from('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'),
    Buffer.concat([Buffer.from(`<</Length ${String(akis.length)}>>stream\n`), akis, Buffer.from('\nendstream')]),
    ...yorumlar.map(([r, t]) => Buffer.from(`<</Type/Annot/Subtype/FreeText/Rect[${r.join(' ')}]/Contents(${kac(t)})/DA(/Helv 10 Tf 0 g)/F 4>>`, 'latin1')),
  ];
  const parcalar: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const yerler: number[] = [];
  let boy = parcalar[0]?.length ?? 0;
  nesneler.forEach((n, i) => {
    const p = Buffer.concat([Buffer.from(`${String(i + 1)} 0 obj`), n, Buffer.from('endobj\n')]);
    yerler.push(boy); parcalar.push(p); boy += p.length;
  });
  const xref = `xref\n0 ${String(nesneler.length + 1)}\n0000000000 65535 f \n${yerler.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  parcalar.push(Buffer.from(`${xref}trailer<</Size ${String(nesneler.length + 1)}/Root 1 0 R>>\nstartxref\n${String(boy)}\n%%EOF\n`));
  return Buffer.concat(parcalar);
}

async function sahte(page: Page, ek: readonly [number, number, number, string][] = [], yorumlar: readonly [readonly number[], string][] = []): Promise<void> {
  const resim = {
    id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'c'.repeat(64), ad: 'ORN- çerçeveli resim', revizyon: 'A', aktif: true, surum: 1,
    eklendi: '2026-12-01T08:00:00.000Z', gruplarSurum: 1, karakteristikSurum: 1, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 1,
    balonlar: [], gruplar: [],
  };
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-0002', ad: 'Deneme kapak', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: { resimler: [resim], alinmamis: 0, operasyonlar: [], numunePlanlari: [] } }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: sentetikPdf(ek, yorumlar), contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/msa?*', (r) => r.fulfill({ json: { calismalar: [], esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } } }));
  await page.route('**/api/kalite-merkezi/yeterlilik?*', (r) => r.fulfill({ json: { balonlar: [], esikler: { ppkEnAz: 1.67, enAzOlcum: 25 } } }));
}

test.use({ hesap: 'ornek.yonetici' });
test('kutulu temel ölçü referans gelir, altıgen sınıf işareti ölçüye not olur, yer sayısı ölçü değildir', async ({ page, ac, ag }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001');
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  await expect(oneriler).toBeVisible({ timeout: 20_000 });
  const goster = oneriler.getByRole('button', { name: 'Göster' });
  if (await goster.count()) await goster.first().click();
  await expect(oneriler.getByText(/Sınıf 104/)).toBeVisible();
  await expect(oneriler.getByText(/Uzunluk \(temel\)/)).toBeVisible();
  await expect(oneriler.getByText('(104)', { exact: true })).toHaveCount(0);
  await expect(oneriler.getByText(/YERDE/)).toHaveCount(0);
  await page.screenshot({ path: bilgi.outputPath('tani-cerceve.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});

// Arayüz bulgusu (4342 bakışı): telefonda %130 yazıda öneri penceresinin liste alanı sıfıra iniyordu; Okuma ayarları 1280'de araç şeridini örtüyordu.
test('öneri listesi büyük yazıda da yer kaplar; Okuma ayarları araç şeridini örtmez, zemini opak', async ({ page, ac, ag }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001');
  await page.addStyleTag({ content: YAZI_130 });
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  await expect(oneriler).toBeVisible({ timeout: 20_000 });
  const liste = oneriler.locator('.tc-ay5-olcumler');
  expect((await liste.boundingBox())?.height ?? 0, 'liste en az birkaç satır yer kaplar').toBeGreaterThan(120);
  const satir = oneriler.getByText(/Sınıf 104/);
  await satir.scrollIntoViewIfNeeded();
  await expect(satir).toBeInViewport();
  await page.screenshot({ path: bilgi.outputPath('oneri-130.png') });
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    const daha = page.getByRole('button', { name: 'Daha' }).first();
    if (await daha.isVisible()) await daha.click();
    await page.getByRole('menuitem', { name: 'Okuma ayarları' }).or(page.getByRole('button', { name: 'Okuma ayarları' })).first().click();
    const panel = page.getByRole('complementary', { name: 'Okuma ayarları' });
    await expect(panel).toBeVisible();
    const serit = await page.getByRole('toolbar', { name: 'Teknik resim araçları' }).boundingBox();
    const kutu = await panel.boundingBox();
    expect(kutu && serit ? kutu.y - (serit.y + serit.height) : -1, 'panel şeridin altından başlar').toBeGreaterThanOrEqual(0);
    // Zemin opaktır: yarı saydam zeminde çizim çizgileri panelin içinden görünüyordu.
    expect(await panel.evaluate((e) => getComputedStyle(e).backgroundColor), 'panel zemini opak').toMatch(/^rgb\(/);
    await page.screenshot({ path: bilgi.outputPath('okuma-ayarlari.png') });
  }
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});

// Kullanıcı bulgusu (4342 dilim 4): not listesi parça parça okunuyordu. Numaralı madde devam satırıyla tek öğe olur, tek balon önerilir;
// içindeki ölçü sözcüğü ("R0.5") ayrı ölçü gelmez.
const NOTLAR: [number, number, number, string][] = [
  [60, 160, 8, '1- HAM MALZEME ORN-STANDART PLAKADAN ISLENECEKTIR, KALINLIK'], [72, 148, 8, 'TOLERANSI TEDARIKCI BELGESINDEN ALINACAKTIR.'],
  [60, 136, 8, '2- ORN KAPLAMA SONRASI OLCULER GECERLIDIR.'], [60, 124, 8, '3- AKSI BELIRTILMEDIKCE IC KOSELER'], [300, 124, 8, 'R0.5'],
  [330, 124, 8, 'OLACAKTIR.'],
];
test('not maddeleri devam satırlarıyla tek öğe olur, içindeki ölçü ayrı önerilmez', async ({ page, ac, ag }, bilgi) => {
  await sahte(page, NOTLAR);
  await ac('/kalite-merkezi/resimler?parca=900001');
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  await expect(oneriler).toBeVisible({ timeout: 20_000 });
  const goster = oneriler.getByRole('button', { name: 'Göster' });
  if (await goster.count()) await goster.first().click();
  await expect(oneriler.getByText(/^Not 1 · HAM MALZEME .*KALINLIK TOLERANSI/)).toHaveCount(1);
  await expect(oneriler.getByText(/^Not 2 · ORN KAPLAMA/)).toHaveCount(1);
  await expect(oneriler.getByText(/^Not 3 · AKSI .* R0\.5 OLACAKTIR\.$/)).toHaveCount(1);
  await expect(oneriler.getByText('not maddesi · 2 satır')).toHaveCount(1);
  // Toleransı olmayan satırda boş ayraç kalmaz ("Not · " değil); not maddesi tek bilgi satırı taşır, kesilen metnin tamamı ipucunda.
  const bilgiSatirlari = await oneriler.locator('.tc-ay5-metin small').allTextContents();
  expect(bilgiSatirlari.filter((t) => /^\s*·|·\s*$/.test(t)), 'boş ayraç yok').toEqual([]);
  expect(bilgiSatirlari.filter((t) => t === 'Not'), 'tür satırı tekrarlanmaz').toEqual([]);
  expect(await oneriler.getByText(/^Not 1 ·/).getAttribute('title')).toContain('TOLERANSI TEDARIKCI BELGESINDEN ALINACAKTIR.');
  await expect(oneriler.getByText('R0.5', { exact: true })).toHaveCount(0);
  await expect(oneriler.getByText(/^TOLERANSI TEDARIKCI/)).toHaveCount(0);
  // Uzun madde tek satıra kesilmez, sarar; en çok iki satır yer kaplar.
  const not1 = oneriler.getByText(/^Not 1 ·/);
  const satirBoyu = await not1.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight));
  const boy = (await not1.boundingBox())?.height ?? 0;
  expect(boy / satirBoyu, 'madde iki satıra sarar').toBeGreaterThan(1.5);
  expect(boy / satirBoyu, 'madde iki satırı geçmez').toBeLessThan(2.5);
  await not1.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  await page.screenshot({ path: bilgi.outputPath('not-maddeleri.png') });
  // %130 yazıda da liste alanı bir maddeyi ve sonrakinin başını gösterir (K1'e kadar 360'ta liste yüksekliği sıfırdı).
  await page.addStyleTag({ content: YAZI_130 });
  await not1.evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  const alan = await oneriler.locator('.tc-ay5-olcumler').boundingBox(), not2 = await oneriler.getByText(/^Not 2 ·/).boundingBox();
  expect(alan && not2 ? alan.y + alan.height - not2.y : -1, 'ikinci maddenin başı görünür').toBeGreaterThan(10);
  await page.screenshot({ path: bilgi.outputPath('not-maddeleri-130.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});

// 4346: resme sonradan yazılan serbest metin yorumu (ölçü düzeltmesi) metin katmanında yoktur; yorum katmanından okunur, öneri olur.
// Yazısı seçilebilir PDF'te görüntüden okuma uyarısı çıkmaz.
test('PDF yorumundaki ölçü önerilir; yazısı seçilebilen PDF\'te görüntü uyarısı yok', async ({ page, ac, ag }, bilgi) => {
  await sahte(page, [], [[[560, 180, 660, 200], '38 ±0.2']]);
  await ac('/kalite-merkezi/resimler?parca=900001');
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  await expect(oneriler).toBeVisible({ timeout: 20_000 });
  const goster = oneriler.getByRole('button', { name: 'Göster' });
  if (await goster.count()) await goster.first().click();
  await expect(oneriler.locator('.tc-ay5-mono').getByText('38', { exact: true })).toHaveCount(1);
  await expect(oneriler.getByText(/^PDF metninden okundu$/i)).toBeVisible();
  await expect(oneriler.getByRole('note')).toHaveCount(0);
  await page.screenshot({ path: bilgi.outputPath('yorum-olcusu.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});
