import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4886 D5: formda koşul ve hesap, 360, 768 ve 1280'de. Uçlar sahte cevapla gelir.
const bilgi = { kod: 'ORN.KAL.FR.001', ad: 'ORN-Hurda formu', kategoriId: 1, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [], herkesGorur: false, gorenRoller: [] };
const alan = { ipucu: null, tur: 'alan', tip: 'metin', zorunlu: false, birim: null, secenekler: [] };
const OGELER = [
  { ...alan, anahtar: 'sonuc', baslik: 'Sonuç', tip: 'secim', secenekler: ['Kabul', 'Ret'] },
  { ...alan, anahtar: 'neden', baslik: 'Ret nedeni', zorunlu: true },
  { ...alan, anahtar: 'uretim', baslik: 'Üretilen', tip: 'sayi' },
  { ...alan, anahtar: 'hurda', baslik: 'Hurda', tip: 'sayi' },
  { ...alan, anahtar: 'oran', baslik: 'Hurda oranı', tip: 'sayi', birim: '%' },
];
async function tasmaYok(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
}

test('koşul ve hesap kurulur, denenir ve formla kaydedilir', async ({ page, ac }) => {
  const kaydedilen: { icerik: { ogeler: Record<string, unknown>[] } }[] = [];
  const tasarim = { id: 31, durum: 'taslak', surum: 1, revizyonlar: [], bilgi, icerik: { ogeler: OGELER }, asil: null, kaynak: null };
  await page.route('**/api/formlar/kategoriler', (r) => r.fulfill({ json: { kategoriler: [{ id: 1, kod: 'KAL', ad: 'ORN-Kalite', sablonSayisi: 1, surum: 1 }] } }));
  await page.route('**/api/formlar/tasarim/roller', (r) => r.fulfill({ json: { roller: [] } }));
  await page.route('**/api/formlar/tasarim/temel-sablonlar', (r) => r.fulfill({ json: { sablonlar: [] } }));
  await page.route('**/api/formlar/tasarim/31', (r) => r.fulfill({ json: tasarim }));
  await page.route('**/api/formlar/tasarim/31/kaydet', (r) => {
    const g = r.request().postDataJSON() as (typeof kaydedilen)[number];
    kaydedilen.push(g);
    return r.fulfill({ json: { ...tasarim, icerik: g.icerik, surum: 2 } });
  });
  await ac('/formlar/tasarim/31');
  const kagit = page.getByRole('region', { name: 'Form', exact: true });
  await kagit.getByRole('button', { name: /^Ret nedeni \(/ }).click();
  await kagit.getByRole('combobox', { name: 'Bakılacak alan' }).selectOption({ label: 'Sonuç' });
  await expect(kagit.getByText('Koşulda hangi cevapta görüneceğini seçin.')).toBeVisible();
  await kagit.getByRole('checkbox', { name: 'Ret' }).check();
  await tasmaYok(page);
  await kagit.getByRole('button', { name: 'Tamam' }).click();
  await expect(kagit.getByText('Yalnız "Sonuç" Ret ise görünür.')).toBeVisible();
  await kagit.getByRole('button', { name: /^Hurda oranı \(/ }).click();
  await kagit.getByRole('combobox', { name: 'Değeri' }).selectOption('yuzde');
  await kagit.getByRole('combobox', { name: 'Birinci sayı' }).selectOption({ label: 'Hurda' });
  await kagit.getByRole('combobox', { name: 'İkinci sayı' }).selectOption({ label: 'Üretilen' });
  await tasmaYok(page);
  await kagit.getByRole('button', { name: 'Tamam' }).click();
  await expect(kagit.getByText('Hesaplanır: Hurda ÷ Üretilen × 100')).toBeVisible();
  // Koşulun baktığı alan altına inince neden yazar; geri alınınca düzelir.
  const tut = kagit.getByRole('button', { name: /^Sonuç: taşı/ });
  await tut.focus();
  await page.keyboard.press('ArrowDown');
  await expect(kagit.getByText(/o alan bunun üstünde olmalı/)).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expect(kagit.getByText(/o alan bunun üstünde olmalı/)).toHaveCount(0);

  const islem = async (ad: string) => { await page.getByRole('button', { name: 'Form işlemleri' }).click(); await page.getByRole('menuitem', { name: ad }).click(); };
  await islem('Doldurmayı dene');
  const dene = page.getByRole('dialog', { name: 'Doldurmayı dene' });
  await expect(dene.getByRole('textbox', { name: /Ret nedeni/ })).toHaveCount(0);
  await dene.getByRole('combobox', { name: 'Sonuç' }).selectOption('Ret');
  await expect(dene.getByRole('textbox', { name: /Ret nedeni/ })).toBeVisible();
  await dene.getByRole('textbox', { name: 'Üretilen' }).fill('200');
  await expect(dene.getByRole('status', { name: /Hurda oranı/ })).toHaveText('—');
  await dene.getByRole('textbox', { name: 'Hurda', exact: true }).fill('3');
  await expect(dene.getByRole('status', { name: /Hurda oranı/ })).toHaveText('1,5 %');
  await tasmaYok(page);
  await page.keyboard.press('Escape');

  if ((page.viewportSize()?.width ?? 0) < 768) await islem('Taslağı kaydet'); else await page.getByRole('button', { name: 'Taslağı kaydet' }).click();
  await expect.poll(() => kaydedilen.length).toBe(1);
  expect(kaydedilen[0]?.icerik.ogeler[1]).toMatchObject({ kosul: { oge: 'sonuc', degerler: ['Ret'] } });
  expect(kaydedilen[0]?.icerik.ogeler[4]).toMatchObject({ hesap: { islem: 'yuzde', kaynaklar: [{ oge: 'hurda', sutun: null }, { oge: 'uretim', sutun: null }] } });
});
