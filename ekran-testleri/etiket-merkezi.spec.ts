import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4871: Etiket Merkezi iki sayfadır. "Etiket bas" aranan ya da bekleyen etiketi önizleyip basar; "Yazıcılar" bu cihazın yazıcısını seçer.
const dar = (page: Page) => (page.viewportSize()?.width ?? 0) < 900;
const secili = (page: Page) => (dar(page) ? page.getByRole('dialog', { name: 'Etiket' }) : page.getByRole('complementary', { name: 'Seçili etiket' }));
const YAZICI_ANAHTARI = 'coremes.etiket-merkezi.olcu-yazicisi';
const tarayiciSec = (page: Page, olcu?: { genislik: number; yukseklik: number }) => page.addInitScript(([k, o]) => {
  const y = { yaziciId: null, yaziciAd: 'Bu bilgisayar', baglanti: 'tarayici', ...(o ? { olcu: o } : {}) };
  localStorage.setItem(k, JSON.stringify({ yazicilar: { '100x100': y, '100x50': y, '50x25': y }, turOlcusu: {}, gecis: [] }));
}, [YAZICI_ANAHTARI, olcu] as const);

async function ilkParti(page: Page): Promise<{ id: number; lotNo: string }> {
  const cevap = await page.request.get('/api/stok/partiler?sayfa=1&sayfaBoyu=1');
  expect(cevap.ok()).toBe(true);
  const { satirlar } = await cevap.json() as { satirlar: { id: number; lotNo: string }[] };
  test.skip(satirlar.length === 0, 'örnek veride parti yok');
  return satirlar[0]!;
}

