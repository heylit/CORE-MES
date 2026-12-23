import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Kart 3598, 4871: Son basılanlar'da "Yeniden bas" ve "Çıkmadı". Satırları test kendisi üretir (Çıkmadı bir baskıda yalnız bir kez işaretlenir;
// genişlik projeleri paylaşılan veritabanında art arda koşar). Tarayıcıdan yazdırma ucu yazıcı istemez: sunucu yalnız defteri yazar.
const konumlar = async (page: Page): Promise<{ id: number; kod: string }[]> => {
  const cevap = await page.request.get(`${ADRES}/api/stok/konumlar?sayfa=1&sayfaBoyu=1`);
  return ((await cevap.json()) as { satirlar: { id: number; kod: string }[] }).satirlar;
};
async function yazdir(page: Page, govde: object): Promise<number> {
  const c = await page.request.post(`${ADRES}/api/etiket-merkezi/sablonlar/konum-50x25/yazdir`, { headers: { 'istek-kimligi': randomUUID() }, data: govde });
  expect(c.ok(), await c.text()).toBe(true);
  return ((await c.json()) as { baskiId: number }).baskiId;
}

test('Son basılanlar: Çıkmadı işaretlenir; Yeniden bas tek dokunuşla aynı kaydı ve adedi basar; yatay taşma yok', async ({ page, ag, ac }) => {
  const [konum] = await konumlar(page);
  test.skip(konum === undefined, 'örnek veride konum yok');
  const baskiId = await yazdir(page, { adet: 2, kayit: { tur: 'konum', idler: [konum!.id] } });
  await page.addInitScript(() => {
    window.print = () => { window.dispatchEvent(new Event('afterprint')); };
    const y = { yaziciId: null, yaziciAd: 'Bu bilgisayar', baglanti: 'tarayici' };
    localStorage.setItem('coremes.etiket-merkezi.olcu-yazicisi', JSON.stringify({ yazicilar: { '100x100': y, '100x50': y, '50x25': y }, turOlcusu: { konum: '50x25' }, gecis: [] }));
  });
  await ac('/etiket-merkezi?liste=basilan');
  // Son basılan en üsttedir.
  const satir = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `${konum!.kod} etiketini göster` }) }).first();
  await expect(satir).toBeVisible();
  await satir.getByRole('button', { name: `${konum!.kod} çıkmadı` }).click();
  await expect(page.getByText(/Çıkmadı olarak yazıldı/).first()).toBeVisible();
  await expect(satir.getByRole('button', { name: `${konum!.kod} çıkmadı` })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('gecmis-cikmadi.png') });

  const yaz = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/yazdir'));
  await satir.getByRole('button', { name: `${konum!.kod} yeniden bas` }).click();
  const istek = (await yaz).postDataJSON() as { adet: number; kayit: { tur: string; idler: number[] } };
  expect(istek.adet).toBe(2);
  expect(istek.kayit).toMatchObject({ tur: 'konum', idler: [konum!.id] });
  await expect(page.getByText(/Yazdırma penceresi açıldı/)).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar.filter((y) => y.includes('etiket-merkezi'))).toEqual([`POST /api/etiket-merkezi/baskilar/${String(baskiId)}/cikmadi`, 'POST /api/etiket-merkezi/sablonlar/konum-50x25/yazdir']);
});
