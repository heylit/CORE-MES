import { expect, test, ustCubukCakisanlar, yazi130 } from './ortak.ts';

// Üst çubukta sayfa başlığı 768 ile 1280 arasındaki her genişlikte tam okunur (gerekirse iki satıra iner, kesilmez) ve
// kısayol ipucu arama kutusundan taşıp yandaki düğmenin üstüne binmez. Genişlikleri test kendisi kurar; bir projede koşar.
const GENISLIKLER = [768, 800, 1024, 1100, 1180, 1280] as const;
const SAYFALAR = [
  { yol: '/finans', baslik: 'Finans ve Muhasebe' },
  { yol: '/cnc-kurulum', baslik: 'CNC Kurulum Motoru' },
] as const;

for (const genislik of GENISLIKLER) {
  test(`${String(genislik)} genişlikte üst çubukta başlık kesilmez, düğmeler üst üste binmez`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
    await page.setViewportSize({ width: genislik, height: 800 });
    for (const s of SAYFALAR) {
      await ac(s.yol);
      const baslik = page.locator('h1.tc-kabuk-baslik');
      await expect(baslik).toHaveText(s.baslik);
      const olcu = await baslik.evaluate((e) => ({ yatay: e.scrollWidth - e.clientWidth, dikey: e.scrollHeight - e.clientHeight, en: e.clientWidth }));
      expect(olcu.en, `${s.yol} başlığın genişliği`).toBeGreaterThan(0);
      expect(olcu.yatay, `${s.yol} başlık yatayda kesiliyor`).toBeLessThanOrEqual(0);
      expect(olcu.dikey, `${s.yol} başlık dikeyde kesiliyor`).toBeLessThanOrEqual(0);
      expect(await ustCubukCakisanlar(page), `${s.yol} üst çubukta üst üste binen düğmeler`).toEqual([]);
      const kutu = await page.locator('.tc-kabuk-ust > .tc-arama').boundingBox();
      const tus = page.locator('.tc-kabuk-ust .tc-arama-tus');
      if (kutu !== null && await tus.isVisible()) {
        const t = await tus.boundingBox();
        expect(t === null ? 0 : t.x + t.width, `${s.yol} Ctrl K ipucu arama kutusundan taşıyor`).toBeLessThanOrEqual(kutu.x + kutu.width);
      }
    }
  });
}

// Telefonda üst çubuk tek satırdır: sayfa adı Geri ile arama arasında durur, uzun ad kesilmez, satıra bölünür.
test('360 genişlikte sayfa adı düğmelerle aynı satırda kesilmeden okunur', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
  await page.setViewportSize({ width: 360, height: 800 });
  // Uzun adlar 360'ta tek satıra sığmaz; ad üç noktayla kesilmez, satıra bölünür (borç #322).
  // Çerçeveli sayfalar (Finans, CNC Kurulum, Malzeme Kataloğu) Tam ekran simgesiyle başlığı alt satıra indirir: ayrı testte.
  const uzun = [{ yol: '/musteri-tedarikci', baslik: 'Müşteriler ve Tedarikçiler' }];
  // Üretim Terminali telefonda kendi şeridini üst çubuğa koyar; başlık ekran okuyucu için yerinde, görünmez (2137-2 c, 4294): ayrı testte.
  for (const s of [...uzun, { yol: '/stok', baslik: 'Stok Merkezi' }, { yol: '/uretim-emirleri', baslik: 'Üretim Emirleri' }]) {
    await ac(s.yol);
    const baslik = page.locator('h1.tc-kabuk-baslik');
    await expect(baslik).toHaveText(s.baslik);
    // Yetkiye bağlı üst eylemler (Okut gibi) oturum işlemleri gelince eklenir ve başlığı daraltır; tek anlık ölçüm o
    // ekleme öncesine denk gelirse düşüyordu. Düzen oturana kadar yeniden ölçülür; kalıcı bozukluk yine düşer.
    await expect(async () => {
      const olcu = await baslik.evaluate((e) => ({ yatay: e.scrollWidth - e.clientWidth, dikey: e.scrollHeight - e.clientHeight, en: e.clientWidth }));
      expect(olcu.en, `${s.yol} başlığın genişliği`).toBeGreaterThan(0);
      expect(olcu.yatay, `${s.yol} başlık yatayda kesiliyor`).toBeLessThanOrEqual(0);
      expect(olcu.dikey, `${s.yol} başlık dikeyde kesiliyor`).toBeLessThanOrEqual(0);
      const b = await baslik.boundingBox();
      const geri = await page.locator('.tc-kabuk-ust > .tc-arama').boundingBox();
      expect(b !== null && geri !== null && b.y < geri.y + geri.height && b.y + b.height > geri.y, `${s.yol} başlık düğmelerle aynı satırda değil`).toBe(true);
      expect(await ustCubukCakisanlar(page), `${s.yol} üst çubukta üst üste binen düğmeler`).toEqual([]);
    }).toPass({ timeout: 10_000 });
  }
});

