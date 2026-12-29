import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5366: Sistem Ayarları tek sayfa; solda bölümler, bölümde konular. Dar ekranda önce bölüm listesi gelir, seçince bölüm açılır.
test.use({ hesap: 'ornek.yonetici' });

const BOLUMLER = [
  ['firma', 'Firma ve görünüm'], ['belge', 'Belge ve numaralar'], ['onay', 'Onaylar'], ['uretim', 'Üretim ve plan'], ['stok', 'Stok ve malzeme'], ['satin-alma', 'Satın alma'],
  ['satis', 'Satış'], ['kalite', 'Kalite'], ['finans', 'Finans'], ['logo', 'Logo (muhasebe)'], ['smartes', 'SmartES'], ['baglanti', 'Cihazlar ve e-posta'],
  ['yetki', 'Yetki ve güvenlik'], ['bakim', 'Bakım'],
] as const;

const dar = (page: Page) => (page.viewportSize()?.width ?? 0) < 800;
const bolumListesi = (page: Page) => page.getByRole('navigation', { name: 'Ayar bölümleri' });
const bolumBasligi = (page: Page, ad: string) => page.getByRole('heading', { level: 2, name: ad, exact: true });

// Sayfa ve satırlar yana taşmaz; her satırda ayarın adı okunur (sıfır genişliğe düşmez, kutunun altında kalmaz).
async function bolumOlc(page: Page, ne: string): Promise<void> {
  expect((await tasmaOlc(page)).belge, `${ne}: sayfa yana taşıyor`).toBeLessThanOrEqual(0);
  const kusur = await page.locator('.tc-ayd-satir').evaluateAll((satirlar) => satirlar.flatMap((li) => {
    const ad = li.querySelector('.tc-ayd-ad');
    const kontrol = li.querySelector('.tc-ayd-kontrol');
    if (ad === null) return [];
    const a = ad.getBoundingClientRect();
    const k = kontrol?.getBoundingClientRect();
    const biner = k !== undefined && k.width > 0 && a.right > k.left + 1 && a.left < k.right - 1 && a.bottom > k.top + 1 && a.top < k.bottom - 1;
    const isim = li.getAttribute('data-ayar') ?? '?';
    return [...(li.scrollWidth > li.clientWidth + 1 ? [`${isim} taşıyor`] : []), ...(a.width < 80 ? [`${isim} adı ezik`] : []), ...(biner ? [`${isim} adı kutunun altında`] : [])];
  }));
  expect(kusur, ne).toEqual([]);
  const bosluk = await page.locator('.tc-ayar-metin').evaluateAll((kutular) => kutular.flatMap((k) => {
    const alt = Math.max(...[...k.children].map((c) => c.getBoundingClientRect().bottom));
    const bos = k.getBoundingClientRect().bottom - alt;
    return k.children.length > 0 && bos > 20 ? [`${k.textContent?.slice(0, 30) ?? ''}: ${String(Math.round(bos))} piksel boş`] : [];
  }));
  expect(bosluk, `${ne}: yazının altında boşluk`).toEqual([]);
}

test('her bölüm açılır: başlığı doğru, sayfa ve satırlar yana taşmaz, hata yok', async ({ page, ag, ac }) => {
  test.setTimeout(150_000);
  for (const [anahtar, ad] of BOLUMLER) {
    await ac(`/ayarlar?bolum=${anahtar}`);
    await expect(bolumBasligi(page, ad)).toBeVisible();
    // Kapalı konular da ölçülür: hepsi sırayla açılır.
    const kapali = page.locator('.tc-ayd-konu-baslik > button[aria-expanded="false"]');
    while (await kapali.count() > 0) await kapali.first().click();
    await page.waitForLoadState('networkidle');
    await bolumOlc(page, ad);
  }
  expect(ag.hatalar).toEqual([]);
});

test('Satın alma: modülün ekranı açılınca üstteki konular açık, yazılan değer yerinde kalır', async ({ page, ag, ac }) => {
  await ac('/ayarlar?bolum=satin-alma');
  const kutu = page.locator('[data-ayar="satin-alma.erken-geliyor-gun"]').getByRole('textbox');
  await kutu.fill('77');
  await page.getByRole('button', { name: /^Onay basamakları/ }).click();
  await expect(page).toHaveURL(/konu=basamaklar/);
  await expect(page.getByRole('heading', { name: 'Onay limitleri' })).toBeVisible();
  await expect(kutu).toHaveValue('77');
  expect(ag.yazmalar).toEqual([]);
});

