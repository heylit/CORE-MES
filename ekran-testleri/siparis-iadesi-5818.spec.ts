import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { SiparisIadeleriCevabi } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test } from './ortak.ts';

// 5818 (T8): dönen parçanın kararı gerçek sunucuyla; sevk ve iade uçlarla hazırlanır, karar ekrandan verilir, yenisi sevk ekranında listelenir.
test.use({ hesap: 'ornek.yonetici' });
// saat-serbest: sipariş tarihi sunucunun bugününe bağlı aralıkta olmalı.
const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
type Yaz = <T>(yol: string, data?: Record<string, unknown>) => Promise<T>;

// 12'lik "Stoktan" sipariş: 7 gitti, 2 döndü.
async function iadeliSiparis(page: Page): Promise<{ id: number; no: string; satirId: number; yaz: Yaz }> {
  const yaz: Yaz = async <T,>(yol: string, data: Record<string, unknown> = {}) => {
    const c = await page.request.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
    expect(c.status(), `${yol} ${await c.text()}`).toBe(200);
    return await c.json() as T;
  };
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  const kart = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar[0];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  await yaz('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: kart!.no, miktar: '20' }] });
  const s = await yaz<{ id: number; no: string; surum: number; satirlar: { id: number }[] }>('/siparisler/ekle', {
    firmaId: firma!.id, musteriSiparisNo: null, siparisTarihi: gun(0), termin: gun(30), kdvOrani: '20', odemeKosulu: null, aciklama: null,
    satirlar: [{ malzemeNo: kart!.no, miktar: '12', birimFiyat: '10', termin: null, aciklama: null, karsilama: 'stok' }],
  });
  await yaz(`/siparisler/${String(s.id)}/onayla`, { surum: s.surum });
  const satirId = s.satirlar[0]!.id;
  const { kalemIdleri } = await yaz<{ kalemIdleri: number[] }>('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`siparis:${String(satirId)}`], tasima: 'firma' });
  const { hareketIdler } = await yaz<{ hareketIdler: number[] }>(`/stok/depo-sevk/${String(kalemIdleri[0])}/cikis`, { adet: 7 });
  await yaz('/stok/mal-kabul', { tur: 'iade', irsaliyeNo: 'ORN-IRS-5818', musteriFirmaId: firma!.id, satirlar: [{ malzemeId: kart!.no, miktar: '2', iade: { neden: 'hatali', sevkHareketId: hareketIdler[0] } }] });
  return { id: s.id, no: s.no, satirId, yaz };
}

test('5818: iade siparişte karar bekler; "Bir kısmı" bölünür, rozet ve kalan değişir; taşma yok', async ({ page, ac }) => {
  const s = await iadeliSiparis(page);
  await ac(`/siparisler/${String(s.id)}`);
  const kalemler = page.getByRole('table', { name: 'Sipariş kalemleri' });
  await expect(kalemler.getByText('2 iade karar bekliyor')).toBeVisible({ timeout: 15_000 });
  const donenler = page.getByRole('table', { name: 'Müşteriden dönenler' });
  await expect(donenler.getByText('Karar bekliyor')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await donenler.getByRole('button', { name: /karar ver$/ }).click();
  const pencere = page.getByRole('dialog', { name: /Dönenin yenisi gönderilecek mi/ });
  await pencere.getByRole('radio', { name: 'Bir kısmı' }).check({ force: true });
  await pencere.getByLabel(/^Yenisi gönderilecek/).fill('1');
  await pencere.getByLabel(/^Gönderilmeme nedeni/).selectOption('tutar_dusulecek');
  await expect(pencere.getByText("İade faturası Logo'da kesilir.")).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-ozf-parcali, .tc-ozf-parcali label')).toEqual([]);
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere).toHaveCount(0);
  await expect(donenler.getByText('Gönderilecek: 1 adet')).toBeVisible();
  await expect(kalemler.getByText('İade yerine 1 bekliyor')).toBeVisible();
  const { kalemler: sonra } = await (await page.request.get(`${ADRES}/api/siparisler/${String(s.id)}/iadeler`)).json() as SiparisIadeleriCevabi;
  expect(sonra.map((k) => [k.giden, k.kalan, k.gonderilecek])).toEqual([[7, 6, 1]]);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);

  await ac('/siparisler');
  await page.getByRole('searchbox').first().fill(s.no);
  await expect(page.getByText('İade yerine 1 bekliyor').first()).toBeVisible({ timeout: 15_000 });
});
