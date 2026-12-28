import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// 4463 (kart B + a): satın alma talebinin kalem seçicisinde "Logo'da" bölümü. Köprü ekran ortamında yoktur; seçici Logo ucu sahte
// cevapla döner (ORN-). Seçiciyi kullanan herkes Logo kartını görür; CORE'a almak yalnız malzemeler.yaz.
const LOGO = {
  durum: 'tamam', ileti: null,
  kartlar: [{ logoKayitNo: 40, kod: 'ORN-LG-1040', ad: 'Deneme rulman 40', birimSeti: 'ADET', kartTuru: '13', aktif: true, durum: 'yeni', koduUyar: true, tmi: null }],
};

async function secicideAra(page: Page, ac: (adres: string) => Promise<unknown>) {
  await page.route('**/api/malzeme-secici-logo?*', (r) => r.fulfill({ json: LOGO }));
  await ac('/satin-alma/talepler?bolum=yeni');
  const kutu = page.getByRole('combobox', { name: 'Malzeme', exact: true }).first();
  await kutu.click({ timeout: 15_000 });
  await kutu.fill('Deneme rulman');
  const bolum = page.getByRole('region', { name: "Logo'da" }).first();
  await expect(bolum.getByText('Deneme rulman 40')).toBeVisible({ timeout: 10_000 });
  return bolum;
}

test.describe('4463 talep seçicisinde Logo bölümü (yönetici)', () => {
  test('yazınca Logo bölümü gelir; malzeme yazabilen CORE\'a alabilir; sayfa taşmaz', async ({ page, ac }) => {
    const bolum = await secicideAra(page, ac);
    await expect(bolum.getByRole('button', { name: "ORN-LG-1040 CORE'a al" })).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});

// Örnek hesaplarda talep açıp malzeme yazamayan rol yok (İK, proses mühendisi, üretim müdürü böyledir); satın alma hesabının oturum
// cevabından malzemeler.yaz çıkarılır. Sunucu yetkisi logo-secici.test.ts T4'te sınanır.
test.describe('4463 talep seçicisinde Logo bölümü (talep açar, malzeme yazamaz)', () => {
  test.use({ hesap: 'ornek.satinalma' });
  test('Logo kartını görür ama CORE\'a alamaz; kart açılmasını ister', async ({ page, ac }) => {
    await page.route('**/api/oturum', async (r) => {
      const cevap = await r.fetch();
      const govde = (await cevap.json()) as { kullanici: { islemler: string[] } | null };
      const k = govde.kullanici;
      await r.fulfill({ response: cevap, json: k ? { ...govde, kullanici: { ...k, islemler: k.islemler.filter((i) => i !== 'malzemeler.yaz') } } : govde });
    });
    const bolum = await secicideAra(page, ac);
    await expect(bolum.getByRole('button', { name: /CORE'a al/ })).toHaveCount(0);
    await expect(bolum.getByRole('link', { name: 'Kart açılmasını iste' })).toBeVisible();
  });
});
