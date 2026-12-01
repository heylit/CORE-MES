import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4061 d: Resim ve modeller'de çizim üstte, altta tam genişlikte sekmeli çalışma alanı. Resimde balona basınca açık tablodaki satırı
// işaretlenir; tablo satırına basınca resimde balon seçilir. Ayırıcı payı değiştirir. Sekme değişince taslak kaybolmaz (4087-1). Üç genişlikte yatay taşma yok, yazma yok.
// Cevap sahte veridir (kontrol planı ekran testiyle aynı biçim; örnek veride balonlu resim yoktur).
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
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001/pfmea', (r) => r.fulfill({ json: { pfmea: null, bagli: false } }));
  await page.route('**/api/kalite-merkezi/parca-kaynaklari*', (r) => r.fulfill({ json: { parcalar: [{ malzemeNo: 900001, kod: 'ORN-PRC-1042', ad: 'Deneme gövde flanşı', aktif: true }] } }));
  await page.route('**/api/kalite-merkezi/studyo/parcalar/900001', (r) => r.fulfill({ json: PARCA }));
  await page.route('**/api/kalite-merkezi/studyo/resimler/1/dosya*', (r) => r.fulfill({ body: PDF, contentType: 'application/pdf' }));
  await page.route('**/api/kalite-merkezi/msa?*', (r) => r.fulfill({ json: { calismalar: [], esikler: { yeterli: 10, sinir: 30, ndcEnAz: 5 } } }));
  await page.route('**/api/kalite-merkezi/yeterlilik?*', (r) => r.fulfill({ json: { balonlar: [], esikler: { ppkEnAz: 1.67, enAzOlcum: 25 } } }));
}

