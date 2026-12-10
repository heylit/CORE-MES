import type { Page } from '@playwright/test';
import { egriYaziliPdf, type EgriYazi } from './egri-yazi.ts';
import { expect, test, YAZI_130 } from './ortak.ts';

// 4346: yazıları eğriye çevrilmiş resim. Metin katmanı yoktur, okuma OCR'dandır; küçük yazıda OCR ondalık noktayı atlar ("1.5" yerine
// "15", "(1.5)" yerine "(5)"). Aynı harf sayfanın her yerinde aynı şekil olduğundan OCR'ın doğru okuduğu sözcüklerden harf şekilleri
// öğrenilir ve yanlış okunan sözcükler şekillerden yeniden okunur. Resim testte üretilen sentetik PDF'tir; yazılar uydurma ölçülerdir.
const SOZCUKLER = ['(1.5)', '(3.5)', '0.5', '±0.05', 'R0.5', '(15)', '1.5', '3.5 ±0.1', '(0.5)', '4.5'];
const YAZILAR: EgriYazi[] = Array.from({ length: 80 }, (_, i) => {
  const r = Math.floor(i / 10), c = i % 10;
  return [70 + c * 72, 60 + r * 62, SOZCUKLER[i % SOZCUKLER.length]!, (r + c) % 3 === 0] as const;
});

async function sahte(page: Page): Promise<void> {
  const resim = {
    id: 1, malzemeNo: 900001, tur: 'resim', merkezBelgeId: 11, ozet: 'e'.repeat(64), ad: 'ORN- eğri yazılı resim', revizyon: 'A', aktif: true, surum: 1,
    eklendi: '2026-12-01T08:00:00.000Z', gruplarSurum: 1, karakteristikSurum: 1, kontrolAsamasi: 'on_seri', kontrolTablosuSurum: 1,
    balonlar: [], gruplar: [],
  };
  // Yazı boyu 4.55 pt (em'in 450'de biri): OCR'ın noktayı atladığı küçük yazı.
  // Resme sonradan yazılmış serbest metin yorumu: yorum katmanından okunur, görüntüden ikinci kez okunmaz.
  const pdf = egriYaziliPdf(YAZILAR, ['40 20 762 555 re S'], 45, [[[560, 525, 680, 545], '27 ±0.2']]);
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-0004', ad: 'Deneme pim', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: { resimler: [resim], alinmamis: 0, operasyonlar: [], numunePlanlari: [] } }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: pdf, contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/msa?*', (r) => r.fulfill({ json: { calismalar: [], esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } } }));
  await page.route('**/api/kalite-merkezi/yeterlilik?*', (r) => r.fulfill({ json: { balonlar: [], esikler: { ppkEnAz: 1.67, enAzOlcum: 25 } } }));
}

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
