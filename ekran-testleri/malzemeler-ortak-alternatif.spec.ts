import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4089 a (elle bağlama): ortak alternatif kartları sekmesi ve malzeme kartındaki bağlı alternatif kartı; üç genişlikte tam işlevli,
// yatay taşma yok. Ortak kart ve bağ API ile açılır (ORN- örnek veri); ekranın kendisi düğmelerle gezilir.
interface KatalogSatiri { no: number; surum: number; kimlik: string; kayit: { tur?: string; form?: string; dims?: Record<string, unknown> } | null }

async function ortakKartAc(page: Page): Promise<{ ad: string; kart: KatalogSatiri }> {
  const liste = await (await page.request.get(`${ADRES}/api/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500`)).json() as { satirlar: KatalogSatiri[] };
  const kart = liste.satirlar.find((k) => k.kayit?.tur === 'hammadde' && typeof k.kayit.dims?.['d'] !== 'undefined');
  test.skip(kart === undefined, 'örnek veride çaplı hammadde kartı yok');
  const ad = `ORN Ortak ${randomUUID().slice(0, 6)}`;
  const k = await page.request.post(`${ADRES}/api/malzeme-alternatifleri/ortak-kartlar/kaydet`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: {
      ad, tur: 'ust', kullanimYerleri: ['talep', 'satin_alma', 'uretim'], notu: null, genisOnay: true,
      nitelikler: [{ nitelik: 'form', kip: 'birebir', degerler: null, alt: null, ust: null }, { nitelik: 'd', kip: 'pay', degerler: null, alt: null, ust: null, payAlt: 0, payUst: 2 }],
    },
  });
  expect(k.status(), await k.text()).toBe(200);
  const { id } = await k.json() as { id: number };
  const b = await page.request.post(`${ADRES}/api/malzeme-alternatifleri/ortak-kartlar/${String(id)}/bagla`, {
    headers: { 'istek-kimligi': randomUUID() }, data: { surum: 1, hedefler: [{ no: kart!.no, surum: kart!.surum }], genisOnay: true },
  });
  expect(b.status(), await b.text()).toBe(200);
  return { ad, kart: kart! };
}

test.describe('4089 ortak alternatif kartı', () => {
  test('Ortak kartlar sekmesi listeler, Düzenle sihirbazı ve Bağla penceresi açılır; sayfa yatay taşmaz', async ({ page, ac, ag }, bilgi) => {
    await ac('/malzemeler');
    const { ad } = await ortakKartAc(page);
    ag.sifirla();
    await ac('/malzemeler/alternatifler');
    // 4629: eski sekmeler Genel kurallar altında.
    await page.getByRole('tab', { name: /Genel kurallar/ }).click();
    await page.getByRole('tab', { name: /Ortak kartlar/ }).click();
    const bolum = page.getByRole('region', { name: 'Ortak kartlar' });
    await expect(bolum.getByText(ad).first()).toBeVisible();
    await expect(bolum.getByText('1 malzeme').first()).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4089-ortak-liste.png'), fullPage: true });
    // 4280 D6b: Düzenle alternatifle aynı sihirbazı Özet adımında açar; bağlı malzeme listesi orada.
    await bolum.getByRole('button', { name: `${ad} düzenle` }).click();
    await expect(page.getByRole('heading', { name: 'Özet ve kayıt' })).toBeVisible();
    await expect(page.getByText('Kaydedince bağlı 1 malzemenin alternatif kartı aynı anda değişir.')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.screenshot({ path: bilgi.outputPath('4089-ortak-duzenle.png'), fullPage: true });
    expect(ag.yazmalar, 'sihirbaz açılıp kapanınca yazma yok').toEqual([]);
    await ac('/malzemeler/alternatifler?gorunum=ortak');
    await bolum.getByRole('button', { name: `${ad} malzemelere bağla` }).click();
    await expect(page.getByRole('dialog', { name: `${ad}: malzemelere bağla` })).toBeVisible();
    await page.screenshot({ path: bilgi.outputPath('4089-ortak-bagla.png') });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });

  test('malzeme kartında bağlı kart ortak kartın adını taşır; Düzenle yerine Ayır var', async ({ page, ac, ag }, bilgi) => {
    await ac('/malzemeler');
    const { ad, kart } = await ortakKartAc(page);
    await ac(`/malzemeler/kart/${kart.kimlik}?sekme=alternatifler`);
    const alt = page.getByRole('region', { name: 'Alternatifler tablosu' });
    await alt.scrollIntoViewIfNeeded().catch(() => undefined);
    await expect(alt.getByText(`Ortak kart: ${ad}`)).toBeVisible();
    await expect(alt.getByRole('button', { name: `${ad} ortak karttan ayır` })).toBeVisible();
    await expect(alt.getByRole('button', { name: `${ad} düzenle` })).toHaveCount(0);
    await page.screenshot({ path: bilgi.outputPath('4089-kart-bagli.png') });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});