test('modülün kendi formunda yazılan değer: arama ve bölüm değişimi sorar, "Burada kal" yerinde bırakır', async ({ page, ag, ac }) => {
  await ac('/ayarlar?bolum=satin-alma&konu=basamaklar');
  const kutu = page.getByRole('spinbutton', { name: 'Net maliyet ağırlığı' });
  const soru = page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' });
  await kutu.fill('77');
  // Bu ekran her basışta kendini baştan çizer.
  await page.getByRole('button', { name: 'Basamak ekle' }).click();
  await page.getByRole('searchbox', { name: 'Ayar ara' }).fill('kdv');
  await expect(soru).toContainText('Onay basamakları ve onaylı tedarikçiler');
  await soru.getByRole('button', { name: 'Burada kal' }).click();
  await expect(kutu).toHaveValue('77');
  expect(ag.yazmalar).toEqual([]);
});

test('seçilince kaydedilen tablo hücresi: aynı tıklamayla başka bölüme geçilirken sorulmaz', async ({ page, ac }) => {
  test.skip(dar(page), 'dar ekranda bölüm listesi konunun yanında durmaz');
  let kayit = 0;
  await page.route('**/api/satin-alma-kategorileri/*/kaydet', async (r) => { kayit += 1; await r.fulfill({ response: await page.request.get('/api/satin-alma-kategorileri') }); });
  await ac('/ayarlar?bolum=satin-alma&konu=talep-kategorileri');
  await page.getByRole('table', { name: 'Talep kategorileri' }).getByRole('button', { name: /1\. onay/ }).first().click();
  const secim = page.getByRole('combobox', { name: /1\. onay/ });
  await secim.selectOption({ label: await secim.inputValue() === 'İster' ? 'İstemez' : 'İster' });
  await bolumListesi(page).getByText('Satış', { exact: true }).click();
  await expect(bolumBasligi(page, 'Satış')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' })).toHaveCount(0);
  await expect.poll(() => kayit).toBe(1);
});

test('bölüm seçimi adrestedir: geri ve ileri tuşu, yenileme aynı yere getirir', async ({ page, ag, ac }) => {
  await ac('/ayarlar');
  await expect(bolumListesi(page)).toBeVisible();
  await bolumListesi(page).getByRole('button', { name: 'Onaylar' }).click();
  await expect(bolumBasligi(page, 'Onaylar')).toBeVisible();
  await expect(page).toHaveURL(/\?bolum=onay$/);
  if (dar(page)) {
    await expect(bolumListesi(page)).toBeHidden();
    await page.getByRole('button', { name: 'Bütün bölümler' }).click();
    await expect(bolumListesi(page)).toBeVisible();
    await expect(bolumBasligi(page, 'Onaylar')).toBeHidden();
  }
  await bolumListesi(page).getByRole('button', { name: 'Kalite' }).click();
  await expect(bolumBasligi(page, 'Kalite')).toBeVisible();
  await page.goBack();
  if (dar(page)) await expect(bolumListesi(page)).toBeVisible();
  else await expect(bolumBasligi(page, 'Onaylar')).toBeVisible();
  await page.goForward();
  await expect(bolumBasligi(page, 'Kalite')).toBeVisible();
  await page.reload();
  await expect(bolumBasligi(page, 'Kalite')).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});

test('arama günlük sözcükle bulur, sonuçtan ayarın yerine götürür ve satırı gösterir', async ({ page, ag, ac }) => {
  await ac('/ayarlar');
  const kutu = page.getByRole('searchbox', { name: 'Ayar ara' });
  await kutu.fill('müzik');
  const sonuclar = page.getByRole('region', { name: 'Arama sonuçları' });
  await expect(sonuclar.getByRole('list', { name: 'Konular' }).getByRole('button').first()).toContainText('Giriş ekranı sesi');
  await bolumOlc(page, 'arama sonuçları');
  await sonuclar.getByRole('list', { name: 'Konular' }).getByRole('button').first().click();
  await expect(page).toHaveURL(/\?bolum=firma&konu=giris-sesi$/);
  await expect(bolumBasligi(page, 'Firma ve görünüm')).toBeVisible();
  await expect(page.locator('[data-ayar="kabuk.giris-sesi"]')).toBeInViewport();
  expect(ag.hatalar).toEqual([]);
});

// Genel arama (Ctrl K): ayar başka sayfadan da, Sistem Ayarları açıkken de satırına götürür.
test('genel aramadan ayara gidilir; sayfa açıkken ikinci ayar da satırını gösterir', async ({ page, ag, ac }) => {
  await ac('/stok');
  const bul = async (yazi: string, sonuc: RegExp) => {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Ara ya da kayıt gir' }).fill(yazi);
    await page.getByRole('listbox', { name: 'Arama sonuçları' }).getByRole('option', { name: sonuc }).first().click();
  };
  await bul('günün sözü', /Günün sözü/);
  await expect(page).toHaveURL(/\/ayarlar\?ayar=kabuk\.karsilama-soz/);
  await expect(page.locator('[data-ayar^="kabuk.karsilama-soz"]')).toBeInViewport();
  await bul('hizmet kdv', /hizmet KDV/i);
  await expect(page).toHaveURL(/\/ayarlar\?ayar=logo\.hizmet-kdv-orani$/);
  await expect(page.locator('[data-ayar="logo.hizmet-kdv-orani"]')).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('eski adresler yeni yerini açar', async ({ page, ag, ac }) => {
  for (const [eski, yeni] of [
    ['/ayarlar?sekme=yedek', /\?bolum=bakim&konu=yedekler$/], ['/ayarlar?sekme=moduller&modul=stok', /\?bolum=stok&konu=raf$/],
    ['/ayarlar/yetkiler', /\?bolum=yetki&konu=roller$/], ['/ayarlar/sayfa-yetkileri', /\?bolum=yetki&konu=kisiler$/],
  ] as const) {
    await ac(eski);
    await expect(page, eski).toHaveURL(yeni);
    await expect(page.locator('.tc-ayd-konu[data-acik]').first(), eski).toBeVisible();
  }
  expect(ag.hatalar).toEqual([]);
});

// Kutu, Kaydet düğmesi çıkınca yerinden oynamaz; hatalı değerde ayarın adı görünür kalır. Yazılan kaydedilmez.
async function yazarkenOynamaz(page: Page): Promise<void> {
  const satir = page.locator('[data-ayar="logo.kdv-orani"]');
  const kutu = satir.getByRole('textbox').or(satir.getByRole('spinbutton'));
  await expect(kutu).toBeVisible();
  await kutu.scrollIntoViewIfNeeded();
  const yer = async () => { const [k, s] = [await kutu.boundingBox(), await satir.boundingBox()]; return { x: Math.round((k?.x ?? 0) - (s?.x ?? 0)), y: Math.round((k?.y ?? 0) - (s?.y ?? 0)) }; };
  const once = await yer();
  await expect(satir.getByRole('button', { name: 'Kaydet' })).toHaveCount(0);
  await kutu.fill('999');
  await expect(satir.getByRole('button', { name: 'Kaydet' })).toBeVisible();
  expect(await yer(), 'kutu yazarken yerinden oynadı').toEqual(once);
  await bolumOlc(page, 'hatalı değer');
  await satir.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(satir.getByRole('button', { name: 'Kaydet' })).toHaveCount(0);
}

test('sayı kutusu yazarken ve hatalı değerde yerinde durur', async ({ page, ag, ac }) => {
  await ac('/ayarlar?ayar=logo.kdv-orani');
  await yazarkenOynamaz(page);
  expect(ag.yazmalar).toEqual([]);
});

test('telefonda büyük yazıyla (%130) bölümler taşmaz, satır adları okunur', async ({ page, ag, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g360', 'telefon ölçüsü');
  test.setTimeout(150_000);
  await yazi130(page);
  for (const [anahtar, ad] of BOLUMLER) {
    await ac(`/ayarlar?bolum=${anahtar}`);
    await expect(bolumBasligi(page, ad)).toBeVisible();
    await bolumOlc(page, `${ad} %130`);
  }
  await ac('/ayarlar?ayar=logo.kdv-orani');
  await yazarkenOynamaz(page);
  expect(ag.hatalar).toEqual([]);
});
