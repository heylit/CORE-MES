import { expect, test } from './ortak.ts';

// Kart kipinde (dar ekran) yalnız eylem sütunu olan satır odakta sola kayar ve eylemi açar; eylemsiz satırda kayma,
// girdiye yazarken satırı yerinden oynatır ve kart kenarını keser.
test.use({ hesap: 'ornek.yonetici' });

test('kart kipinde eylemsiz satır odakta kaymaz', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'kart kipi dar ekrandadır');
  // 3911 b: Stok Merkezi listeleri telefonda da tablo; kart kipi seçim kutulu Veri temizleme listesinde denenir.
  await page.route('**/api/veri-temizleme/adaylar**', (r) => r.fulfill({ json: {
    adaylar: [
      { kimlik: 12, no: 'ORN-UE-0012', ad: 'ORN parça', acan: 'ORN Kişi', acilis: '2026-11-03T08:00:00.000Z', durum: 'acik', isaretli: true },
      { kimlik: 15, no: 'ORN-UE-0015', ad: 'ORN parça', acan: 'ORN Kişi', acilis: '2026-11-10T08:00:00.000Z', durum: 'acik', isaretli: false },
    ],
    toplam: 2, kisiler: [{ id: 1, ad: 'ORN Kişi' }],
  } }));
  await ac('/ayarlar');
  await page.getByRole('tab', { name: 'Veri temizleme' }).click();
  await page.getByRole('tab', { name: /Kayıt seç/ }).click();
  const satir = page.locator('[data-kip="kart"] .tc-tablo tbody tr').filter({ hasNot: page.locator(':scope > .tc-tablo-eylem') }).filter({ has: page.locator('input') }).first();
  await expect(satir).toBeVisible();
  await page.keyboard.press('Shift');
  await satir.locator('input').first().focus();
  expect(await satir.evaluate((e) => e.matches(':has(:focus-visible)'))).toBe(true);
  expect(await satir.locator('td').first().evaluate((e) => getComputedStyle(e).transform)).toBe('none');
  expect(ag.hatalar).toEqual([]);
});

// 4083: ızgarada genişliği verilmemiş sütun varsayılan üst genişliği (--tablo-sutun-encok) aşmaz; uzun yazı kesilmeden alt satıra iner,
// sağdaki sütunlar ekrandan itilmez. Üretim emirleri listesi masaüstünde ızgaradır; liste cevabı ORN- verisiyle değiştirilir.
test('ızgarada uzun yazılı sütun üst genişlikte alt satıra iner', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'ızgara geniş ekrandadır; telefonda kayıt kartı');
  const uzun = `ORN ${'çok uzun planlamacı adı '.repeat(8)}son`;
  await page.route(/\/api\/uretim-emirleri(\?.*)?$/, (r) => r.fulfill({ json: { emirler: [{
    id: 990001, emirNo: 'UE-ORN-1', parcaNo: 'ORN-100', parcaAd: 'ORN mil', adet: 10, durum: 'planli', acilma: '2026-11-03T08:00:00.000Z',
    istasyon: { id: 1, ad: uzun }, acan: { id: 1, ad: 'ORN Kişi' }, baslama: null, bitis: null, iptal: null, saglamAdet: null,
  }] } }));
  await ac('/uretim-emirleri');
  const hucre = page.locator('.tc-tablo-kap[data-kaydir] .tc-tablo td[data-sutun="istasyon"]').first();
  await expect(hucre).toHaveText(uzun);
  const sinir = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tablo-sutun-encok')));
  const ic = await hucre.locator('.tc-tablo-sinir').boundingBox();
  const satirBoyu = await hucre.evaluate((e) => { const c = getComputedStyle(e); return parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.2; });
  expect(ic?.width ?? Infinity).toBeLessThanOrEqual(sinir + 1);
  expect(ic?.height ?? 0, 'yazı kesilmez, alt satıra iner').toBeGreaterThan(satirBoyu * 1.5);
  expect(ag.hatalar).toEqual([]);
});

// 4145: arama kutusu olan araç çubuğunda süzgeç çipleri arama kutusunun yanında dar bir sütuna sıkışıp satır satır dizilmez;
// sığmazsa bütün olarak alt satıra geçer. Takımhane Envanter'de arama ve dört çip vardır (768'de dört satıra sarılıyordu).
test('arama kutulu araç çubuğunda çipler tek satırda kalır', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'telefonda çipler zaten tek satırda yana kayar');
  await ac('/takimhane');
  const arac = page.locator('.tc-tablo-arac').filter({ has: page.locator('.tc-tablo-arama') }).filter({ has: page.getByRole('group', { name: 'Görünüm' }) }).first();
  await expect(arac).toBeVisible();
  const ustler = await arac.getByRole('group', { name: 'Görünüm' }).getByRole('button').evaluateAll((l) => l.map((d) => Math.round(d.getBoundingClientRect().top)));
  expect(ustler.length).toBeGreaterThan(1);
  expect(new Set(ustler).size, 'çipler tek satırda').toBe(1);
  expect(ag.hatalar).toEqual([]);
});