test('sayfa açılır: arama, yazıcı ve sekmeler görünür; okuma yazmaz, yatay taşma yok', async ({ page, ag, ac }) => {
  await ac('/etiket-merkezi');
  await expect(page.getByRole('searchbox', { name: 'Etiket bul' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Etiket kodunu okut' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /^Basılacaklar/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Basılanlar' }).click();
  await expect(page).toHaveURL(/\?liste=basilan$/);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('numara yazınca kayıt bulunur, gerçek önizlemesi açılır ve Bas örtülmeden görünür; bulmak basmaz', async ({ page, ag, ac }) => {
  const lot = await ilkParti(page);
  await tarayiciSec(page);
  await ac('/etiket-merkezi');
  await page.getByRole('searchbox', { name: 'Etiket bul' }).fill(lot.lotNo);
  await page.getByRole('button', { name: `${lot.lotNo} etiketini göster` }).click();
  const panel = secili(page);
  await expect(panel.getByRole('img', { name: /önizleme$/ })).toBeVisible();
  const bas = panel.getByRole('button', { name: /^Bas · \d+ etiket$/ });
  await expect(bas).toBeEnabled();
  await bas.scrollIntoViewIfNeeded();
  expect(await bas.evaluate((d) => { const r = d.getBoundingClientRect(); return d.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), 'Bas örtülmez').toBe(true);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('yazıcı seçili değilken Bas yazıcı sorar, basmaz', async ({ page, ag, ac }) => {
  const lot = await ilkParti(page);
  await ac(`/etiket-merkezi?tur=lot&id=${String(lot.id)}`);
  await secili(page).getByRole('button', { name: /^Bas · \d+ etiket$/ }).click();
  await expect(page.getByRole('dialog', { name: /yazıcısı/i })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('Seçerek bas: raflar işaretlenir, Bas örtülmeden görünür; tür değişince seçim durur, seçmek basmaz', async ({ page, ag, ac }) => {
  await tarayiciSec(page);
  await ac('/etiket-merkezi');
  await page.getByRole('tab', { name: 'Seçerek bas' }).click();
  await expect(page).toHaveURL(/\?liste=sec$/);
  const kutular = page.getByRole('list', { name: 'Raf' }).getByRole('checkbox');
  await expect(kutular.first()).toBeVisible();
  await kutular.nth(0).check();
  await kutular.nth(1).check();
  await expect(page.getByText('2 seçili', { exact: true }).first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  if (dar(page)) await page.getByRole('button', { name: /^Etiket(leri)? bas$/ }).click();
  const panel = dar(page) ? page.getByRole('dialog', { name: 'Seçilen etiketler' }) : secili(page);
  await expect(panel.getByRole('img', { name: /önizleme$/ })).toBeVisible();
  const bas = panel.getByRole('button', { name: 'Bas · 2 etiket' });
  await expect(bas).toBeEnabled();
  await bas.scrollIntoViewIfNeeded();
  expect(await bas.evaluate((d) => { const r = d.getBoundingClientRect(); return d.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), 'Bas örtülmez').toBe(true);
  // 20'den çok etiket sorulur; vazgeçince hiçbir şey basılmaz.
  await panel.getByRole('textbox', { name: 'Her birinden' }).fill('11');
  await panel.getByRole('button', { name: 'Bas · 22 etiket' }).click();
  const soru = page.getByRole('dialog', { name: '22 etiket basılsın mı?' });
  await expect(soru).toBeVisible();
  await soru.getByRole('button', { name: 'Vazgeç' }).click();
  // Adet kaydedilecek bir yazı değildir: pencere sormadan kapanır.
  if (dar(page)) { await expect(soru).toHaveCount(0); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); }
  const telefon = (page.viewportSize()?.width ?? 0) <= 480;
  if (telefon) await page.getByRole('combobox', { name: 'Etiket türü' }).selectOption('konum'); else await page.getByRole('button', { name: 'Yer', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Yer' }).getByRole('checkbox').first()).not.toBeChecked();
  if (telefon) await page.getByRole('combobox', { name: 'Etiket türü' }).selectOption('raf'); else await page.getByRole('button', { name: /^Raf 2/ }).click();
  await expect(kutular.nth(1)).toBeChecked();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('Seçerek bas: üretim lotu, hatalı parça ve koli listeleri açılır; koli tek tek girilir, okumak yazmaz', async ({ page, ag, ac }) => {
  await tarayiciSec(page);
  await ac('/etiket-merkezi?liste=sec');
  const telefon = (page.viewportSize()?.width ?? 0) <= 480;
  for (const [anahtar, ad] of [['malzeme-karti', 'Üretim lotu'], ['hatali-parca', 'Hatalı parça'], ['sevk-koli', 'Sevk kolisi']] as const) {
    const cevap = page.waitForResponse((r) => r.url().includes('/etiket-merkezi/kayitlar') && r.url().includes(`tur=${anahtar}`));
    if (telefon) await page.getByRole('combobox', { name: 'Etiket türü' }).selectOption(anahtar); else await page.getByRole('group', { name: 'Etiket türü' }).getByRole('button', { name: ad }).click();
    const { satirlar } = await (await cevap).json() as { satirlar: unknown[] };
    await expect(page.getByRole('list', { name: ad }).getByRole('listitem')).toHaveCount(satirlar.length);
    expect((await tasmaOlc(page)).belge, `${ad} yatay taşma`).toBeLessThanOrEqual(0);
  }
  await expect(page.getByRole('list', { name: 'Sevk kolisi' }).getByRole('checkbox')).toHaveCount(0);
  const gir = page.getByRole('button', { name: /koli gir$/ });
  if (await gir.count() > 0) {
    await gir.first().click();
    const panel = dar(page) ? page.getByRole('dialog', { name: 'Koli etiketi' }) : secili(page);
    await expect(panel.getByRole('textbox', { name: 'Koli sayısı', exact: true })).toBeVisible();
  }
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

test('A4 kâğıt: seçilir, sayfa sayısı yazar; yazdırmada etiketler A4 sayfaya bölünmeden dizilir', async ({ page, ag, ac }) => {
  await page.addInitScript(() => { window.print = () => undefined; });
  await tarayiciSec(page);
  await ac('/etiket-merkezi/yazicilar');
  await page.getByRole('button', { name: '100x100 yazıcısını değiştir' }).click();
  const pencere = page.getByRole('dialog', { name: /yazıcısı/i });
  await pencere.getByLabel('Kâğıt').selectOption('a4');
  await expect(pencere.getByText(/ölçek %100 olsun/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByText('Windows yazdırma · A4 kâğıt')).toBeVisible();
  await page.route('**/api/etiket-merkezi/sablonlar/deneme-100x100/yazdir', async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { sayfalar: unknown[] };
    // Dokuz etiket: iki dolu sayfa ve bir etiketlik üçüncü sayfa.
    await r.fulfill({ response: c, json: { ...g, sayfalar: Array.from({ length: 9 }, () => g.sayfalar[0]) } });
  });
  await page.getByRole('button', { name: '100x100 deneme bas' }).click();
  await expect(page.locator('.tc-etk-a4')).toHaveCount(3);
  await page.emulateMedia({ media: 'print' });
  const olcu = await page.locator('.tc-etk-a4').evaluateAll((l) => l.map((s) => {
    const k = s.getBoundingClientRect();
    const e = [...s.querySelectorAll('svg')].map((x) => x.getBoundingClientRect());
    return { sayi: e.length, icinde: e.every((x) => x.left >= k.left && x.right <= k.right && x.top >= k.top && x.bottom <= k.bottom), en: Math.round(e[0]!.width / 96 * 25.4) };
  }));
  expect(olcu).toEqual([{ sayi: 4, icinde: true, en: 100 }, { sayi: 4, icinde: true, en: 100 }, { sayi: 1, icinde: true, en: 100 }]);
  expect(ag.hatalar).toEqual([]);
});

test('eski adresler tek sayfaya taşınır; seçim ve adet korunur', async ({ page, ac }) => {
  const lot = await ilkParti(page);
  await ac(`/etiket-merkezi/etiketler?tur=lot&id=${String(lot.id)}&adet=2`);
  await expect(page).toHaveURL(new RegExp(`/etiket-merkezi\\?tur=lot&id=${String(lot.id)}&adet=2$`));
  await expect(secili(page).getByRole('textbox', { name: 'Adet' })).toHaveValue('2');
  await ac('/etiket-merkezi/baskilar');
  await expect(page).toHaveURL(/\/etiket-merkezi\?liste=basilan$/);
  await ac('/etiket-merkezi/sablonlar');
  await expect(page).toHaveURL(/\/etiket-merkezi\/yazicilar$/);
});

// 3011 a: standart dışı rulo cihazın yazıcısıyla seçilir; tasarım o ölçüye orantılı oturur.
test('cihazın özel ölçüsü önizlemeye işler; okunmayan ölçüde neden yazılır ve Bas kapalıdır', async ({ page, ag, ac }) => {
  const lot = await ilkParti(page);
  await tarayiciSec(page, { genislik: 80, yukseklik: 60 });
  await ac(`/etiket-merkezi?tur=lot&id=${String(lot.id)}`);
  await expect(secili(page).locator('svg[viewBox="0 0 80 60"]').first()).toBeVisible();
  expect(ag.hatalar).toEqual([]);
  await tarayiciSec(page, { genislik: 20, yukseklik: 10 });
  await page.reload();
  await expect(secili(page).getByText(/Bu ölçüde (QR|kod|yazı) okunmaz .* en küçük ölçü \d+x\d+ mm\./)).toBeVisible();
  await expect(secili(page).getByRole('button', { name: /^Bas/ })).toBeDisabled();
  expect(ag.yazmalar).toEqual([]);
});

test('Yazıcılar: bu cihazın yazıcısı ve tanımlı yazıcılar görünür; varsayılan ölçü denenir, kaydedilmez', async ({ page, ag, ac }) => {
  await ac('/etiket-merkezi/yazicilar');
  await expect(page.getByRole('heading', { name: 'Tanımlı yazıcılar' })).toBeVisible();
  await page.getByText('Etiketin varsayılan ölçüsünü değiştir').click();
  await page.getByRole('combobox', { name: 'Etiket', exact: true }).selectOption('malzeme-etiketi-100x50');
  const bolum = page.getByRole('region', { name: 'Varsayılan ölçü' });
  await bolum.getByLabel('Etiket boyu (mm)').fill('60');
  await expect(bolum.getByText(/Ölçek %100/)).toBeVisible();
  const kaydet = bolum.getByRole('button', { name: 'Ölçüyü kaydet' });
  await expect(kaydet).toBeEnabled();
  await kaydet.scrollIntoViewIfNeeded();
  expect(await kaydet.evaluate((d) => { const r = d.getBoundingClientRect(); return d.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), 'Kaydet örtülmez').toBe(true);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});

// Depocu basar ve okur, yazıcı tanımlayamaz; bu cihazın yazıcısını seçer.
test.describe('depocu (bas + oku, yazıcı yazmaz)', () => {
  test.use({ hesap: 'ornek.depo' });

  test('yazıcısını seçebilir, yazıcı ekleyemez', async ({ page, ag, ac }) => {
    await ac('/etiket-merkezi');
    await page.getByRole('button', { name: 'Yazıcı seç' }).click();
    await expect(page.getByRole('dialog', { name: /yazıcısı/i })).toBeVisible();
    await ac('/etiket-merkezi/yazicilar');
    await expect(page.getByRole('heading', { name: 'Tanımlı yazıcılar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Yazıcı ekle' })).toHaveCount(0);
    await expect(page.getByText('Etiketin varsayılan ölçüsünü değiştir')).toHaveCount(0);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
  });
});
