import { expect, test } from './ortak.ts';

// 4489, 4843: Okut > Elimdekiler sade düzen. Malzeme işin satırındadır, kart satır açılınca gelir; kartta ad ve sağda adet, tek durum satırı,
// tek eylem; süzgeç tek satır çip (taşarsa yana kayar); panel yana taşmaz. Teslim kutusu ve sepet tarayıcıda uydurulur (ORN- sentetik); sunucuya yazma gitmez.
test.use({ hesap: 'ornek.depo' });

const ist = (id: number, kod: string, ad: string) => ({ id, kod, ad });
const FREZE = ist(948901, 'ORN-F2', 'ORN-Freze 2');
const TESVIYE = ist(948902, 'ORN-TV3', 'ORN-Tesviye 3');
const uc = (i: { id: number; kod: string; ad: string }) => ({ konumId: i.id + 100, kod: i.kod, ad: i.ad, istasyonId: i.id });
const teslim = (id: number, durum: string, ek: Record<string, unknown> = {}) => ({
  id, no: `ORN-TS-${id}`, malzemeId: 948911, malzemeAd: 'ORN-Levha 25x35x50 mm uzun adli deneme malzemesi', miktar: '1.000', partiId: null, statuId: null,
  kaynak: uc(FREZE), hedef: uc(TESVIYE), uretimEmriId: null, istekId: null, aciklama: null, durum, alinan: null, redNedeni: null, gonderenAd: 'ORN Kisi',
  kapatanAd: null, aliciAd: null, gonderim: '2026-12-14T10:30:00+03:00', kapanis: null, surum: 1, ...ek,
});
const KUTU = {
  gelenler: [], isteklerim: [], gonderdiklerim: [teslim(948921, 'yolda'), teslim(948922, 'red', { redNedeni: 'ORN olcu disi' })],
  istasyonlar: [FREZE], hedefIstasyonlar: [FREZE, TESVIYE], depoKonumlari: [], araAlanlar: [], buradakiIstasyonId: FREZE.id, harita: null, zemin: null,
};
const satir = (n: number, ek: Record<string, unknown> = {}) => ({
  malzemeId: 948910 + n, kod: `ORN-YM-${n}`, ad: `ORN-Deneme mil ${n}`, partiId: null, partiEtiketi: `ORN-LT-${n}`, statuId: null, miktar: '12.000', yolda: '0',
  uretimEmriId: null, getiren: 'ORN Kisi', gelis: '2026-12-14T11:30:00+03:00', koken: 'uretim', sonraki: { istasyonId: TESVIYE.id, kod: TESVIYE.kod, ad: TESVIYE.ad, opNo: 20 }, sonrakiYok: null, ...ek,
});
const SEPET = { istasyon: FREZE, emirler: [], satirlar: [satir(1), satir(2, { miktar: '0', yolda: '1.000' }), satir(3, { koken: 'teslim', sonraki: null, sonrakiYok: 'rota-disi' })] };

test('4489 Okut > Elimdekiler: başlıklı bölüm, adet sağda, çipler tek satır, panel taşmaz', async ({ page, ag, ac }) => {
  await page.route((u) => u.pathname === '/api/stok/teslim-kutusu', (r) => r.fulfill({ json: KUTU }));
  await page.route((u) => u.pathname === '/api/stok/teslim-kutusu/sepet', (r) => r.fulfill({ json: SEPET }));
  await ac('/stok');
  await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
  await page.getByRole('dialog', { name: 'Okut' }).getByRole('button', { name: /^Elimdekiler/ }).click();
  const panel = page.getByRole('dialog', { name: /^Elimdekiler/ });
  await expect(panel.getByRole('heading', { name: /^Biten, gönderilecek 1$/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Gönderdiklerim 2' })).toBeVisible();
  await expect(panel.locator('summary').filter({ hasText: 'Başka yere teslim et' })).toBeVisible();
  const genislik = page.viewportSize()?.width ?? 0;

  const kartlar = panel.getByRole('region', { name: 'ORN-Freze 2 sepeti' }).locator('.tc-mi-kartlar > .tc-stok-kart');
  await expect(kartlar).toHaveCount(3);
  for (const k of await kartlar.all()) {
    const ad = await k.locator('.tc-stok-kart-ad').boundingBox();
    const adet = await k.locator('.tc-stok-kart-adet').boundingBox();
    const kart = await k.boundingBox();
    expect(ad !== null && adet !== null && kart !== null, 'kart çizildi').toBe(true);
    if (ad === null || adet === null || kart === null) continue;
    expect(adet.x, 'adet adın sağında').toBeGreaterThanOrEqual(ad.x + ad.width - 1);
    expect(adet.x + adet.width, 'adet kartın içinde').toBeLessThanOrEqual(kart.x + kart.width + 1);
  }
  const ilk = kartlar.first();
  const ana = await ilk.getByRole('button', { name: 'Etiket bas ve teslim et' }).boundingBox();
  const degistir = await ilk.getByRole('button', { name: 'Adet ya da yeri değiştir' }).boundingBox();
  expect(ana !== null && degistir !== null && Math.abs(ana.y - degistir.y) < 4, 'Değiştir ana düğmeyle aynı satırda').toBe(true);

  const cipler = panel.getByRole('group', { name: 'Sepet süzgeci' }).getByRole('button');
  const ustler = await cipler.evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ustler).size, 'çipler tek satır').toBe(1);
  for (const c of await cipler.all()) {
    await c.scrollIntoViewIfNeeded();
    const k = await c.boundingBox();
    expect(k !== null && k.x >= 0 && k.x + k.width <= genislik, `${await c.innerText()} çipi kaydırınca görünür`).toBe(true);
  }
  expect(await panel.locator('.tc-stok-teslim-panel').evaluate((e) => e.scrollWidth - e.clientWidth), 'panel yana taşmaz').toBeLessThanOrEqual(0);
  expect(ag.yazmalar, 'paneli açmak yazmaz').toEqual([]);
});
