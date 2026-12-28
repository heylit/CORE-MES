import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4898: emir iptal penceresinde "talebini de kapat". İki talepten klavyeyle işaretlenen emirle birlikte kapanır; öteki açık kalır, Talepler'de
// ve talep sayfasında "Emri iptal edildi" işareti görünür. 360, 768 ve 1280 genişlikte pencere ve sayfa yatay taşmaz.
// Test kendi emrini ve taleplerini API'den açar.
interface Rotalar { rotalar: { id: number; standart: boolean }[]; revizyonlar: { id: number; rotaId: number; durum: string }[] }
const yaz = (page: Page, yol: string, data: unknown) => page.request.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });

async function emirAc(page: Page): Promise<number> {
  const adaylar = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar;
  for (const { no } of adaylar) {
    const r = await (await page.request.get(`${ADRES}/api/rota/urunler/${String(no)}`)).json() as Rotalar;
    const standart = r.rotalar.find((x) => x.standart);
    const rev = r.revizyonlar.find((x) => x.rotaId === standart?.id && x.durum === 'yururlukte');
    if (rev === undefined) continue;
    const c = await yaz(page, `/rota/revizyonlar/${String(rev.id)}/emre-kopyala`, { adet: 4, teslim: null, emirTuru: 'stok' });
    expect(c.status(), await c.text()).toBe(200);
    return (await c.json() as { uretimEmriId: number }).uretimEmriId;
  }
  test.skip(true, 'örnek veride yürürlükte rotası olan satılabilir kart yok');
  return 0;
}
async function talepAc(page: Page, uretimEmriId: number): Promise<{ id: string; no: string }> {
  const { malzemeler } = await (await page.request.get(`${ADRES}/api/satin-alma-malzeme-secenekleri?tur=malzeme`)).json() as { malzemeler: { no: number }[] };
  const c = await yaz(page, '/satin-alma-talepleri/hizli-ac', {
    id: randomUUID(), tur: 'malzeme', kategori: 'Üretim', aciklama: 'ORN deneme', uretimEmriId, kalemler: [{ malzemeNo: malzemeler[0]!.no, ad: '', birim: '', miktar: '3', aciklama: '' }],
  });
  expect(c.status(), await c.text()).toBe(200);
  return c.json() as Promise<{ id: string; no: string }>;
}

test('emir iptalinde işaretlenen talep kapanır, öteki açık kalır ve işaretlenir', async ({ page, ag, ac }) => {
  const emir = await emirAc(page);
  const [kapanan, kalan] = [await talepAc(page, emir), await talepAc(page, emir)];
  await ac(`/uretim-emirleri/${String(emir)}`);
  await page.getByRole('main').getByRole('button', { name: /işlemleri$/ }).first().click();
  await page.getByRole('menuitem', { name: 'İptal et' }).click();
  const pencere = page.getByRole('dialog', { name: /iptal edilsin mi\?$/ });
  const kutu = pencere.getByRole('checkbox', { name: `${kapanan.no} talebini de kapat` });
  await expect(kutu).not.toBeChecked();
  await expect(pencere.getByRole('checkbox', { name: `${kalan.no} talebini de kapat` })).not.toBeChecked();
  await kutu.focus();
  await page.keyboard.press('Space');
  await expect(kutu).toBeChecked();
  const iptal = pencere.getByRole('button', { name: 'İptal et' });
  await iptal.scrollIntoViewIfNeeded();
  await expect(iptal).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await pencere.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  ag.sifirla();
  await iptal.click();
  await expect.poll(() => ag.yazmalar).toContain(`POST /api/adimli-emirler/${String(emir)}/iptal`);
  await expect(pencere).toHaveCount(0);
  await expect(page.getByText(`Kapatılan satın alma talebi: ${kapanan.no}.`)).toBeVisible();

  await ac(`/satin-alma/talepler?talep=${encodeURIComponent(kalan.id)}`);
  await expect(page.getByText('Talebin üretim emri iptal edildi')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const talepler = (await (await page.request.get(`${ADRES}/api/satin-alma-taleplerim?sinir=500&kapsam=hepsi`)).json() as { talepler: { id: string; durum: string; emirIptali?: unknown }[] }).talepler;
  const bul = (id: string) => talepler.find((t) => t.id === id);
  expect([bul(kapanan.id)?.durum, bul(kalan.id)?.emirIptali]).toEqual(['iptal', { iptal: 1, emirli: 1 }]);
  expect(bul(kalan.id)?.durum).not.toBe('iptal');
});
