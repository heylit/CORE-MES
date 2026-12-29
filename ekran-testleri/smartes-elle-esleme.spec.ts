import type { Locator, Page } from '@playwright/test';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesAdaylariCevabi, SmartesBagCevabi, SmartesBagKoparCevabi, SmartesEsleCevabi } from '#paylasilan/sozlesme/smartes-elle-esleme.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5099: adımı SmartES'teki kayda eşleme ve bağı koparma. SmartES cevapları sahtedir (örnek veride bağlantı kapalı); veriler uydurmadır.
const aday = (smartesId: number, no: string, engel: string | null): SmartesAdaylariCevabi['adaylar'][number] =>
  ({ smartesId, no, stok: 'ORN-00001', operasyon: 'ORN-FRZ', istasyon: 'ORN Tezgah 1', adet: 50, uretilen: 5, tarih: '2026-12-20T08:00:00.000Z', engel, uyarilar: [] });
const ADAYLAR: SmartesAdaylariCevabi = {
  isEmriId: 1, emirNo: 'MM-ORN-1', opNo: 10, ad: 'Frezeleme', stokNo: 'ORN-00001', adet: 50, ara: 'ORN-00001', fazlasiVar: false,
  adaylar: [aday(71, 'ORN-W-26-0071', null), aday(72, 'ORN-W-26-0072', 'SmartES\'te bitmiş')],
};
const BAG: SmartesBagCevabi = { isEmriId: 1, emirNo: 'MM-ORN-1', opNo: 10, ad: 'Frezeleme', smartesNo: 'ORN-W-26-0071', elle: true, bekleyen: 5, hareket: 1 };

async function sahte(page: Page): Promise<{ eslenen: unknown[]; koparilan: unknown[] }> {
  const eslenen: unknown[] = [];
  const koparilan: unknown[] = [];
  await page.route(/\/api\/smartes\/emir-durumlari\?/, (r) => {
    const idler = (new URL(r.request().url()).searchParams.get('emir') ?? '').split(',').map(Number);
    const durum = koparilan.length > 0 ? 'kopuk' : eslenen.length > 0 ? 'gonderildi' : 'gonderilmedi';
    void r.fulfill({ json: { emirler: idler.map((emirId) => ({
      emirId, devreye: null, toplam: { durum, gonderilmez: null, gonderilen: durum === 'gonderildi' ? 1 : 0, toplam: 1, opNo: null, neden: null },
      adimlar: [{ isEmriId: 1, opNo: 10, ad: 'Frezeleme', durum, gonderilmez: null, smartesNo: durum === 'gonderilmedi' ? null : 'ORN-W-26-0071', neden: null, yazilamayan: null }],
    })) } satisfies SmartesEmirDurumlariCevabi });
  });
  await page.route(/\/api\/smartes\/esleme-adaylari\/\d+/, (r) => { void r.fulfill({ json: ADAYLAR }); });
  await page.route(/\/api\/smartes\/bag\/\d+$/, (r) => { void r.fulfill({ json: BAG }); });
  await page.route(/\/api\/smartes\/esle$/, (r) => { eslenen.push(r.request().postDataJSON()); void r.fulfill({ json: { emirNo: 'MM-ORN-1', opNo: 10, smartesNo: 'ORN-W-26-0071', bekleyen: 5 } satisfies SmartesEsleCevabi }); });
  await page.route(/\/api\/smartes\/bag-kopar$/, (r) => {
    koparilan.push(r.request().postDataJSON());
    void r.fulfill({ json: { emirNo: 'MM-ORN-1', opNo: 10, smartesNo: 'ORN-W-26-0071', kapananSayim: 5, kapananHareket: 1 } satisfies SmartesBagKoparCevabi });
  });
  return { eslenen, koparilan };
}

// Pencere gövdesi kendi içinde kayar; yana taşması belge ölçüsünde görünmez.
const yanaTasma = (pencere: Locator) => pencere.evaluate((p) => Math.max(...[p, ...p.querySelectorAll('.tc-smartes-ic, .tc-smartes-ic > *')].map((x) => x.getBoundingClientRect().right)) - p.getBoundingClientRect().right);

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('gitmemiş adım SmartES kaydına eşlenir, sonra bağı gerekçeyle koparılır', async ({ page, ag, ac }) => {
    const { eslenen, koparilan } = await sahte(page);
    await ac('/uretim-emirleri');
    await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
    await expect(page).toHaveURL(/\/uretim-emirleri\/\d+$/);
    const menu = page.getByRole('button', { name: 'SmartES işlemleri', exact: true }).first();
    await menu.click();
    await page.getByRole('menuitem', { name: 'SmartES\'teki işle eşle' }).click();
    const esle = page.getByRole('dialog', { name: /SmartES'teki işle eşle/ });
    await expect(esle.getByRole('radio', { name: 'ORN-W-26-0072' })).toBeDisabled();
    await esle.getByRole('radio', { name: 'ORN-W-26-0071' }).check();
    await expect(esle.getByText(/önceden üretilmiş 5 adet var/)).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await yanaTasma(esle)).toBeLessThanOrEqual(0);
    await esle.getByRole('button', { name: 'ORN-W-26-0071 ile eşle' }).click();
    await expect(esle).toHaveCount(0);
    expect(eslenen).toEqual([{ isEmriId: 1, smartesId: 71, no: 'ORN-W-26-0071' }]);

    await expect(menu).toContainText('SmartES\'te');
    await menu.click();
    await page.getByRole('menuitem', { name: 'Bağı kopar' }).click();
    const kopar = page.getByRole('dialog', { name: /SmartES bağını kopar/ });
    await kopar.getByRole('textbox', { name: /Gerekçe/ }).fill('ORN yanlış kayıt');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(await yanaTasma(kopar)).toBeLessThanOrEqual(0);
    await kopar.getByRole('button', { name: 'Bağı kopar (1 adım)' }).click();
    await expect(kopar).toHaveCount(0);
    expect(koparilan).toEqual([{ isEmriId: 1, no: 'ORN-W-26-0071', gerekce: 'ORN yanlış kayıt' }]);
    await expect(menu).toContainText('Bağı koparıldı');
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('yalnız okuyan', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('bağlı adımda yalnız sayıları görür; eşleyemez, bağı koparamaz', async ({ page, ag, ac }) => {
    const { eslenen } = await sahte(page);
    eslenen.push('bağlı');
    await ac('/uretim-emirleri');
    await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
    await page.getByRole('button', { name: 'SmartES işlemleri', exact: true }).first().click();
    await expect(page.getByRole('menuitem')).toHaveCount(1);
    await expect(page.getByRole('menuitem', { name: 'Üretim sayılarını göster' })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });
});
