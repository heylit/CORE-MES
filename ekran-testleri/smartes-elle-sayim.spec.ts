import type { Page } from '@playwright/test';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesSayilarCevabi, SmartesSayilariAlCevabi } from '#paylasilan/sozlesme/smartes-elle-sayim.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// 5099: SmartES üretim sayılarını emirden gösterme ve alma. SmartES cevapları sahtedir (örnek veride bağlantı kapalı); veriler uydurmadır.
const sayilar = (core: number): SmartesSayilarCevabi => ({
  emirId: 1, emirNo: 'MM-ORN-1', okunamadi: null, alinmaz: null, adimlar: [{
    isEmriId: 1, opNo: 10, ad: 'Frezeleme', smartesNo: 'ORN-10', smartes: { saglam: 24, hatali: 1 }, core: { saglam: core, hatali: 0 },
    bekleyen: core === 0 ? 0 : 6, bekleyenNedenleri: core === 0 ? [] : ['6 adet: SmartES kullanıcısı eşlenmemiş.'], neden: null, alinir: true,
  }],
});

async function sahte(page: Page): Promise<{ istenen: unknown[] }> {
  const istenen: unknown[] = [];
  await page.route(/\/api\/smartes\/emir-durumlari\?/, (r) => {
    const idler = (new URL(r.request().url()).searchParams.get('emir') ?? '').split(',').map(Number);
    void r.fulfill({ json: { emirler: idler.map((emirId) => ({
      emirId, devreye: null, toplam: { durum: 'gonderildi', gonderilmez: null, gonderilen: 1, toplam: 1, opNo: null, neden: null },
      adimlar: [{ isEmriId: emirId * 100 + 1, opNo: 10, ad: 'Frezeleme', durum: 'gonderildi', gonderilmez: null, smartesNo: 'ORN-10', neden: null, yazilamayan: null }],
    })) } satisfies SmartesEmirDurumlariCevabi });
  });
  await page.route(/\/api\/smartes\/sayilar\/\d+$/, (r) => { void r.fulfill({ json: sayilar(istenen.length === 0 ? 0 : 18) }); });
  // İlk istek işin yarısını okur; pencere kaldığı yerden kendisi sürdürür.
  await page.route(/\/api\/smartes\/sayilari-al$/, (r) => {
    istenen.push(r.request().postDataJSON());
    const ilk = istenen.length === 1;
    void r.fulfill({ json: {
      okunan: '2026-12-25T09:00:00.000Z', devam: ilk ? '2026-12-25T09:00:00.000Z' : null, hata: null, hataliOkundu: true, yazilan: ilk ? 10 : 8, onayda: 0, bekleyen: 6, yazilamayan: 0,
    } satisfies SmartesSayilariAlCevabi });
  });
  return { istenen };
}

async function sayilariAc(page: Page, ac: (yol: string) => Promise<unknown>) {
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
  await expect(page).toHaveURL(/\/uretim-emirleri\/\d+$/);
  await page.getByRole('button', { name: 'SmartES işlemleri', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Üretim sayılarını göster' }).click();
  return page.getByRole('dialog', { name: /SmartES üretim sayıları/ });
}

test.describe('sayıları alan', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('sayılar iki sistemde yan yana; alınca kalan parça kendiliğinden sürer, toplamı ve bekleyeni yazar', async ({ page, ag, ac }) => {
    const { istenen } = await sahte(page);
    const pencere = await sayilariAc(page, ac);
    await expect(pencere.getByText('+24, +1 hatalı')).toBeVisible();
    await pencere.getByRole('button', { name: 'Sayıları CORE\'a al' }).click();
    await expect(pencere.getByText('18 adet CORE\'a yazıldı.')).toBeVisible();
    await expect(pencere.getByText('6 adet bekliyor; nedeni adımın notunda.')).toBeVisible();
    await expect(pencere.getByText('6 adet: SmartES kullanıcısı eşlenmemiş.')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('smartes-sayilar.png') });
    expect(istenen).toMatchObject([{ devam: null }, { devam: '2026-12-25T09:00:00.000Z' }]);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('yalnız okuyan', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('sayıları görür, alamaz ve gönderemez', async ({ page, ag, ac }) => {
    await sahte(page);
    const pencere = await sayilariAc(page, ac);
    await expect(pencere.getByText('+24, +1 hatalı')).toBeVisible();
    await expect(pencere.getByRole('button', { name: 'Sayıları CORE\'a al' })).toHaveCount(0);
    await pencere.getByRole('button', { name: 'Kapat' }).last().click();
    await page.getByRole('button', { name: 'SmartES işlemleri', exact: true }).first().click();
    await expect(page.getByRole('menuitem')).toHaveCount(1);
    expect(ag.hatalar).toEqual([]);
  });
});
