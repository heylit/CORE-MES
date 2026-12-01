import { expect, tasmaOlc, test } from './ortak.ts';

// 4073 (karar a): Takımhane'de takım referans kütüphanesi. Tabloda bütün özellikler; masaüstünde ayrıntı sağda, darda yan pencerede;
// çizim önce 2B açılır. Referans kayıt stok değildir: kart açma penceresi açılır ama yazılmadan kapatılır.
test.use({ hesap: 'ornek.yonetici' });

test('referans kütüphanesi süzülür, ayrıntı 2B çizimle açılır', async ({ page, ac, ag }) => {
  const genislik = page.viewportSize()?.width ?? 0;
  const genis = genislik >= 1024;
  const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
  const resim = async (ad: string): Promise<void> => { if (klasor) await page.screenshot({ path: `${klasor}/${ad}-${String(genislik)}.png` }); };
  await ac('/takimhane/kutuphane');
  await expect(page.getByRole('heading', { name: 'Takım kütüphanesi' }).first()).toBeVisible();
  const sayi = Number((await page.getByText(/Referans katalog: \d+ takım/).textContent())?.match(/(\d+) takım/)?.[1]);
  expect(sayi).toBeGreaterThan(300);
  if (genis) {
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Takım ayrıntısı' }).locator('[data-cizim="2b"] svg')).toBeVisible();
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim('8-referans-liste');

  await page.getByLabel('Cins').selectOption('Delme');
  await page.getByLabel('Ø en az').fill('8');
  await page.getByLabel('Ø en çok').fill('8');
  await page.getByRole('button', { name: /^S / }).click();
  const ad = 'Spiral matkap 5×D Ø8';
  await expect(page.getByText(ad, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Spiral matkap HSS Ø8', { exact: true })).toHaveCount(0);
  await resim('9-referans-suzgec');

  await page.getByText(ad, { exact: true }).filter({ visible: true }).first().click();
  const yer = genis ? page.getByRole('complementary', { name: 'Takım ayrıntısı' }) : page.getByRole('dialog');
  await expect(yer.getByText(ad, { exact: true }).first()).toBeVisible();
  await expect(yer.locator('[data-cizim="2b"] svg')).toBeVisible();
  await expect(yer.getByRole('button', { name: '2B' })).toHaveAttribute('aria-pressed', 'true');
  await expect(yer.getByText('DIN 6537 L')).toBeVisible();
  await expect(yer.getByText('Referans', { exact: true })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await resim('10-referans-ayrinti');

  await yer.getByRole('button', { name: 'Stok kartı aç' }).click();
  const kart = page.getByRole('dialog', { name: 'Kart aç' });
  await expect(kart.getByLabel('Ad')).toHaveValue(ad);
  await kart.getByRole('button', { name: 'Vazgeç' }).click();
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

// Referanstan açılan kart stok listesinde "Referans · tür" rafında durur (bağsız rafa düşmez). Veri yazar: yalnız tek genişlikte.
test('referanstan açılan stok kartı stok listesinde Referans rafında görünür', async ({ page, ac, ag }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'kart açma veri yazar; genişlikler aynı veritabanını paylaşır');
  const ad = 'Spiral matkap HSS Ø3';
  await ac('/takimhane/kutuphane');
  await page.getByRole('textbox', { name: 'Ara', exact: true }).fill(ad);
  await page.getByText(ad, { exact: true }).filter({ visible: true }).first().click();
  const yan = page.getByRole('complementary', { name: 'Takım ayrıntısı' });
  const ac2 = yan.getByRole('button', { name: 'Stok kartı aç' });
  // Önceki koşu kartı açtıysa düğme çıkmaz; kart zaten referansa bağlıdır.
  if (await ac2.isVisible()) {
    await ac2.click();
    const kart = page.getByRole('dialog', { name: 'Kart aç' });
    await kart.getByRole('button', { name: 'Kartı aç' }).click();
    await expect(page.getByText(/SF-TKM-\d+ açıldı/)).toBeVisible();
  }
  await expect(yan.getByText('Stokta kartı var')).toBeVisible();
  await ac('/takimhane');
  await page.getByRole('group', { name: 'Görünüm' }).filter({ visible: true }).first().getByRole('button', { name: 'Tümü', exact: true }).click();
  await page.getByLabel('Kalem ara').filter({ visible: true }).first().fill(ad);
  await expect(page.getByRole('row').filter({ hasText: ad }).first()).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Referans · Spiral matkap' }).first()).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Kütüphaneye bağlı değil' })).toHaveCount(0);
  expect(ag.hatalar).toEqual([]);
});
