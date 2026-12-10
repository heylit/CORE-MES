import type { Page } from '@playwright/test';
import { egriYaziliPdf, gdtCercevesiCiz, gdtYazilari, type EgriYazi } from './egri-yazi.ts';
import { expect, test, YAZI_130 } from './ortak.ts';

// 4346: yazıları eğriye çevrilmiş resim. Metin katmanı yoktur, okuma OCR'dandır; küçük yazıda OCR ondalık noktayı atlar ("1.5" yerine
// "15", "(1.5)" yerine "(5)"). Aynı harf sayfanın her yerinde aynı şekil olduğundan OCR'ın doğru okuduğu sözcüklerden harf şekilleri
// öğrenilir ve yanlış okunan sözcükler şekillerden yeniden okunur. Resim testte üretilen sentetik PDF'tir; yazılar uydurma ölçülerdir.
const SOZCUKLER = ['(1.5)', '(3.5)', '0.5', '±0.05', 'R0.5', '(15)', '1.5', '3.5 ±0.1', '(0.5)', '4.5'];
const YAZILAR: EgriYazi[] = Array.from({ length: 80 }, (_, i) => {
  const r = Math.floor(i / 10), c = i % 10;
  return [70 + c * 72, 60 + r * 62, SOZCUKLER[i % SOZCUKLER.length]!, (r + c) % 3 === 0] as const;
});

async function sahte(page: Page, pdf = egriYaziliPdf(YAZILAR, ['40 20 762 555 re S'], 45, [[[560, 525, 680, 545], '27 ±0.2']])): Promise<void> {
  const resim = {
    id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'e'.repeat(64), ad: 'ORN- eğri yazılı resim', revizyon: 'A', aktif: true, surum: 1,
    eklendi: '2026-12-01T08:00:00.000Z', gruplarSurum: 1, karakteristikSurum: 1, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 1,
    balonlar: [], gruplar: [],
  };
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-0004', ad: 'Deneme pim', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: { resimler: [resim], alinmamis: 0, operasyonlar: [], numunePlanlari: [] } }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: pdf, contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/msa?*', (r) => r.fulfill({ json: { calismalar: [], esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } } }));
  await page.route('**/api/kalite-merkezi/yeterlilik?*', (r) => r.fulfill({ json: { balonlar: [], esikler: { ppkEnAz: 1.67, enAzOlcum: 25 } } }));
}