test.use({ hesap: 'ornek.yonetici' });
test('çizim üstte, sekmeli çalışma alanı altta; balon ile tablo satırı iki yönde bağlı; ayırıcı payı değiştirir', async ({ page, ag, ac }, bilgi) => {
  await sahte(page);
  await ac('/kalite-merkezi/resimler?parca=900001');
  const resim = page.locator('section.km-st-orta');
  const alan = page.getByRole('region', { name: 'Çalışma alanı' });
  await expect(alan).toBeVisible();
  await expect(alan.getByRole('tab')).toHaveText(['Kontrol planı', 'Karakteristik matrisi', 'Gruplar', 'Numune', 'MSA / GRR', 'Cp / Cpk']);
  await expect(alan.getByRole('tab', { name: 'Kontrol planı' })).toHaveAttribute('aria-selected', 'true');
  const ust = await resim.boundingBox();
  const alt = await alan.boundingBox();
  expect(ust && alt ? alt.y >= ust.y + ust.height - 1 : false, 'çalışma alanı resmin altında').toBe(true);
  expect(alt && ust ? Math.abs(alt.width - ust.width) <= 2 : false, 'çalışma alanı resimle aynı genişlikte').toBe(true);
  // Sayfa ekrana sığar: çalışma alanının alt kenarı görünür alanda.
  const boy = page.viewportSize()?.height ?? 0;
  expect(alt ? alt.y + alt.height <= boy + 1 : false, 'çalışma alanı ekrana sığar').toBe(true);
  const panel = alan.getByRole('tabpanel', { name: 'Kontrol planı' });
  await expect(panel.getByText('ORN- tezgâhı durdur, son 50 parçayı ayır, kaliteye haber ver').first()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('calisma-alani-kp.png') });

  // Balon -> satır: resimde 2 numaralı balon seçilince kontrol planında satırı işaretlenir.
  const balon2 = resim.getByRole('button', { name: /^Kontrol 2 / });
  await expect(balon2).toBeVisible({ timeout: 20_000 });
  await balon2.click();
  await expect(panel.locator('tbody tr[data-balon-secili]')).toHaveCount(1);
  await expect(panel.locator('tbody tr[data-balon-secili]')).toHaveAttribute('data-satir', /^b2-/);
  // Arayüz bakışı: işaretli satır açık zeminde okunur (zemin koyu değil).
  const zemin = await panel.locator('tbody tr[data-balon-secili] > td').first().evaluate((e) => getComputedStyle(e).backgroundColor);
  const [r, g, b] = (zemin.match(/\d+/g) ?? ['0', '0', '0']).map(Number);
  expect(((r ?? 0) + (g ?? 0) + (b ?? 0)) / 3, 'işaretli satır zemini açık').toBeGreaterThan(180);
  await page.screenshot({ path: bilgi.outputPath('calisma-alani-balon.png') });
  // Klavye: balona odaklanıp Enter da satırı işaretler.
  await resim.getByRole('button', { name: /^Kontrol 3 / }).focus();
  await page.keyboard.press('Enter');
  await expect(panel.locator('tbody tr[data-balon-secili]')).toHaveAttribute('data-satir', /^b3-/);

  // Satır -> balon: matristeki 1 numaralı satıra basınca resimde balon 1 seçilir (matris açılışta özel karakteristikleri gösterir: 1 ve 2).
  await alan.getByRole('tab', { name: 'Karakteristik matrisi' }).click();
  const matris = alan.getByRole('tabpanel', { name: 'Karakteristik matrisi' });
  // Klavyeyle seçilen balon 3 özel değil: "Hepsi" süzgecinde satırı işaretli görünür.
  await matris.getByRole('button', { name: /^Hepsi/ }).click();
  await expect(matris.locator('tbody tr[data-satir="3"][data-balon-secili]')).toHaveCount(1);
  await matris.locator('tbody tr[data-satir="1"] td').first().click();
  await expect(resim.locator('.tc-ay5-balon.tc-ay5-secili')).toHaveCount(1);
  await expect(resim.getByRole('button', { name: /^Kontrol 1 / })).toHaveClass(/tc-ay5-secili/);
  await expect(matris.locator('tbody tr[data-balon-secili]')).toHaveAttribute('data-satir', '1');
  expect((await tasmaOlc(page)).belge, 'yatay taşma (matris)').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('calisma-alani-matris.png') });

  // 4087-1: kaydedilmemiş matris taslağı başka sekmeye geçip dönünce yerinde kalır (sekme paneli kapanmaz, gizlenir).
  await matris.getByRole('button', { name: 'Sınıf ve oluşturanı düzenle' }).click();
  await matris.getByLabel('Balon 3 sınıfı').selectOption('SC');
  await alan.getByRole('tab', { name: 'Kontrol planı' }).click();
  await expect(panel).toBeVisible();
  await alan.getByRole('tab', { name: 'Karakteristik matrisi' }).click();
  await expect(matris.getByLabel('Balon 3 sınıfı')).toHaveValue('SC');
  await expect(matris.getByRole('button', { name: 'Kaydet' })).toBeEnabled();

  // Ayırıcı: ok tuşu çalışma alanını büyütür.
  const once = (await alan.boundingBox())?.height ?? 0;
  const ayirici = page.getByRole('separator', { name: 'Resim ve çalışma alanı arasındaki pay' });
  await ayirici.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await alan.boundingBox())?.height ?? 0, 'pay büyür').toBeGreaterThan(once + 10);

  for (const ad of ['Gruplar', 'Numune', 'MSA / GRR', 'Cp / Cpk']) {
    await alan.getByRole('tab', { name: ad, exact: true }).click();
    await expect(alan.getByRole('tabpanel', { name: ad, exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge, `yatay taşma (${ad})`).toBeLessThanOrEqual(0);
  }
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar, 'yazma yok').toEqual([]);
});

// 4061-3: dokunmatik ekranda ayırıcının gerçek dokunma alanı (komşular örtmeden) en az 44 piksel; noktadan öğe taraması ile ölçülür.
test.describe('dokunmatik', () => {
  test.use({ hasTouch: true });
  test('ayırıcı dokunma alanı 44 piksel', async ({ page, ac }) => {
    await sahte(page);
    await ac('/kalite-merkezi/resimler?parca=900001');
    const ayirici = page.getByRole('separator', { name: 'Resim ve çalışma alanı arasındaki pay' });
    await expect(ayirici).toBeVisible();
    const yukseklik = await ayirici.evaluate((e) => {
      const k = e.getBoundingClientRect();
      const x = k.left + k.width / 2;
      let n = 0;
      for (let y = k.top - 30; y <= k.bottom + 30; y += 1) if (e.contains(document.elementFromPoint(x, y))) n += 1;
      return n;
    });
    expect(yukseklik, 'ayırıcıya düşen dikey piksel').toBeGreaterThanOrEqual(44);
  });
});
