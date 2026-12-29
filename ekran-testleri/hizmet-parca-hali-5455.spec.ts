import { HALLER, sahteCevaplar, talepYolu } from './hizmet-parca-hali-5455.veri.ts';
import { ayrintilariAc, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5455: hizmete giden parçanın hangi operasyondan çıktığı ve nerede olduğu her listede yazar; satır üç genişlikte taşmaz.
test.use({ hesap: 'ornek.yonetici' });

for (const [yol, tablo] of [
  ['/satin-alma/dis-operasyonlar', 'Dış operasyonlar'], ['/sevkiyat/tum-isler', 'Sevkiyat işleri'], ['/stok', null],
] as const) for (const yazi of [100, 130]) test(`${yol}: giden parçanın statüsü yazar, sayfa taşmaz (yazı %${String(yazi)})`, async ({ page, ac }) => {
  if (yazi === 130) await yazi130(page);
  await sahteCevaplar(page);
  await ac(yol);
  const kap = tablo === null ? page.locator('main') : page.getByRole('table', { name: tablo });
  await expect(kap.getByText(HALLER[0]!.statu).first()).toBeVisible({ timeout: 20_000 });
  await ayrintilariAc(kap);
  for (const x of HALLER) {
    const statu = kap.locator('tr', { hasText: x.emir }).getByText(x.statu).first();
    await expect(statu).toBeVisible();
    expect(await statu.evaluate((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible'), `${x.emir}: statü kesilmez`).toBe(false);
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

test('talebin sayfasında kalem parçanın statüsünü ve durumunu taşır, sayfa taşmaz', async ({ page, ac }) => {
  await sahteCevaplar(page);
  for (const [n, x] of HALLER.entries()) {
    await ac(talepYolu(n));
    const kalemler = page.getByRole('table').filter({ hasText: 'ORN Isıl işlem' }).first();
    await expect(kalemler).toBeVisible({ timeout: 20_000 });
    await ayrintilariAc(kalemler);
    await expect(kalemler.getByText(x.statu)).toBeVisible();
    await expect(kalemler.getByText(x.durum, { exact: true })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  }
});

test('Dış operasyonlar: iki operasyonlu statü Durum sütununu ekrandan itmez', async ({ page, ac }) => {
  await sahteCevaplar(page);
  await ac('/satin-alma/dis-operasyonlar');
  const satir = page.getByRole('table', { name: 'Dış operasyonlar' }).locator('tr', { hasText: HALLER[1]!.emir });
  await expect(satir.getByText(HALLER[1]!.statu)).toBeVisible({ timeout: 20_000 });
  await expect(satir.getByText('14 adet')).toBeInViewport({ ratio: 1 });
});

test('Talebe çevir: kalemde parçanın statüsü yazar, malzeme kaldırılınca statü de gider', async ({ page, ac }) => {
  await sahteCevaplar(page);
  await ac('/satin-alma/talepler');
  await page.getByRole('button', { name: 'Talebe çevir' }).first().click();
  const kalem = page.getByRole('listitem', { name: 'Kalem 1' });
  await expect(kalem.getByText(HALLER[0]!.statu)).toBeVisible({ timeout: 20_000 });
  await kalem.getByRole('button', { name: 'Kalem 1: uygulanacak malzemeyi değiştir' }).click();
  await expect(kalem.getByRole('combobox', { name: 'Uygulanacak malzeme' })).toBeVisible();
  await expect(kalem.getByText(HALLER[0]!.statu)).toHaveCount(0);
});