// Çerçeveli sayfada Tam ekran altıncı simgedir; başlığa ~100 px kalıyordu ve %130 yazıda "Kataloğu" kesiliyordu. Başlık
// simgelerin altındaki kendi satırına iner: kelime bölünmez, kesilmez, düğmeler üst üste binmez.
for (const yazi of [false, true]) {
  test(`360 genişlikte çerçeveli sayfanın adı ${yazi ? '%130 yazıda ' : ''}düğmelerin altında kesilmeden okunur`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
    if (yazi) await yazi130(page);
    await page.setViewportSize({ width: 360, height: 800 });
    for (const s of [{ yol: '/malzemeler', baslik: 'Malzeme Kataloğu' }, ...SAYFALAR]) {
      await ac(s.yol);
      const baslik = page.locator('h1.tc-kabuk-baslik');
      await expect(baslik).toHaveText(s.baslik);
      await expect(async () => {
        const olcu = await baslik.evaluate((e) => ({ yatay: e.scrollWidth - e.clientWidth, dikey: e.scrollHeight - e.clientHeight }));
        expect(olcu.yatay, `${s.yol} başlık yatayda kesiliyor`).toBeLessThanOrEqual(0);
        expect(olcu.dikey, `${s.yol} başlık dikeyde kesiliyor`).toBeLessThanOrEqual(0);
        const b = await baslik.boundingBox();
        const ara = await page.locator('.tc-kabuk-ust > .tc-arama').boundingBox();
        expect(b !== null && ara !== null && b.y >= ara.y + ara.height, `${s.yol} başlık düğmelerin altında değil`).toBe(true);
        expect(await ustCubukCakisanlar(page), `${s.yol} üst çubukta üst üste binen düğmeler`).toEqual([]);
      }).toPass({ timeout: 10_000 });
    }
  });
}

// 4294: telefonda Üretim Terminali şeridi (istasyon, bağlantı, çağrı) üst çubuktadır; sayfa adı görünmez ama erişilebilir adda kalır, çakışma yok.
test('360 genişlikte Üretim Terminali: şerit üst çubukta, başlık ekran okuyucuda, çakışma yok', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
  await page.setViewportSize({ width: 360, height: 800 });
  await ac('/uretim-terminali');
  await expect(page.locator('.tc-kabuk-yuva .tc-ay1-mobil-ust')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Üretim Terminali' })).toHaveCount(1);
  await expect(async () => { expect(await ustCubukCakisanlar(page)).toEqual([]); }).toPass({ timeout: 10_000 });
});

// Bugünkü adlardan uzun bir ad 360'ta tek satıra sığmaz; üç noktayla kesilmez, satıra bölünür (borç #322).
test('360 genişlikte tek satıra sığmayan sayfa adı kesilmez, alt satıra iner', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
  await page.setViewportSize({ width: 360, height: 800 });
  await ac('/musteri-tedarikci');
  const baslik = page.locator('h1.tc-kabuk-baslik');
  await expect(baslik).toHaveText('Müşteriler ve Tedarikçiler');
  const olcu = await baslik.evaluate((e) => {
    const tekSatir = e.getBoundingClientRect().height;
    e.textContent = 'Müşteriler ve Tedarikçiler Onay ve Belge Ayarları';
    return { yatay: e.scrollWidth - e.clientWidth, dikey: e.scrollHeight - e.clientHeight, tekSatir, simdi: e.getBoundingClientRect().height };
  });
  expect(olcu.yatay, 'uzun ad yatayda kesiliyor').toBeLessThanOrEqual(0);
  expect(olcu.dikey, 'uzun ad dikeyde kesiliyor').toBeLessThanOrEqual(0);
  expect(olcu.simdi, 'uzun ad alt satıra inmiyor').toBeGreaterThan(olcu.tekSatir);
  expect(await ustCubukCakisanlar(page), 'üst çubukta üst üste binen düğmeler').toEqual([]);
});

test.describe('yetkisiz sayfa', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('yetkisi olmayan sayfanın adresinde üst çubuk o sayfanın adını göstermez', async ({ page, ac }) => {
    await ac('/finans');
    await expect(page.getByText('Yetkiniz yok').first()).toBeVisible();
    await expect(page.locator('h1.tc-kabuk-baslik')).not.toHaveText('Finans ve Muhasebe');
  });
});

