import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// Benzer parçadan ön rota (4405): ön rota tablosunun çubuğundaki "Benzer parçadan" penceresi şekli en çok benzeyen, rotası yürürlükte
// kartları listeler; "Operasyonları al" onayla tablodaki operasyonları değiştirir, süre gelmez, kaydetmeden hiçbir şey yazılmaz.
// Benzerlik geometri analizinden hesaplanır; örnek veride 3B analiz olmadığı için uç cevabı sahte (biçim benzer.test.ts'ten, veri ORN-).
// 360, 768 ve 1280'de pencere ve sayfa yana taşmaz.
test.use({ hesap: 'ornek.yonetici' });

interface Tip { id: number; kod: string; ad: string; grup: string }

async function kurulum(page: Page, ad: string): Promise<{ id: number; zincir: string }> {
  const s = await page.request.get(`${ADRES}/api/proses/on-rota-secenekleri`);
  expect(s.ok(), await s.text()).toBe(true);
  const tipler = ((await s.json()) as { operasyonTipleri: Tip[] }).operasyonTipleri;
  const tal = tipler.find((t) => t.grup === 'TAL');
  const kap = tipler.find((t) => t.grup === 'KAP');
  const kart = ((await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json()) as { satirlar: { no: number; kod: string }[] }).satirlar[0];
  test.skip(tal === undefined || kap === undefined || kart === undefined, 'örnek veride talaşlı/kaplama tipi ya da mamul kartı yok');
  const op = (opNo: number, tanim: string) => ({
    opNo, sinif: 'torna', operasyonTipiId: tal!.id, tanim, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null, takim: null,
    takimNotu: null, olcumAleti: null, ayarDk: 30, birimDk: 8,
  });
  const c = await page.request.post(`${ADRES}/api/proses/on-rotalar/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { tanim: ad, malzemeNo: kart!.no, hamMalzeme: null, hamOlcu: null, sartnameNotu: null, ustId: null, balonNo: null, miktar: null, teminTipi: 'uretim',
      sertifikalar: [], notlar: null, operasyonlar: [op(10, 'ORN eski torna')] },
  });
  expect(c.ok(), await c.text()).toBe(true);
  const { id } = (await c.json()) as { id: number };
  const tip = (t: Tip, aktif = true) => ({ id: t.id, kod: t.kod, ad: t.ad, grup: t.grup, aktif });
  const bop = (opNo: number, t: Tip, tanim: string, disarida: boolean, ek: object = {}) => ({
    opNo, operasyonTipi: tip(t), tanim, disarida, istasyonId: null, makineIdleri: [], dusenMakine: 0, olculenBirimDk: null, ...ek,
  });
  const aday = (n: number, benzerlik: number, ek: object = {}) => ({
    malzeme: { id: 900_000 + n, kod: `ORN-BNZ-${String(n)}`, ad: `ORN benzer parça ${String(n)}` }, benzerlik, ayniModel: false, kaba: false,
    nedenler: ['ölçü farkı %8', '2 delik (aynı)'], olcu: { aMm: 118, bMm: 42, cMm: 42, donel: true }, rota: { harf: 'C', adimSayisi: 3 }, olculenBirimDk: 14.6,
    operasyonlar: [
      bop(10, tal!, 'ORN ön torna', false, { olculenBirimDk: 6.2, dusenMakine: 1 }), bop(20, tal!, 'ORN bitiş torna', false, { olculenBirimDk: 4.8 }),
      bop(30, kap!, 'ORN eloksal', true),
    ],
    ...ek,
  });
  await page.route('**/api/proses/benzer-parcalar*', (r) => r.fulfill({ json: {
    durum: 'tamam', rotaGorunur: true, kaynak: { malzeme: { id: kart!.no, kod: kart!.kod, ad: null }, olcu: { aMm: 120, bMm: 42, cMm: 42, donel: true } },
    adaylar: [aday(1, 1, { ayniModel: true, nedenler: ['aynı 3B model dosyası'] }), aday(2, 0.83), aday(3, 0.64, { kaba: true, olculenBirimDk: null })],
  } }));
  return { id, zincir: `10 ${tal!.kod} · 20 ${tal!.kod} · 30 ${kap!.kod}` };
}

test('benzer parçadan: liste okunur, onayla operasyonlar değişir, kaydetmeden yazma yok; pencere ve sayfa taşmaz', async ({ page, ag, ac }, bilgi) => {
  const { id, zincir } = await kurulum(page, `ORN-Benzer ${bilgi.project.name} ${randomUUID().slice(0, 6)}`);
  const yazmalar: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/proses/')) yazmalar.push(r.url()); });
  await ac(`/proses/on-rota?id=${String(id)}`);
  const bolum = page.getByRole('region', { name: /operasyonlar ve maddeler$/ });
  await expect(bolum.getByRole('table', { name: 'Operasyonlar ve maddeler' })).toBeVisible();
  await bolum.getByRole('button', { name: 'Benzer parçadan' }).click();

  const p = page.getByRole('dialog', { name: /^Benzer parçalar · / });
  await expect(p.getByText('ORN-BNZ-1', { exact: true })).toBeVisible();
  await expect(p.getByText('Aynı model')).toBeVisible();
  await expect(p.getByText('Kaba')).toBeVisible();
  await expect(p.getByText(zincir).first()).toBeVisible();
  await expect(p.getByText('1 pasif makine alınmaz').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'pencere açıkken yatay taşma').toBeLessThanOrEqual(0);
  const pk = await p.boundingBox();
  const vp = page.viewportSize();
  expect((pk?.x ?? 0) + (pk?.width ?? 0), 'pencere ekrana sığar').toBeLessThanOrEqual((vp?.width ?? 0) + 0.5);
  await page.screenshot({ path: bilgi.outputPath('benzer-pencere.png') });

  await p.getByRole('button', { name: 'ORN-BNZ-2 operasyonlarını al' }).click();
  const onay = page.getByRole('dialog', { name: 'Operasyonlar değişsin mi?' });
  await expect(onay.getByText(/Mevcut 1 operasyon, ORN-BNZ-2 rotasının 3 adımıyla değişir/)).toBeVisible();
  await onay.getByRole('button', { name: 'Değiştir' }).click();
  await expect(p).toHaveCount(0);

  await expect(bolum.getByRole('button', { name: /^OP 30 No:/ })).toBeVisible();
  await expect(bolum.getByRole('button', { name: 'OP 20 Tanım / açıklama: ORN bitiş torna, değişti' }), 'alınan tanım değişti işaretli').toBeVisible();
  await expect(bolum.getByText('ORN eski torna')).toHaveCount(0);
  await expect(bolum.getByRole('button', { name: /^Kaydet \(\d+ değişiklik\)$/ })).toBeVisible();
  expect(yazmalar, 'kaydetmeden yazma isteği yok').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('benzer-alindi.png') });
  expect(ag.hatalar).toEqual([]);
});
