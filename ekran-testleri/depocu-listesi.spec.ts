import type { Page } from '@playwright/test';
import type { GoturulecekIstek, SepetSatiri, Teslim } from '#paylasilan/sozlesme/stok.ts';
import { izli } from '../istemci/src/moduller/stok/takip-ornek.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5544: depocunun Götürülecek ve Gelecek satırlarında düğme yazının üstüne binmez. Listeler tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
test.use({ hesap: 'ornek.depo' });

const istek = (id: number, ad: string, ek: Partial<Omit<GoturulecekIstek, 'takip'>> = {}): GoturulecekIstek => izli({
  id, no: `MI-${String(id)}`, kaynakKimligi: `orn:${String(id)}`, malzemeId: 900 + id, malzemeAd: ad, miktar: '40', karsilanan: null, istasyonId: 4, istasyonAd: 'ORN Torna', uretimEmriId: null, aciklama: 'ORN vardiya başı',
  durum: 'acik', acilis: '2026-12-24T08:00:00Z', guncelleme: '2026-12-24T08:00:00Z', kisiAd: 'ORN Operatör', kapatanKisiAd: null, surum: 1, toplamaId: null, toplamaNo: null, kalan: '40', arabadakiler: [], oneriler: [], neden: null, red: null, ...ek,
});
const araba = (satirId: number, benim: boolean) => ({ satirId, kisiId: benim ? 5 : 6, kisiAd: 'ORN Uzun Soyadlı Depocu', benim, miktar: '40', eklenme: '2026-12-24T09:00:00Z', konumKod: 'ORN-ZEMIN-1', partiId: 701, partiEtiketi: 'ORN-LT-000001' });
const ISTEKLER = [
  istek(1, 'ORN Yuvarlak çubuk Ø50', { miktar: '1250.500', kalan: '1250.500', oneriler: [
    { konumId: 3, konumKod: 'ORN-ZEMIN-1', partiId: 701, partiEtiketi: 'ORN-LT-000001 · ORN-L1 · döküm ORN-D1', miktar: '1250.500' }, { konumId: 4, konumKod: 'A-01', partiId: null, partiEtiketi: null, miktar: '4' },
  ] }),
  istek(2, 'ORN Flanş', { kalan: '0', arabadakiler: [araba(11, true), araba(12, false)] }),
  istek(3, 'ORN Pul', { neden: 'stok-yok' }),
  istek(4, 'ORN Somun', { toplamaId: 7, toplamaNo: 'ORN-TPL-7' }),
  istek(5, 'ORN Eldiven', { istasyonId: null, istasyonAd: null }),
];
const SEPET: SepetSatiri[] = [{ id: 21, malzemeId: 950, malzemeAd: 'ORN Uzun Adlı Paslanmaz Bağlantı Parçası', malzemeKod: 'ORN-950', kaynakKonumId: 3, kaynakKonumKod: 'ORN-ZEMIN-1', partiId: 701, partiEtiketi: 'ORN-LT-000001', miktar: '40', mevcut: '400', eklenme: '2026-12-24T09:00:00Z', istekId: 99 }];
const GELEN: Teslim = {
  id: 41, no: 'TS-000041', malzemeId: 960, malzemeAd: 'ORN Uzun Adlı Artan Yuvarlak Çubuk', miktar: '1250', partiId: null, statuId: null, kaynak: { konumId: 40, kod: 'IST-4', ad: 'ORN Torna', istasyonId: 4 }, hedef: { konumId: 5, kod: 'KABUL', ad: 'ORN Mal kabul', istasyonId: null },
  uretimEmriId: null, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'ORN Operatör', kapatanAd: null, aliciAd: null, gonderim: '2026-12-24T08:00:00Z', kapanis: null, surum: 1,
};

async function listeleriKur(page: Page): Promise<void> {
  await page.route('**/api/stok/goturulecekler', (r) => r.fulfill({ json: { istekler: ISTEKLER, yolda: 0, gizli: 0 } }));
  await page.route('**/api/stok/sepet', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { satirlar: SEPET } }) : r.abort()));
  await page.route('**/api/stok/teslim-kutusu', async (r) => { const c = await r.fetch(); await r.fulfill({ response: c, json: { ...(await c.json() as object), gelenler: [GELEN] } }); });
}
// Satırdaki düğme ya da bağın yazıya bindiği, yazının satırdan taştığı ya da malzeme adının okunmayacak kadar daraldığı yerler.
const bozukSatirlar = (page: Page) => page.locator('.tc-isim-satir, .tc-mty').filter({ visible: true }).evaluateAll((l) => l.flatMap((li) => {
  const ad = (li.textContent ?? '').trim().slice(0, 60), dis = li.getBoundingClientRect(), eylemler = [...li.querySelectorAll('button, a')].map((e) => e.getBoundingClientRect());
  const yuruyen = document.createTreeWalker(li, NodeFilter.SHOW_TEXT), sorun = new Set<string>();
  while (yuruyen.nextNode()) {
    const n = yuruyen.currentNode as Text;
    if (n.data.trim() === '' || !n.parentElement!.checkVisibility() || n.parentElement!.closest('button, a')) continue;
    const yazi = document.createRange(); yazi.selectNodeContents(n);
    for (const t of yazi.getClientRects()) {
      if (t.right > dis.right + 1) sorun.add(`${ad}: taşıyor`);
      if (eylemler.some((e) => Math.min(t.right, e.right) - Math.max(t.left, e.left) > 1 && Math.min(t.bottom, e.bottom) - Math.max(t.top, e.top) > 1)) sorun.add(`${ad}: düğme yazıya biniyor (${n.data.trim()})`);
    }
  }
  const y = li.querySelector('.tc-isim-ne')?.getBoundingClientRect(), baslik = li.querySelector('.tc-mty-ad');
  if (y && y.width < 120) sorun.add(`${ad}: yazıya ${String(Math.round(y.width))} kaldı`);
  if (baslik && baslik.scrollWidth > baslik.clientWidth + 1) sorun.add(`${ad}: ad kesiliyor`);
  if (eylemler.some((e) => e.right > dis.right + 1)) sorun.add(`${ad}: düğme taşıyor`);
  return [...sorun];
}));

for (const buyuk of [false, true]) {
  test(`Götürülecek ve Gelecek satırlarında yazı ve düğme ayrı durur${buyuk ? '; %130 yazıda da' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await listeleriKur(page);
    await ac('/stok');
    await page.getByRole('button', { name: /^Okut(,|$)/ }).filter({ visible: true }).first().click();
    const panel = page.getByRole('dialog');
    await expect(panel.getByRole('button', { name: /^Sepete al: ORN Yuvarlak/ })).toHaveCount(2);
    for (const ad of [/^Değiştir: ORN Flanş/, /^Ben götüreyim: ORN Flanş/, /^Teslim et: ORN Eldiven/]) await expect(panel.getByRole('button', { name: ad })).toHaveCount(1);
    expect(await bozukSatirlar(page)).toEqual([]);
    await panel.locator('summary').filter({ hasText: 'İsteği kapandı' }).click();
    await expect(panel.getByRole('button', { name: /^Sepetten çıkar/ })).toBeVisible();
    expect(await bozukSatirlar(page)).toEqual([]);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await panel.getByRole('button', { name: /^Gelecek/ }).click();
    await expect(panel.getByRole('button', { name: /^Teslim al: ORN Uzun/ })).toBeVisible();
    expect(await bozukSatirlar(page)).toEqual([]);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
}
