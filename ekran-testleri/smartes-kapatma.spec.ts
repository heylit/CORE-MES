import type { Locator, Page } from '@playwright/test';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesKapatmaDurumu, SmartesKapatmaOnizlemesi } from '#paylasilan/sozlesme/smartes-kapatma.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5099: gönderilmiş işi SmartES'te pasife alma ve silme. SmartES cevapları sahtedir (örnek veride bağlantı kapalı); veriler uydurmadır.
const NO = 'ORN-W-26-0071';
async function sahte(page: Page): Promise<{ pasif: unknown[]; silinen: unknown[] }> {
  const pasif: unknown[] = [];
  const silinen: unknown[] = [];
  await page.route(/\/api\/smartes\/emir-durumlari\?/, (r) => {
    const idler = (new URL(r.request().url()).searchParams.get('emir') ?? '').split(',').map(Number);
    const durum = silinen.length > 0 ? 'gonderilmedi' : pasif.length > 0 ? 'pasif' : 'gonderildi';
    void r.fulfill({ json: { emirler: idler.map((emirId) => ({
      emirId, devreye: null, toplam: { durum, gonderilmez: null, gonderilen: durum === 'gonderildi' ? 1 : 0, toplam: 1, opNo: null, neden: null },
      adimlar: [{ isEmriId: 1, opNo: 10, ad: 'Frezeleme', durum, gonderilmez: null, smartesNo: NO, neden: null, yazilamayan: null }],
    })) } satisfies SmartesEmirDurumlariCevabi });
  });
  await page.route(/\/api\/smartes\/kapatma\/\d+$/, (r) => {
    void r.fulfill({ json: { emirId: 1, emirNo: 'MM-ORN-1', okunamadi: null, adimlar: [
      { isEmriId: 1, opNo: 10, ad: 'Frezeleme', smartesNo: NO, kopuk: false, uretilen: 0, calisiyor: true, pasifEngeli: null, silmeEngeli: null },
      { isEmriId: 2, opNo: 20, ad: 'Delik delme', smartesNo: 'ORN-W-26-0072', kopuk: true, uretilen: 24, calisiyor: false, pasifEngeli: 'SmartES\'te zaten pasif', silmeEngeli: 'üretim kaydı var' },
    ] } satisfies SmartesKapatmaOnizlemesi });
  });
  await page.route(/\/api\/smartes\/kapatma-durumu\/\d+$/, (r) => {
    void r.fulfill({ json: { adimlar: [{ isEmriId: 1, opNo: 10, islem: silinen.length > 0 ? 'sil' : 'pasif', durum: 'tamam', ileti: null }] } satisfies SmartesKapatmaDurumu });
  });
  await page.route(/\/api\/smartes\/pasife-al$/, (r) => { pasif.push(r.request().postDataJSON()); void r.fulfill({ json: { istenen: 1 } }); });
  await page.route(/\/api\/smartes\/sil$/, (r) => { silinen.push(r.request().postDataJSON()); void r.fulfill({ json: { istenen: 1 } }); });
  return { pasif, silinen };
}

// Pencere gövdesi kendi içinde kayar; yana taşması belge ölçüsünde görünmez.
const yanaTasma = (pencere: Locator) => pencere.evaluate((p) => Math.max(...[p, ...p.querySelectorAll('.tc-smartes-ic, .tc-smartes-ic > *')].map((x) => x.getBoundingClientRect().right)) - p.getBoundingClientRect().right);
const emriAc = async (page: Page) => {
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
  await expect(page).toHaveURL(/\/uretim-emirleri\/\d+$/);
  return page.getByRole('button', { name: 'SmartES işlemleri', exact: true }).first();
};

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('yanlış gönderilen iş pasife alınır, sonra gerekçeyle silinir', async ({ page, ag, ac }) => {
    const { pasif, silinen } = await sahte(page);
    await ac('/uretim-emirleri');
    const menu = await emriAc(page);
    await menu.click();
    await page.getByRole('menuitem', { name: 'SmartES\'te pasife al' }).click();
    const p = page.getByRole('dialog', { name: /SmartES'te pasife al/ });
    await expect(p.getByText('Pasife alınamaz: SmartES\'te zaten pasif')).toBeVisible();
    await expect(p.getByText(/şu an tezgâhta çalışılıyor/)).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await yanaTasma(p)).toBeLessThanOrEqual(0);
    await p.getByRole('button', { name: 'Pasife al (1 adım)' }).click();
    await expect(p).toHaveCount(0);
    expect(pasif).toEqual([{ adimlar: [{ isEmriId: 1, no: NO }] }]);
    await expect(menu).toContainText('SmartES\'te pasif');

    await menu.click();
    await page.getByRole('menuitem', { name: 'SmartES\'ten sil' }).click();
    const s = page.getByRole('dialog', { name: /SmartES'ten sil/ });
    await expect(s.getByText('Silinemez: üretim kaydı var')).toBeVisible();
    await s.getByRole('textbox', { name: /Gerekçe/ }).fill('ORN yanlış gönderildi');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await yanaTasma(s)).toBeLessThanOrEqual(0);
    await s.getByRole('button', { name: 'SmartES\'ten sil (1 adım)' }).click();
    await expect(s).toHaveCount(0);
    expect(silinen).toEqual([{ adimlar: [{ isEmriId: 1, no: NO }], gerekce: 'ORN yanlış gönderildi' }]);
    await expect(menu).toContainText('Gönderilmedi');
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('yalnız okuyan', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('pasife alma ve silme maddelerini görmez', async ({ page, ag, ac }) => {
    await sahte(page);
    await ac('/uretim-emirleri');
    await (await emriAc(page)).click();
    await expect(page.getByRole('menuitem', { name: 'Üretim sayılarını göster' })).toBeVisible();
    await expect(page.getByRole('menuitem')).toHaveCount(1);
    expect(ag.hatalar).toEqual([]);
  });
});