// Varsayılan resim: yazı boyu 4.55 pt (em'in 450'de biri), OCR'ın noktayı atladığı küçük yazı; sağ üstte resme sonradan yazılmış serbest
// metin yorumu (yorum katmanından okunur, görüntüden ikinci kez okunmaz).
test.use({ hesap: 'ornek.yonetici' });
test('eğriye çevrilmiş küçük yazıda OCR\'ın atladığı ondalık nokta harf şekillerinden geri gelir', async ({ page, ac, ag }, bilgi) => {
  test.setTimeout(120_000);
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001');
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  await expect(oneriler).toBeVisible({ timeout: 90_000 });
  // 4346 D2: kaynak etiketi yerine gizlenmeyen uyarı; kullanıcı yazısı seçilebilen PDF isteyebilir.
  const uyari = oneriler.getByRole('note');
  await expect(uyari).toHaveText(/yazılar resim halinde; okuma görüntüden yapıldı, hatalı olabilir\. Yazısı seçilebilen PDF isteyin\./);
  await expect(oneriler.getByText(/^Görüntüden okundu/i)).toHaveCount(0);
  const goster = oneriler.getByRole('button', { name: 'Göster' });
  if (await goster.count()) await goster.first().click();
  const kac = async (...l: string[]) => {
    let n = 0;
    for (const s of l) n += await oneriler.locator('.tc-ay5-mono').getByText(s, { exact: true }).count();
    return n;
  };
  // Resimde 8 "1.5" ve 8 "(1.5)", 8 "0.5" ve 8 "(0.5)" var. Harf şekli okuması olmadan OCR bunların çoğunu "15", "(5)", "05" okuyordu
  // (1.5 ailesinden 4, 0.5 ailesinden 5 doğru). Sınır, görüntü işlemedeki küçük farklara pay bırakır.
  expect(await kac('1.5', '(1.5)'), '1.5 ve (1.5) okunur').toBeGreaterThanOrEqual(12);
  expect(await kac('0.5', '(0.5)'), '0.5 ve (0.5) okunur').toBeGreaterThanOrEqual(12);
  expect(await kac('(5)', '45', '05', '(05)'), 'noktası atlanmış okuma kalmaz').toBeLessThanOrEqual(2);
  // Yorum ölçüsü bir kez, metin katmanından okunmuş gibi (OCR güveni yok).
  const yorum = oneriler.locator('.tc-ay5-olcum').filter({ has: page.locator('.tc-ay5-mono').getByText('27', { exact: true }) });
  await expect(yorum).toHaveCount(1);
  await expect(yorum).not.toContainText('OCR %');
  // Şekilden düzeltilen öneri tahmin olduğunu söyler (Risk n1).
  await expect(oneriler.getByText(/harf şekliyle düzeltildi/).first()).toBeVisible();
  await oneriler.locator('.tc-ay5-mono').getByText('1.5', { exact: true }).first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: bilgi.outputPath('egri-yazi.png') });
  // Uyarı bandı en çok 3 satır (Arayüz); büyük yazıda da listenin yerini yemez.
  const satirlar = await uyari.evaluate((e) => {
    const m = e.querySelector('.tc-bant-govde') ?? e, st = getComputedStyle(m);
    return m.getBoundingClientRect().height / (parseFloat(st.lineHeight) || parseFloat(st.fontSize) * 1.4);
  });
  expect(satirlar, 'uyarı en çok 3 satır').toBeLessThan(3.5);
  await page.addStyleTag({ content: YAZI_130 });
  const liste = await oneriler.locator('.tc-ay5-olcumler').boundingBox();
  expect(liste?.height ?? 0, 'liste en az birkaç satır yer kaplar').toBeGreaterThan(120);
  await page.screenshot({ path: bilgi.outputPath('egri-yazi-130.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});

// 4346 D3: bölge okuma. Dar uzun bölge dikey yazıdır; bölge yazı boyuna göre büyütülür. Önceden bölge en çok 4 kat büyütülüyor, harfler
// yüzlerce piksel olup kalın çizgi süzgecinde siliniyordu: dikey ölçünün bölgesi boş okunuyordu.
test('dikey ölçünün çevresi çerçevelenince bölge okuması ölçüyü okur', async ({ page, ac, ag }, bilgi) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1200, 'bölge sürükleme masaüstü işi; okuma genişlikten bağımsız');
  test.setTimeout(120_000);
  // Yazı boyu 13.65 pt (em'in 150'de biri), dikey "(1.5)" sağda; yatay yazılar resmin metinsiz okunması için.
  const boy = 2048 / 150;
  await sahte(page, egriYaziliPdf([[600, 300, '(1.5)', true], [450, 300, '52 ±0.1'], [450, 200, 'R5'], [450, 400, '24.5']], ['40 20 762 555 re S'], 15));
  await ac('/kalite-merkezi/resimler?parca=900001');
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  await expect(oneriler).toBeVisible({ timeout: 90_000 });
  await oneriler.getByRole('button', { name: 'Kapat' }).click();
  await page.getByRole('button', { name: /Bölge oku/ }).first().click();
  await expect(page.getByText('Okunacak ölçüyü parmağınla çerçeve içine al')).toBeVisible();
  // Resim sahneye sığdırılır (object-fit: contain): PDF noktası ekran noktasına.
  const b = await page.locator('img.tc-ay5-pdf').boundingBox();
  if (!b) throw new Error('resim yok');
  const k = Math.min(b.width / 842, b.height / 595), ox = b.x + (b.width - 842 * k) / 2, oy = b.y + (b.height - 595 * k) / 2;
  const ekran = (x: number, y: number) => [ox + x * k, oy + (595 - y) * k] as const;
  const [x0, y0] = ekran(600 - boy, 300 + boy * 3.2), [x1, y1] = ekran(600 + boy * 0.35, 300 - boy * 0.3);
  await page.mouse.move(x0, y0); await page.mouse.down();
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 }); await page.mouse.move(x1, y1, { steps: 4 }); await page.mouse.up();
  const yeni = page.getByRole('dialog', { name: 'Yeni kontrol noktası' });
  await expect(yeni).toBeVisible({ timeout: 60_000 });
  expect(await yeni.locator('input').evaluateAll((l) => l.map((e) => (e as HTMLInputElement).value))).toContain('(1.5)');
  await page.screenshot({ path: bilgi.outputPath('bolge-dikey.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});

// 4346 D3b: istifli tolerans (ölçü sayısı ve sağında üst üste iki küçük sapma) bölgede ayrı kırpılıp okunur; bütün bölge tek seferde
// okununca küçük satırlar karışıyor ya da düşüyordu.
test('istifli toleranslı ölçünün çevresi çerçevelenince sapmalar ayrı okunur', async ({ page, ac, ag }, bilgi) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1200, 'bölge sürükleme masaüstü işi; okuma genişlikten bağımsız');
  test.setTimeout(120_000);
  // Sapmalar ölçünün yarı boyunda; bu düzende bütün bölge okuması sapmaları tek sözcük okuyordu ("3-1").
  const boy = 2048 / 150, kucuk = 0.5, x0 = 450, y0 = 300, sag = x0 + boy * 1.6;
  await sahte(page, egriYaziliPdf([[x0, y0, '20'], [sag, y0 + boy * 0.4, '+0.1', false, kucuk], [sag, y0 - boy * 0.1, '-0.05', false, kucuk],
    [450, 200, 'R5'], [450, 400, '24.5'], [600, 300, '(1.5)', true]], ['40 20 762 555 re S'], 15));
  await ac('/kalite-merkezi/resimler?parca=900001');
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  await expect(oneriler).toBeVisible({ timeout: 90_000 });
  await oneriler.getByRole('button', { name: 'Kapat' }).click();
  await page.getByRole('button', { name: /Bölge oku/ }).first().click();
  await expect(page.getByText('Okunacak ölçüyü parmağınla çerçeve içine al')).toBeVisible();
  const b = await page.locator('img.tc-ay5-pdf').boundingBox();
  if (!b) throw new Error('resim yok');
  const k = Math.min(b.width / 842, b.height / 595), ox = b.x + (b.width - 842 * k) / 2, oy = b.y + (b.height - 595 * k) / 2;
  const ekran = (x: number, y: number) => [ox + x * k, oy + (595 - y) * k] as const;
  const [ax, ay] = ekran(x0 - boy * 0.4, y0 + boy * 1.3), [bx, by] = ekran(sag + boy * 2.6, y0 - boy * 0.55);
  await page.mouse.move(ax, ay); await page.mouse.down();
  await page.mouse.move((ax + bx) / 2, (ay + by) / 2, { steps: 4 }); await page.mouse.move(bx, by, { steps: 4 }); await page.mouse.up();
  const yeni = page.getByRole('dialog', { name: 'Yeni kontrol noktası' });
  await expect(yeni).toBeVisible({ timeout: 60_000 });
  expect(await yeni.locator('input').evaluateAll((l) => l.map((e) => (e as HTMLInputElement).value))).toContain('20 +0.1/-0.05');
  await page.screenshot({ path: bilgi.outputPath('bolge-istif.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});

// 4346 D4: geometrik tolerans çerçeveleri (yazılar eğri, semboller çizgi). OCR sembolü okuyamıyor, hücreleri karıştırıyordu ("Ø0.051",
// datumlar düşüyordu); çerçeve mürekkepten bulunur, sembol şeklinden, tolerans ve datumlar hücrelerden okunur.
test('geometrik tolerans çerçevesi hücre hücre okunur', async ({ page, ac, ag }, bilgi) => {
  test.setTimeout(120_000);
  const boy = 2048 / 250, g = boy * 1.6, H = [g, boy * 3.4, g, g];
  const CER: [string, string[]][] = [['⌖', ['Ø0.05', 'A', 'B']], ['⟂', ['0.02', 'A']], ['∥', ['0.1', 'B']], ['⏥', ['0.03']], ['○', ['0.01']], ['◎', ['Ø0.02', 'A']]];
  const yaz: EgriYazi[] = [[100, 520, '52 ±0.1'], [100, 480, 'R5'], [100, 440, '24.5'], [100, 400, '(1.5)'], [100, 360, '3.5'], [100, 320, '12']];
  const ciz = ['40 20 762 555 re S'];
  CER.forEach(([s, l], i) => {
    const x = 350 + (i % 2) * 220, y = 450 - Math.floor(i / 2) * 120, h = H.slice(0, l.length + 1);
    ciz.push(...gdtCercevesiCiz(x, y, g, h, s)); yaz.push(...gdtYazilari(x, y, g, h, l, boy));
  });
  await sahte(page, egriYaziliPdf(yaz, ciz, 25));
  await ac('/kalite-merkezi/resimler?parca=900001');
  const oneriler = page.getByRole('dialog', { name: 'Ölçü önerileri' });
  await expect(oneriler).toBeVisible({ timeout: 90_000 });
  const goster = oneriler.getByRole('button', { name: 'Göster' });
  if (await goster.count()) await goster.first().click();
  const liste = await oneriler.locator('.tc-ay5-mono').allInnerTexts();
  expect(liste).toEqual(expect.arrayContaining(['⌖ Ø0.05 | A | B', '⟂ 0.02 | A', '∥ 0.1 | B', '⏥ 0.03', '○ 0.01', '◎ Ø0.02 | A']));
  // Sembol şekilden tahmindir: öneri nedeninde görünür, kendiliğinden seçilmez.
  await expect(oneriler.getByText(/çerçeve hücrelerinden/).first()).toBeVisible();
  await oneriler.getByText('⌖ Ø0.05 | A | B', { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: bilgi.outputPath('gdt-cerceve.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'okumak yazmaz').toEqual([]);
});
