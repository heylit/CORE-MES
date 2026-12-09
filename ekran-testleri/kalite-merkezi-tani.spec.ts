import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4306: Okuma ayarları > Tanı. Balonlu resim yeniden okununca Tanı ölçüleri buluyor ama hiçbiri eklenemiyordu; artık balonu olmayan
// ölçüler öneri listesine gelir, balonu olan gelmez. Ham yazılar okuma sırasıyladır (önce ölçüler, yukarıdan aşağı, soldan sağa).
// Resim testte üretilen vektör yazılı sentetik PDF'tir (ORN- yazılar); ölçüler içerik akışında karışık sıradadır (CAD çıktısı gibi).
function sentetikPdf(): Buffer {
  // En az 8 yazı: daha azında okuyucu metin katmanını yok sayıp görüntüden (OCR) okur.
  const yazilar: [number, number, number, string][] = [
    [620, 60, 9, 'MALZEME: ORN-C45'], [120, 420, 11, 'Ø25 h7'], [380, 520, 11, '120 ±0,2'], [620, 45, 9, 'ORN-PRC-0001 REV C'], [250, 300, 11, '40'],
    [60, 80, 8, 'NOTLAR'], [60, 68, 8, '1. KESKIN KENARLARI KIR'], [470, 380, 11, 'M8x1.25'], [700, 420, 11, '30 ±0,1'], [620, 30, 9, 'OLCEK 1:1'],
  ];
  const kac = (t: string) => t.replace(/[\\()]/g, (c) => '\\' + c);
  const akis = Buffer.from(['0.6 w 40 20 762 555 re S', '100 300 m 700 300 l S',
    ...yazilar.map(([x, y, b, t]) => `BT /F1 ${String(b)} Tf ${String(x)} ${String(y)} Td (${kac(t)}) Tj ET`)].join('\n'), 'latin1');
  const nesneler = [
    Buffer.from('<</Type/Catalog/Pages 2 0 R>>'), Buffer.from('<</Type/Pages/Kids[3 0 R]/Count 1>>'),
    Buffer.from('<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 595]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>'),
    Buffer.from('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'),
    Buffer.concat([Buffer.from(`<</Length ${String(akis.length)}>>stream\n`), akis, Buffer.from('\nendstream')]),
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

const balon = (no: number, nominal: string) => ({
  id: no, no, nominal, tolerans: null, alt: null, ust: null, alet: null, siklik: null, kritik: false, yontem: null, olcuAletiGerekir: false,
  tur: null, sayfa: 1, x: 20 * no, y: 20, yaziKutusu: null, yer: null, yerKipi: null, yerKontrol: false, surum: 1, sinif: null, olusturanOperasyonId: null, tepkiPlani: null,
});

async function sahte(page: Page): Promise<void> {
  const resim = {
    id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'b'.repeat(64), ad: 'ORN- tanı resmi', revizyon: 'A', aktif: true, surum: 1,
    eklendi: '2026-12-01T08:00:00.000Z', gruplarSurum: 1, karakteristikSurum: 1, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 1,
    balonlar: [balon(1, 'ORN-ELLE-1')], gruplar: [],
  };
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: { resimler: [resim], alinmamis: 0, operasyonlar: [], numunePlanlari: [] } }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: sentetikPdf(), contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/msa?*', (r) => r.fulfill({ json: { calismalar: [], esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } } }));
  await page.route('**/api/kalite-merkezi/yeterlilik?*', (r) => r.fulfill({ json: { balonlar: [], esikler: { ppkEnAz: 1.67, enAzOlcum: 25 } } }));
}

test.use({ hesap: 'ornek.yonetici' });
test('balonlu resim yeniden okununca balonu olmayan ölçüler önerilir; ham yazılar okuma sırasıyla', async ({ page, ac, ag }, bilgi) => {
  // Okuma ayarları çekmecesi telefonda sahneyi kaplar; çekmece ve öneri listesi masaüstü ve tablette denenir.
  test.skip((page.viewportSize()?.width ?? 0) < 600, 'telefonda çekmece sahneyi kaplar');
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001');
  const resim = page.getByRole('region', { name: 'Teknik resim', includeHidden: true }).first();
  await expect(resim.getByRole('button', { name: /^Kontrol 1 / })).toBeVisible({ timeout: 20_000 });
  // Balonlu resim açılınca öneri listesi kendiliğinden gelmez (eskisi gibi).
  await expect(page.getByRole('dialog', { name: 'Ölçü önerileri' })).toHaveCount(0);
  const okumaAc = async () => {
    await page.getByRole('button', { name: 'Daha' }).first().click();
    await page.getByRole('menuitem', { name: 'Okuma ayarları' }).or(page.getByRole('button', { name: 'Okuma ayarları' })).first().click();
    await page.getByRole('tab', { name: /Tanı/ }).click();
  };
  await okumaAc();
  ag.sifirla();
  await page.getByRole('button', { name: 'Önbelleği atlayıp baştan işle' }).click();
  // Öneriler gelince çekmece kapanır; liste çekmecenin altında kalmaz.
  await expect(page.getByText(/5 yeni ölçü önerisi/).first()).toBeVisible({ timeout: 20_000 });
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  const panel = page.getByRole('complementary', { name: 'Okuma ayarları' });
  await expect(oneriler).toBeVisible();
  await expect(panel).toHaveCount(0);
  await expect(oneriler.getByText('Ø25 h7')).toBeVisible();
  await page.screenshot({ path: bilgi.outputPath('tani-oneriler.png') });
  // Çekmece yeniden açılınca öneri listesi gizlenir (silinmez), Tanı sonucu durur; ham yazılar okuma sırasıyla.
  await okumaAc();
  await expect(oneriler).toHaveCount(0);
  await expect(panel.getByText('Metin katmanı')).toBeVisible();
  const ham = await panel.locator('.tc-ay5-ham-satir .tc-ay5-mono').allInnerTexts();
  expect(ham.slice(0, 5)).toEqual(['120 ±0,2', 'Ø25 h7', '30 ±0,1', 'M8x1.25', '40']);
  expect(ham.slice(5), 'ölçü olmayanlar ölçülerden sonra').toEqual(expect.arrayContaining(['MALZEME: ORN-C45', 'NOTLAR']));
  await panel.locator('.tc-ay5-ham').scrollIntoViewIfNeeded();
  await page.screenshot({ path: bilgi.outputPath('tani-ham-yazilar.png') });
  await panel.getByRole('button', { name: 'Okuma ayarlarını kapat' }).click();
  await expect(oneriler).toBeVisible();
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});