// Telefonda yalnız içerik alanı kayar; belge kaymaz, alt menü ekranın altında sabit kalır. Gizli tablo başlığı ya da
// grafik tablosu taşıyan sayfalar belgeyi uzatıyordu.
test('360 genişlikte uzun sayfada belge kaymaz, alt menü ekranın altında kalır', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g360', 'telefon düzeni');
  for (const yol of ['/oee', '/istasyonlar', '/guvenlik']) {
    await ac(yol);
    await page.mouse.wheel(0, 2000);
    const olcu = await page.evaluate(() => ({
      tasma: document.documentElement.scrollHeight - innerHeight,
      kayma: scrollY,
      altKenar: Math.round(document.querySelector('.tc-kabuk-alt')?.getBoundingClientRect().bottom ?? -1),
      yukseklik: innerHeight,
    }));
    expect(olcu.tasma, `${yol} belge ekrandan uzun`).toBeLessThanOrEqual(0);
    expect(olcu.kayma, `${yol} belge kaydı`).toBe(0);
    expect(olcu.altKenar, `${yol} alt menü ekranın altında değil`).toBe(olcu.yukseklik);
  }
});

// Üst çubukta yalnız sık kullanılanlar durur (516 a): geri/ileri, başlık, arama, Malzeme, Bildirim, kişi; tam ekran
// yalnız çerçeveli sayfada. Seyrek kullanılanlar Hesap menüsündedir.
test.describe('sade üst çubuk', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('geniş ekranda çubukta yedi düğme kalır; seyrek kullanılanlar Hesap menüsündedir', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
    await page.setViewportSize({ width: 1440, height: 800 });
    for (const [yol, sayi] of [['/stok', 6], ['/ik', 7]] as const) {
      await ac(yol);
      const ust = page.locator('.tc-kabuk-ust');
      // Kayıt gir düğmesi kalktı; olaylar Ctrl K paletindedir (4495).
      await expect(ust.getByRole('combobox', { name: 'Ara ya da kayıt gir' })).toBeAttached();
      await expect(ust.getByRole('button', { name: /Kayıt gir/ })).toHaveCount(0);
      const gorunen = await ust.locator('button:visible').evaluateAll((l) => l.map((d) => d.getAttribute('aria-label') ?? d.textContent));
      expect(gorunen.length, `${yol}: ${gorunen.join(', ')}`).toBeLessThanOrEqual(sayi);
      for (const ad of ['Yardım ve rehber', 'Ziyaretçilerim', 'Şikayet, istek ve öneri', 'Son yerler']) {
        await expect(ust.getByRole('button', { name: ad, exact: true }), `${yol}: ${ad}`).toBeHidden();
      }
      expect(await ustCubukCakisanlar(page), `${yol} üst çubukta üst üste binen düğmeler`).toEqual([]);
    }
    await page.locator('.tc-kabuk-ust').getByRole('button', { name: 'Hesap', exact: true }).click();
    for (const ad of ['Ziyaretçilerim', 'Şikayet, istek ve öneri', 'Sistem durumu', 'Yardım ve rehber']) {
      await expect(page.getByRole('menuitem', { name: ad }), ad).toBeVisible();
    }
    await page.getByRole('menuitem', { name: 'Ziyaretçilerim' }).click();
    await expect(page.getByRole('dialog', { name: 'Ziyaretçilerim' })).toBeVisible();
  });
});

// 3865: telefonda Geri görünürken altı simge başlığa ~58 px bırakıyordu ve ad kelime ortasından bölünüyordu. Başlık gözden kalkar
// (sayfanın kendi başlığı altındadır), ekran okuyucu için yerinde kalır; düğmeler yerinde ve üst üste binmez.
test('360 genişlikte Geri görünürken üst çubuk başlığı gözden kalkar, ekran okuyucuda kalır', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
  await page.setViewportSize({ width: 360, height: 800 });
  await ac('/malzemeler');
  const baslik = page.locator('h1.tc-kabuk-baslik');
  await expect(baslik).toHaveText('Malzeme Kataloğu');
  expect((await baslik.boundingBox())?.width ?? 0, 'Geri yokken başlık görünür').toBeGreaterThan(40);
  await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Yuvarlak');
  await page.getByText('ORNEK Yuvarlak çubuk Ø50').first().click();
  await expect(page.getByRole('region', { name: 'Malzeme sayfası' })).toBeVisible();
  await expect(page.locator('.tc-kabuk-gezi > .tc-kabuk-tema:not(.tc-kabuk-ileri)')).toBeVisible();
  await expect(async () => {
    expect((await baslik.boundingBox())?.width ?? 0, 'Geri varken başlık gözden kalkar').toBeLessThanOrEqual(1);
  }).toPass({ timeout: 5_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Malzeme Kataloğu' })).toBeAttached();
  expect(await ustCubukCakisanlar(page), 'üst çubukta üst üste binen düğmeler').toEqual([]);
});
