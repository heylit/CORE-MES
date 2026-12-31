import type { Page } from '@playwright/test';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5099: SmartES rozetinden gönderme. SmartES cevapları sahtedir (örnek veride bağlantı kapalı); veriler uydurmadır.
test.use({ hesap: 'ornek.planlama' });

type Adim = SmartesEmirDurumlariCevabi['emirler'][number]['adimlar'][number];
const adim = (isEmriId: number, opNo: number, durum: Adim['durum'], neden: string | null = null): Adim =>
  ({ isEmriId, opNo, ad: 'Frezeleme', durum, gonderilmez: null, smartesNo: durum === 'gonderilmedi' ? null : `ORN-${String(opNo)}`, neden, yazilamayan: null });

async function sahte(page: Page): Promise<{ gonderilen: unknown[] }> {
  const gonderilen: unknown[] = [];
  await page.route(/\/api\/smartes\/emir-durumlari\?/, (r) => {
    const idler = (new URL(r.request().url()).searchParams.get('emir') ?? '').split(',').map(Number);
    void r.fulfill({ json: { emirler: idler.map((emirId) => ({
      emirId, devreye: null, toplam: { durum: 'degisti', gonderilmez: null, gonderilen: 1, toplam: 3, opNo: 20, neden: 'Adet 40 → 50' },
      adimlar: [adim(emirId * 100 + 1, 10, 'gonderildi'), adim(emirId * 100 + 2, 20, 'degisti', 'Adet 40 → 50'), adim(emirId * 100 + 3, 30, 'gonderilmedi')],
    })) } satisfies SmartesEmirDurumlariCevabi });
  });
  await page.route(/\/api\/smartes\/gonderim\/\d+$/, (r) => {
    void r.fulfill({ json: { emirId: 1, emirNo: 'MM-ORN-1', urun: { kod: 'ORN-1', ad: 'ORN parça' }, baglantiAcik: true, elle: true, adimlar: [
      { isEmriId: 1, opNo: 10, ad: 'Frezeleme', hal: 'guncel', smartesNo: 'ORN-10', farklar: [], neden: null, parca: null, makineler: [{ ad: 'ORN Freze', secilen: true, smartesKod: 'F-01' }] },
      { isEmriId: 2, opNo: 20, ad: 'Frezeleme', hal: 'degisti', smartesNo: 'ORN-20', farklar: [{ alan: 'Adet', eski: '40', yeni: '50' }], neden: null, parca: null, makineler: [{ ad: 'ORN Freze', secilen: true, smartesKod: 'F-01' }] },
      { isEmriId: 3, opNo: 30, ad: 'Frezeleme', hal: 'yeni', smartesNo: null, farklar: [{ alan: 'Adet', eski: null, yeni: '50' }], neden: null, parca: null, makineler: [{ ad: 'ORN Freze', secilen: true, smartesKod: 'F-01' }] },
    ] } satisfies SmartesGonderimOnizlemesi });
  });
  await page.route(/\/api\/smartes\/gonder$/, (r) => {
    gonderilen.push(r.request().postDataJSON());
    void r.fulfill({ json: { istenen: 1, atlanan: [] } });
  });
  return { gonderilen };
}

test('emir sayfası: rozet menü açar, pencerede seçilen adım gider; sayfa yana taşmaz', async ({ page, ag, ac }) => {
  const { gonderilen } = await sahte(page);
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
  await expect(page).toHaveURL(/\/uretim-emirleri\/\d+$/);
  await page.getByRole('button', { name: 'SmartES işlemleri', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Değişikliği gönder' }).click();
  const pencere = page.getByRole('dialog', { name: /SmartES'e gönder/ });
  await expect(pencere.getByText('Adet 40 → 50')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('smartes-gonder.png') });
  await pencere.getByText('OP 30 Frezeleme').click();
  await pencere.getByRole('button', { name: '1 adımı gönder' }).click();
  await expect(pencere).toBeHidden();
  expect(gonderilen).toEqual([{ isEmirleri: [2] }]);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});

test('liste: "SmartES\'e gitmeyen" süzgecinden seçilen emirler topluca gider', async ({ page, ag, ac }) => {
  const { gonderilen } = await sahte(page);
  await ac('/uretim-emirleri');
  await page.getByRole('button', { name: 'Filtre', exact: true }).click();
  const panel = page.getByRole('group', { name: 'Filtre', exact: true });
  await panel.getByRole('button', { name: /^SmartES'e gitmeyen \d+$/ }).click();
  await panel.getByRole('button', { name: 'Kapat', exact: true }).click();
  await page.getByRole('button', { name: 'SmartES\'e gönder', exact: true }).click();
  const pencere = page.getByRole('dialog', { name: 'SmartES\'e gitmeyen emirler' });
  await expect(pencere.getByText('1 adım değişti, 1 adım gönderilmedi').first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('smartes-toplu.png') });
  await pencere.getByRole('button', { name: /^\d+ emri gönder$/ }).click();
  await expect(pencere).toBeHidden();
  expect(gonderilen).toHaveLength(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
