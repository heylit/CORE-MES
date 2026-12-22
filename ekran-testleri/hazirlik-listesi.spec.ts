import { expect, test } from './ortak.ts';

// 4711: Hazırlık listesi (Üretim Emirleri ikinci menüsü). Satır emrin sıradaki işidir; geniş ekranda tablo, telefonda kart.
// Örnek emirler ORN tohumundandır; tabloda uzun söz ve düğme taşması sahte cevapla sınanır.
const madde = (ad: string, hal: string) => ({ madde: ad, hal, ham: hal, elle: null });
const UZUN = {
  yazabilir: true,
  emirler: [{
    emirId: 9001, emirNo: 'ORN-UE-2612-9001', urun: { kod: 'ORN-P-9001', ad: 'ORNEK uzun adlı flanşlı mil yatağı gövdesi' }, durum: 'planli', teslim: '2026-12-30',
    adimlar: [{
      isEmriId: 90011, opNo: 10, ad: 'CNC freze, ikinci bağlama', durum: 'bekliyor', hedef: 120, yapilan: 0, yuzde: 0, sistemStatusu: 'siparis', elle: null, sablondanFark: 0,
      istasyon: 'ORN Freze', makine: 'ORN-CNC-02', fason: false, planBaslangic: '2026-01-05T06:00:00.000Z', beklenen: [],
      tedarik: [{ asama: 'siparis', fason: false, talepNo: 'ORN-T1', siparisNo: 'ORN-S1', termin: '2026-12-24' }],
      maddeler: [madde('malzeme', 'eksik'), madde('cnc', 'eksik'), madde('ayna', 'eksik'), madde('sifir-noktasi', 'eksik'), madde('olcu-aleti', 'eksik'), madde('yayin', 'eksik')],
    }],
  }],
};
const telefonMu = (page: { viewportSize: () => { width: number } | null }) => (page.viewportSize()?.width ?? 1280) < 768;

test.describe('yetkili', () => {
  test.use({ hesap: 'ornek.planlama' });

  test('ikinci menüden açılır; tablo ya da kart, sayfa yatay taşmaz, açılış yazmaz', async ({ page, ag, ac }) => {
    await ac('/uretim-emirleri');
    await page.getByRole('link', { name: 'Hazırlık listesi' }).first().click();
    await expect(page).toHaveURL(/\/uretim-emirleri\/hazirlik-listesi$/);
    if (telefonMu(page)) {
      await expect(page.getByRole('article').first()).toBeVisible();
      await expect(page.getByRole('table', { name: 'Hazırlık listesi' })).toHaveCount(0);
    } else await expect(page.getByRole('table', { name: 'Hazırlık listesi' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Gönderilmeye hazır/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'okuma yazmaz').toEqual([]);
  });

  test('uzun ad ve sipariş sözüyle tablo kabına sığar, düğme parmak boyundadır', async ({ page, ac }) => {
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: UZUN }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByText(/Siparişte, 24\.12\.2026/).first()).toBeAttached();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (!telefonMu(page)) expect(await page.locator('.tc-ih-kap').evaluate((e) => e.scrollWidth - e.clientWidth), 'tablo sağa kaymaz').toBeLessThanOrEqual(1);
    for (const b of await page.locator('.tc-ih-ozet button').all()) expect((await b.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  });

  test('işe dokununca pencere açılır, Esc kapatır; Şablon düğmesi şablonu açar', async ({ page, ag, ac }) => {
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: UZUN }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    await page.getByRole('button', { name: /ORN-UE-2612-9001/ }).first().click();
    const pencere = page.getByRole('dialog', { name: /ORN-UE-2612-9001 OP 10/ });
    await expect(pencere.getByRole('region', { name: 'Takım ve bağlama' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pencere).toHaveCount(0);
    expect(ag.yazmalar, 'işe dokunmak yazmaz').toEqual([]);
    await page.getByRole('button', { name: 'Şablon' }).click();
    await expect(page).toHaveURL(/sekme=sablon/);
    await expect(page.getByRole('button', { name: 'Listeye dön' })).toBeVisible();
  });

  test('yüklenirken "Yükleniyor"', async ({ page, ac }) => {
    let birak: () => void = () => undefined;
    const bekle = new Promise<void>((r) => { birak = r; });
    await page.route('**/api/adimli-emirler/adim-matrisi', async (r) => { await bekle; await r.fallback(); });
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByRole('status').filter({ hasText: 'Yükleniyor' }).first()).toBeVisible();
    birak();
    await expect(page.getByRole('button', { name: /Gönderilmeye hazır/ })).toBeVisible();
  });
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('Adım Durumu yetkisi olmayan kişi listeyi göremez', async ({ page, ac }) => {
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByRole('alert').or(page.getByText(/yetki/i)).first()).toBeVisible();
    await expect(page.getByRole('table', { name: 'Hazırlık listesi' })).toHaveCount(0);
    await expect(page.getByRole('article')).toHaveCount(0);
  });
});
