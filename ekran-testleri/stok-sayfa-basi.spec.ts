import { expect, test } from './ortak.ts';

// Stok sayfa başı: telefonda sabit açıklama iki satırda kesilir ve "Devamı" ile açılır; geniş ekranda kesilmez, düğme yoktur.
// Düğmeler tek satırda yana kayar; birincil eylem ilk yazılır.
test.use({ hesap: 'ornek.yonetici' });

test('Sayfa başı açıklaması: telefonda "Devamı" ile açılır, geniş ekranda tamdır', async ({ page, ag, ac }) => {
  // Stokun en uzun sabit açıklaması bu sayfadadır; 360'ta iki satıra sığmaz.
  await ac('/stok/sahipsiz-statulu');
  const aciklama = page.locator('.tc-stok-aciklama');
  await expect(aciklama).toBeVisible();
  const devami = page.getByRole('button', { name: 'Devamı' });
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    await expect(devami).toHaveCount(0);
    expect(await aciklama.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  } else {
    await expect(devami).toBeVisible();
    await expect(devami).toHaveAttribute('aria-expanded', 'false');
    await expect(devami).toHaveAttribute('aria-controls', await aciklama.getAttribute('id') ?? '');
    const kisa = (await aciklama.boundingBox())?.height ?? 0;
    expect((await devami.boundingBox())?.height ?? 0, 'dokunma boyu').toBeGreaterThanOrEqual(44);
    await devami.click();
    const kisalt = page.getByRole('button', { name: 'Kısalt' });
    await expect(kisalt).toHaveAttribute('aria-expanded', 'true');
    expect((await aciklama.boundingBox())?.height ?? 0).toBeGreaterThan(kisa);
    expect(await aciklama.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
    await kisalt.click();
    await expect(page.getByRole('button', { name: 'Devamı' })).toBeVisible();
  }
  expect(ag.hatalar).toEqual([]);
});

// 4470, 4604: Konumlar, Depo ve konumlar sayfasının tek tablolu sekmesidir; elle konum yalnız fason kutusudur, tablonun aracında durur.
test('Depo ve konumlar: Konumlar sekmesinde fason görünümünde "Fason kutusu aç" görünür; telefonda sayfa taşmaz', async ({ page, ag, ac }) => {
  await ac('/stok/konumlar?tur=fason');
  await expect(page.getByRole('heading', { name: 'Depo ve konumlar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fason kutusu aç' })).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 768) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
  expect(ag.hatalar).toEqual([]);
});

// 4006, 4604: Stok ayarları (Sistem Ayarları > Stok ve malzeme) kart başındaki uzun düğmeler 360'ta ve %130 yazıya denk 277 px'te sayfayı yana taşırıyordu.
test('Ayarlar: telefonda ve %130 genişlikte sayfa, içerik alanı ve kartlar yana taşmaz, düğme satırdan geniş değil', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
  for (const en of [360, 277]) {
    await page.setViewportSize({ width: en, height: 700 });
    await ac('/stok/ayarlar');
    await expect(page.getByRole('heading', { name: 'Fabrika Haritası eşlemesi' })).toBeVisible();
    await expect(page).toHaveURL(/\/ayarlar\?bolum=stok&konu=raf$/);
    const olcum = await page.evaluate(() => ({
      belge: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      icerik: ((e) => (e ? e.scrollWidth - e.clientWidth : 0))(document.querySelector('.tc-kabuk-icerik')),
      kartlar: [...document.querySelectorAll('.tc-kart')].filter((k) => k.scrollWidth > k.clientWidth).map((k) => k.querySelector('.tc-kart-baslik')?.textContent ?? '?'),
    }));
    expect(olcum, `${String(en)} px`).toEqual({ belge: 0, icerik: 0, kartlar: [] });
    // 4023: kayan düğme satırında hiçbir düğme satırdan geniş değildir ve yazısı düğmeden taşmaz; geniş yazı kırılır, kesik görünmez.
    const satir = await page.locator('.tc-kart .tc-stok-eylem').first().evaluate((e) => ({
      en: e.clientWidth, genis: [...e.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().width > e.clientWidth || b.scrollWidth > b.clientWidth).map((b) => (b.textContent ?? '').trim()),
    }));
    expect(satir.genis, `${String(en)} px, satır ${String(satir.en)} px`).toEqual([]);
  }
  expect(ag.hatalar).toEqual([]);
});
