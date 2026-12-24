import { kapaliModulYoluMu } from '#paylasilan/kapali-moduller.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// Yeni ekranda kabuk ikinci menü şeridini çizmez (soru 315 a): menünün maddeleri ekranın kendi sekmeleridir, üst üste iki şerit
// kalmaz. Şeridi kendi menüsü olan ekranda şerit durur. Adresler istemci/src/ortak/rota/yeni-ekran-menusu.ts'deki listedir.
test.use({ hesap: 'ornek.yonetici' });

const YENI_EKRANLAR = [
  '/finans',
  '/ik', '/ik-islemlerim', '/denetim-hazirlik', '/cnc-kurulum/yeni', '/cnc-kurulum',
].filter((yol) => !kapaliModulYoluMu(yol));

// Ekran başına ayrı test: her açılış kendi süresini alır (tek testte art arda açılış 360'ta sınırı aşıyordu).
for (const yol of YENI_EKRANLAR) {
  test(`${yol}: yeni ekranda kabuğun ikinci menü şeridi yoktur, sayfa yatay taşmaz`, async ({ page, ag, ac }) => {
    await ac(yol);
    await expect(page.locator('.tc-kabuk-icerik')).toBeVisible();
    await expect(page.locator('.tc-ikinci'), yol).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, `${yol}: yatay taşma`).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
}

// Planlama ayrı sayfadır (658 b): şeridi kabuğun Planlama menüsüdür; ekran kendi sekmesini çizmez, tek şerit vardır.
test('Planlama ekranında kabuğun Planlama şeridi durur, seçili madde görünümdür', async ({ page, ac }) => {
  await ac('/plan/terminler');
  const menu = page.getByRole('navigation', { name: 'Planlama menüsü' });
  // 4246: eski Terminler sayfası Malzeme maddesinin sekmesidir.
  await expect(menu.locator('[aria-current="page"]')).toHaveText(/^Malzeme/);
  await expect(page.locator('.tc-ikinci')).toHaveCount(1);
});

// /ik yeni ekrandır (1614); İK'nın eski sayfası PDKS aktarma kabuk şeridiyle açılır.
test('eski ekranda kabuğun ikinci menü şeridi durur', async ({ page, ac }) => {
  await ac('/ik/pdks');
  await expect(page.getByRole('navigation', { name: 'İnsan Kaynakları menüsü' })).toBeVisible();
});

// Reçete ve Rota'nın yeni ekranı kendi sekmesini çizmez, kabuğun şeridi durur (553 1 a).
for (const [yol, madde] of [['/recete-rota', 'Ürün ve rotalar'], ['/recete-rota/sureler', 'Süreler']] as const) {
  test(`${yol}: Reçete ve Rota yeni ekranında kabuğun şeridi durur, tek şerit vardır`, async ({ page, ac }) => {
    await ac(yol);
    const menu = page.getByRole('navigation', { name: 'Reçete ve Rota menüsü' });
    await expect(menu, yol).toBeVisible();
    await expect(menu.locator('[aria-current="page"]'), yol).toHaveText(new RegExp(`^${madde}`));
    await expect(page.getByRole('tablist', { name: 'Reçete ve Rota bölümleri' }), yol).toHaveCount(0);
  });
}

// Üretim Hazırlık, Üretim Terminali, Malzemeler ve Kalite Merkezi de öyle (553 1 a, 2; 979 a). Eski `/eski` adreslerinin
// yeni adrese gitmesi arkon, arkon-yeni ve uretim-terminali testlerinde sınanır (1392 a).
const SERITLI = [
  ['/arkon/uretim', 'Üretim', 'Üretim'], ['/arkon/hazirlik', 'Üretim', 'Hazırlık'],
  ['/uretim-terminali', 'Üretim Terminali', 'Operatör'],
  ['/malzemeler', 'Malzeme Kataloğu', 'Katalog'], ['/malzemeler/ayarlar', 'Malzeme Kataloğu', 'Ayarlar'],
  ['/kalite-merkezi/dof', 'Kalite Merkezi', 'DÖF'],
] as const;
const TEK_MADDELI = new Set<string>(['Üretim Terminali']);
for (const [yol, menuAdi, madde] of SERITLI) {
  test(`${yol}: yeni ekranda kabuğun şeridi durur`, async ({ page, ac }) => {
    await ac(yol);
    // Telefonda tek maddelik şerit çizilmez (618c); madde DOM'da kalır, seçili madde aynıdır. Üretim Terminali her genişlikte kendi
    // şeridini kabuğun üst çubuğuna koyar (geniş 2052-1 a, telefon ve dik tablet 4294), tek maddelik şerit orada da çizilmez.
    const menu = page.locator(`nav[aria-label="${menuAdi} menüsü"]`);
    const en = page.viewportSize()?.width ?? 0;
    if (TEK_MADDELI.has(menuAdi) && (en < 768 || menuAdi === 'Üretim Terminali')) await expect(menu, yol).toBeHidden();
    else await expect(menu, yol).toBeVisible();
    await expect(menu.locator('[aria-current="page"]'), yol).toHaveText(new RegExp(`^${madde}`));
    // Ekran kabuk menüsünün kopyasını sekme olarak çizmez. Üretim sayfasının kendi bölüm sekmeleri (Tablo, Günlük hedef...) aynı adı taşır.
    await expect(page.getByRole('tablist', { name: 'Üretim', exact: true }), yol).toHaveCount(yol === '/arkon/uretim' ? 1 : 0);
  });
}
