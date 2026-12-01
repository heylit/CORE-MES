import { expect, tasmaOlc, test } from './ortak.ts';

// 4060 a: Kalite Merkezi formu bütün adımlar açık akar, yan listeden adıma gidilir; "Üretimden" kutusunda iş emri seçilince
// parça alanları emirden dolar. Kayıt yapılmaz: örnek veri değişmez. 360, 768 ve 1280'de pencere yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

test('muayene formu akışta açılır; iş emri seçilince parça dolar; adım listesi adıma götürür', async ({ page, ag, ac }, bilgi) => {
  await ac('/kalite-merkezi/muayeneler');
  await page.getByRole('button', { name: /Muayene kaydet/ }).first().click();
  const pencere = page.getByRole('dialog');
  const uretim = pencere.getByRole('region', { name: 'Üretimden' });
  await expect(uretim).toBeVisible();
  await expect(pencere.getByRole('navigation', { name: 'Adımlar' })).toBeVisible();
  await expect(pencere.getByRole('heading', { name: /Kontrol ve kaydet/ })).toBeAttached();

  const girdi = uretim.getByLabel(/İş emri \/ sipariş/);
  const liste = await girdi.getAttribute('list');
  const emirNo = liste === null ? '' : await page.locator(`datalist[id="${liste}"] option`).evaluateAll((o) => (o as HTMLOptionElement[]).map((x) => x.value).find((v) => v !== '') ?? '');
  test.skip(emirNo === '', 'örnek veride açık iş emri yok');
  await girdi.fill(emirNo);
  await expect(uretim.getByText('İş emri seçildi')).toBeVisible();
  await expect(pencere.getByLabel(/^Parça no/)).not.toHaveValue('');
  await expect(pencere.getByText('İş emrinden dolduruldu').first()).toBeVisible();

  await page.screenshot({ path: bilgi.outputPath('form-akisi-ust.png') });
  const adimlar = pencere.getByRole('navigation', { name: 'Adımlar' });
  // Arayüz bakışı: yapışkan şerit opaktır (altından kayan metin okunmaz); "Tek tek sor" dokunma hedefi en az 44 piksel.
  expect(await adimlar.evaluate((e) => getComputedStyle(e).backgroundColor), 'şerit zemini opak').not.toMatch(/rgba\([^)]*,\s*0?\.\d+\)|transparent/);
  const kip = await adimlar.getByRole('button', { name: 'Tek tek sor' }).boundingBox();
  expect(kip?.height ?? 0, 'Tek tek sor yüksekliği').toBeGreaterThanOrEqual(44);
  const son = adimlar.getByRole('button', { name: /Kontrol ve kaydet/ });
  await son.click();
  await expect(pencere.getByRole('heading', { name: /Kontrol ve kaydet/ })).toBeInViewport();
  await page.waitForTimeout(1200);
  await expect(son, 'gidilen adım seçili kalır').toHaveAttribute('aria-current', 'step');

  await page.screenshot({ path: bilgi.outputPath('form-akisi.png') });
  expect(ag.hatalar, 'konsol ve API hataları').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'sayfa yatay taşması').toBe(0);
});
