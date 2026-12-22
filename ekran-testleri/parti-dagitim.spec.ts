import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4282 D5: partilere tam dağıtım. Böl panelinde hızlı doldurma, "Dağıtılmayan" ve gönderme engeli; dağıtılan emir üst kayıt olur
// (listede "N parti, X adet", sayfada "partilere dağıtıldı" notu bir kez, plan yerleşimi uyarısı ve Böl yok). 360, 768 ve 1280 genişlikte yatay taşma yok.
// Test kendi Stoğa üretim emrini API'den açar (100 adet) ve ekrandan dağıtır; örnek veriye başka yazmaz.
interface Rotalar { rotalar: { id: number; standart: boolean }[]; revizyonlar: { id: number; rotaId: number; durum: string }[] }
// saat-serbest: teslim yalnız ileride olsun diye bugünden sayılır; test sonucu tarihe bağlı değil.
const tarih = (gun: number): string => new Date(Date.now() + gun * 86_400_000).toISOString().slice(0, 10);

async function yuzAdetlikEmir(page: Page): Promise<number> {
  const adaylar = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar;
  for (const { no } of adaylar) {
    const r = await (await page.request.get(`${ADRES}/api/rota/urunler/${String(no)}`)).json() as Rotalar;
    const standart = r.rotalar.find((x) => x.standart);
    const rev = r.revizyonlar.find((x) => x.rotaId === standart?.id && x.durum === 'yururlukte');
    if (rev === undefined) continue;
    const c = await page.request.post(`${ADRES}/api/rota/revizyonlar/${String(rev.id)}/emre-kopyala`, {
      headers: { 'istek-kimligi': randomUUID() }, data: { adet: 100, teslim: tarih(20), emirTuru: 'stok' },
    });
    expect(c.status(), await c.text()).toBe(200);
    return (await c.json() as { uretimEmriId: number }).uretimEmriId;
  }
  test.skip(true, 'örnek veride yürürlükte rotası olan satılabilir kart yok');
  return 0;
}

// Genişlik Playwright projesinden gelir (g360, g768, g1280).
test('partilere dağıtım: hızlı doldurma, dağıtılmayan engeli ve üst kayıt görünümü taşmaz', async ({ page, ag, ac }) => {
  const id = await yuzAdetlikEmir(page);
  await ac(`/uretim-emirleri/${String(id)}`);
  const ana = page.getByRole('main');
  await ana.getByRole('button', { name: /işlemleri$/ }).first().click();
  await page.getByRole('menuitem', { name: 'Böl (parti ya da kol)' }).click();
  await ana.getByRole('button', { name: 'Partilere böl' }).click();
  await expect(ana.getByRole('button', { name: 'Eşit böl' })).toHaveCount(0);

  const hizli = ana.getByRole('group', { name: 'Hızlı doldur' });
  await hizli.getByRole('combobox', { name: 'Hızlı doldur' }).selectOption('basina');
  await hizli.getByLabel('Parti başına adet', { exact: true }).fill('40');
  await hizli.getByRole('button', { name: 'Doldur' }).click();
  for (const [i, adet] of ['40', '40', '20'].entries()) await expect(ana.getByLabel(`Parti ${String(i + 1)}`, { exact: true })).toHaveValue(adet);
  await expect(ana.getByLabel('Dağıtılmayan', { exact: true })).toHaveValue('0');

  // Toplam eksikken gönderme kapalı ve nedeni yanında.
  await ana.getByLabel('Parti 3', { exact: true }).fill('19');
  await expect(ana.getByLabel('Dağıtılmayan', { exact: true })).toHaveValue('1');
  const gonder = ana.getByRole('button', { name: 'Partilere böl ve onaya gönder' });
  await expect(gonder).toHaveAttribute('aria-disabled', 'true');
  await expect(ana.getByText('Dağıtılmayan 1 adet; partilerin toplamı 100 olmalı.')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  await hizli.getByRole('combobox', { name: 'Hızlı doldur' }).selectOption('sayi');
  await hizli.getByLabel('Parti sayısı', { exact: true }).fill('2');
  await hizli.getByRole('button', { name: 'Doldur' }).click();
  await expect(ana.getByLabel('Parti 2', { exact: true })).toHaveValue('50');
  await expect(ana.getByLabel('Parti 3', { exact: true })).toHaveCount(0);
  await expect(gonder).not.toHaveAttribute('aria-disabled', 'true');
  const sonuc = ana.getByRole('table', { name: 'Bölme sonucu' });
  if (await sonuc.count() > 0) await expect(sonuc.getByText('Üst kayıt; üretmez')).toBeVisible();
  ag.sifirla();
  await gonder.click();
  await expect.poll(() => ag.yazmalar).toContain(`POST /api/adimli-emirler/${String(id)}/partilere-dagit`);
  expect(ag.yazmalar.filter((y) => y.endsWith('/bol'))).toEqual([]);

  // Üst kayıt: sayfada not bir kez, plan yerleşimi uyarısı yok (gerçek sayfa ölçülür), Böl yok; taşma yok.
  await ac(`/uretim-emirleri/${String(id)}`);
  await expect(ana.getByText(/^Bu emir partilere dağıtıldı: üretmez/)).toBeVisible();
  await expect(ana.getByText(/partilere dağıtıldı/)).toHaveCount(1);
  await expect(ana.getByText(/plan motorunun yerleşiminde yok/)).toHaveCount(0);
  // 4282 D6: adım tablosu üst kayıtta durum ve hazırlık yerine "Partilerde" yazar.
  const adimTablosu = ana.getByRole('table', { name: 'Adımlar ve hazırlık' });
  await expect(adimTablosu.getByText('Partilerde').first()).toBeVisible();
  await expect(adimTablosu.getByText('Terminale gönderilmedi')).toHaveCount(0);
  // 4282 D7: sayfa özeti üst kayıtta partileri gösterir; emir adedine sağlam sayımı, adım ilerlemesi ve terminal durumu yok.
  const ozet = ana.getByRole('group', { name: 'Emrin özeti' });
  await expect(ana.locator('.tc-emir-serit').getByText('2 parti, 100 adet')).toBeVisible();
  await expect(ozet.getByText('Partilerde üretilir')).toBeVisible();
  await expect(ozet.getByText(/Terminale gönderilmedi|çıkışı/)).toHaveCount(0);
  await ana.getByRole('button', { name: /işlemleri$/ }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Böl (parti ya da kol)' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
