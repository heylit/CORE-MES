import { karsilastirmaAcik } from './teklif-ekrani.ts';
import { expect, tasmaOlc, test } from './ortak.ts';
import { HIZMET_KARTI, HIZMET_TALEBI, hizmetVerisi } from './satin-alma-hizmet-5123.veri.ts';

// 5123: hizmet talebinde uygulanacak malzeme formda ve talep sayfasında ayrıntı açılmadan görünür; seçilmemiş hizmet kartı seçilmiş gibi durmaz.
// 5125: teklif sayfasının üstünde talebin ve kalemlerin bilgisi. Yazma gitmez.
test.use({ hesap: 'ornek.satinalma' });
test.beforeEach(async ({ page }) => { await hizmetVerisi(page); });

test('5123 yeni hizmet talebi: hizmet kutusu boş, istenen işlem ayrı, uygulanacak malzeme satırda; öneri adımın adıyla gelir', async ({ page, ac }) => {
  await ac('/satin-alma/talepler');
  await page.getByRole('button', { name: 'Talebe çevir' }).first().click();
  const kalem = page.getByRole('listitem', { name: 'Kalem 1' });
  const hizmet = kalem.getByRole('combobox', { name: 'Hizmet', exact: true });
  await expect(hizmet).toHaveValue('');
  await expect(kalem.getByText('İstenen işlem:')).toBeVisible();
  await expect(kalem.getByText('Kart seçilmedi')).toBeVisible();
  await expect(kalem.getByText('ORN bağlantı flanşı')).toBeVisible();
  await hizmet.click();
  await expect(page.getByRole('listbox', { name: 'Bulunan hizmet kartları' }).getByRole('option')).toHaveCount(1);
  await page.getByRole('option', { name: /ORN-HZ-0011/ }).click();
  await expect(kalem.getByText('ORN çinko nikel kaplama')).toBeVisible();
  await expect(kalem.getByText('Kart seçilmedi')).toBeHidden();
  await kalem.getByRole('button', { name: 'Kalem 1: uygulanacak malzemeyi değiştir' }).click();
  await expect(kalem.getByRole('combobox', { name: 'Uygulanacak malzeme' })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

test('5591 saatle alınan hizmet kartı: emrin adedi saat olmaz, miktar boşalır ve neden yazar; adetli kartta adet durur', async ({ page, ac }) => {
  await page.route('**/api/satin-alma-malzeme-secenekleri?*', (r) => r.fulfill({ json: { malzemeler: [HIZMET_KARTI, { ...HIZMET_KARTI, no: 19, kod: 'ORN-HZ-0019', ad: 'ORN saatlik işlem', birim: 'saat' }] } }));
  await ac('/satin-alma/talepler');
  await page.getByRole('button', { name: 'Talebe çevir' }).first().click();
  const kalem = page.getByRole('listitem', { name: 'Kalem 1' });
  const miktar = kalem.getByRole('textbox', { name: /^Miktar/ });
  await expect(miktar).toHaveValue('120');
  await kalem.getByRole('combobox', { name: 'Hizmet', exact: true }).click();
  await page.getByRole('option', { name: /ORN-HZ-0019/ }).click();
  await expect(miktar).toHaveValue('');
  await expect(kalem.getByText(/^Emirde 120 adet\. Bu kart saat ile alınır/)).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await kalem.getByRole('button', { name: 'Kalem 1: kartı değiştir' }).click();
  await kalem.getByRole('combobox', { name: 'Hizmet', exact: true }).click();
  await page.getByRole('option', { name: /ORN-HZ-0011/ }).click();
  await expect(miktar).toHaveValue('120');
  await expect(kalem.getByText(/ile alınır/)).toHaveCount(0);
});

test('5123 talep sayfası: uygulanacak malzeme üst bilgide ve her kalemde; seçilmemişse "Belirtilmedi"', async ({ page, ac }) => {
  await ac(`/satin-alma/talepler?talep=${HIZMET_TALEBI}`);
  const tablo = page.getByRole('table', { name: 'ST-ORN-0512 kalemleri' });
  await expect(tablo.getByText('ORN bağlantı flanşı')).toBeVisible({ timeout: 15_000 });
  await expect(tablo.getByText('ORN tahrik mili')).toBeVisible();
  await expect(tablo.getByText('Belirtilmedi')).toBeVisible();
  await expect(tablo.getByText('ORN-UE-0031 · Op 30 · Kaplama')).toBeVisible();
  await expect(page.getByText('ORN bağlantı flanşı · ORN-YM-0009 · Rev B, ORN tahrik mili · ORN-YM-0010')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

test('5125 teklif sayfası: talep ve kalem bilgisi karşılaştırmanın altında, kapalı gelir ve açılır', async ({ page, ac }) => {
  await ac(`/satin-alma/teklifler?talep=${HIZMET_TALEBI}`);
  const kart = page.getByRole('region', { name: 'Talep ve kalem bilgisi' });
  await expect(kart.getByText('Talep ve kalem bilgisi')).toBeVisible({ timeout: 15_000 });
  await expect(kart.getByText('Deneme talep')).toBeHidden();
  await kart.getByText('Talep ve kalem bilgisi').click();
  await expect(kart.getByRole('link', { name: '2 çizim' })).toBeVisible();
  // Telefonda kalemler ayrı bölümde kapalı gelir.
  if ((page.viewportSize()?.width ?? 0) < 480) {
    await expect(kart.getByText('ORN bağlantı flanşı · ORN-YM-0009 · Rev B')).toBeHidden();
    await kart.getByText('Kalemler', { exact: true }).click();
  }
  await expect(kart.getByText('ORN bağlantı flanşı · ORN-YM-0009 · Rev B')).toBeVisible({ timeout: 15_000 });
  for (const m of ['Deneme talep', '8-12 mikron, tuz testi raporu ile', 'ORN-PRJ-01 · ORN pompa projesi']) await expect(kart.getByText(m)).toBeVisible();
  // Kartın tablosu tablette de yana kaymaz: miktar görünür kalır.
  expect(await kart.locator('.tc-tablo-kap').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  const ust = async (l: typeof kart) => (await l.boundingBox())?.y ?? -1;
  expect(await ust(kart)).toBeGreaterThan(await ust(await karsilastirmaAcik(page)));
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await kart.getByText('Talep ve kalem bilgisi').click();
  await expect(kart.getByText('Deneme talep')).toBeHidden();
});
