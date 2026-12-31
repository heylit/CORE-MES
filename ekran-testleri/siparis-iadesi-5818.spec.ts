import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { ElleHareketSecenekleri } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { SiparisAcilisiCevabi } from '#paylasilan/sozlesme/siparis-acilisi.ts';
import type { SiparisIadeleriCevabi } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test } from './ortak.ts';

// 5818 (T8): dönen parçanın kararı gerçek sunucuyla; sevk ve iade uçlarla hazırlanır, karar ekrandan verilir, yenisi sevk ekranında listelenir.
test.use({ hesap: 'ornek.yonetici' });
// saat-serbest: sipariş tarihi sunucunun bugününe bağlı aralıkta olmalı.
const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
type Yaz = <T>(yol: string, data?: Record<string, unknown>) => Promise<T>;

interface Iadeli { id: number; no: string; satirId: number; yaz: Yaz }
interface Kayit { id: number; no: string; surum: number; satirlar: { id: number; malzemeNo: number }[] }
const yazar = (page: Page): Yaz => async <T,>(yol: string, data: Record<string, unknown> = {}) => {
  const c = await page.request.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
  expect(c.status(), `${yol} ${await c.text()}`).toBe(200);
  return await c.json() as T;
};
const oku = async <T,>(page: Page, yol: string): Promise<T> => await (await page.request.get(`${ADRES}/api${yol}`)).json() as T;
const musteriId = async (page: Page): Promise<number | undefined> => (await oku<{ firmalar: { id: number; tur: string }[] }>(page, '/musteri-tedarikci/firmalar/secim')).firmalar.find((f) => f.tur !== 'tedarikci')?.id;
const kartlar = async (page: Page): Promise<number[]> => (await oku<{ satirlar: { no: number }[] }>(page, '/siparisler/malzeme-secenekleri')).satirlar.map((k) => k.no);
const siparisEkle = (yaz: Yaz, firmaId: number, malzemeler: readonly number[], karsilama: 'stok' | 'uret') => yaz<Kayit>('/siparisler/ekle', {
  firmaId, musteriSiparisNo: null, siparisTarihi: gun(0), termin: gun(30), kdvOrani: '20', odemeKosulu: null, aciklama: null,
  satirlar: malzemeler.map((malzemeNo) => ({ malzemeNo, miktar: '12', birimFiyat: '10', termin: null, aciklama: null, karsilama })),
});
// 7 adedi gönderilir, 2'si döner.
async function gonderVeIadeAl(yaz: Yaz, firmaId: number, malzemeNo: number, anahtar: string, ek: Record<string, unknown> = {}): Promise<void> {
  const { kalemIdleri } = await yaz<{ kalemIdleri: number[] }>('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima: 'firma', ...ek });
  const { hareketIdler } = await yaz<{ hareketIdler: number[] }>(`/stok/depo-sevk/${String(kalemIdleri[0])}/cikis`, { adet: 7 });
  await yaz('/stok/mal-kabul', { tur: 'iade', irsaliyeNo: 'ORN-IRS-5818', musteriFirmaId: firmaId, satirlar: [{ malzemeId: malzemeNo, miktar: '2', iade: { neden: 'hatali', sevkHareketId: hareketIdler[0] } }] });
}

// 12'lik "Stoktan" sipariş: 7 gitti, 2 döndü.
async function iadeliSiparis(page: Page): Promise<Iadeli> {
  const yaz = yazar(page);
  const [firma, [kart]] = [await musteriId(page), await kartlar(page)];
  test.skip(firma === undefined || kart === undefined, 'örnek veride müşteri firması ya da satılan kart yok');
  await yaz('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: kart!, miktar: '20' }] });
  const s = await siparisEkle(yaz, firma!, [kart!], 'stok');
  await yaz(`/siparisler/${String(s.id)}/onayla`, { surum: s.surum });
  await gonderVeIadeAl(yaz, firma!, kart!, `siparis:${String(s.satirlar[0]!.id)}`);
  return { id: s.id, no: s.no, satirId: s.satirlar[0]!.id, yaz };
}
// Emrin adımlarına sırayla, giren adet kadar sağlam üretim girilir.
async function uretiminiGir(page: Page, yaz: Yaz, emir: number): Promise<void> {
  const secenekler = () => oku<ElleHareketSecenekleri>(page, '/adimli-emirler/elle-hareket/secenekler');
  for (const { id } of (await secenekler()).emirler.find((e) => e.id === emir)!.adimlar) {
    const { emirler, operatorler } = await secenekler();
    const adim = emirler.find((e) => e.id === emir)!.adimlar.find((a) => a.id === id)!;
    await yaz(`/adimli-emirler/${String(emir)}/elle-hareket`, {
      isEmriId: id, baslangic: null, bitis: null, saglam: adim.giren, hurda: 0, hurdaNedeniId: null,
      operatorId: adim.operatorIdleri[0] ?? operatorler[0]!.id, makineId: adim.makineId ?? adim.makineler[0]?.id ?? null, not: null, engelOnayi: true,
    });
  }
}
// 12'lik üretilen sipariş: emri plana alındı, ürününden 7 gitti, 2 döndü. Rotası olan ürün taslak siparişin açılış önizlemesinden seçilir.
async function uretilenIadeliSiparis(page: Page): Promise<Iadeli> {
  const yaz = yazar(page);
  const [firma, secenekler] = [await musteriId(page), (await kartlar(page)).slice(0, 30)];
  test.skip(firma === undefined || secenekler.length === 0, 'örnek veride müşteri firması ya da satılan kart yok');
  const acilis = (id: number) => oku<SiparisAcilisiCevabi>(page, `/uretim-emirleri/siparis-acilisi/${String(id)}`);
  const aday = (await acilis((await siparisEkle(yaz, firma!, secenekler, 'uret')).id)).satirlar.find((k) => k.rota !== null && k.atlama === null);
  test.skip(aday === undefined, 'örnek veride rotası olan üretilen ürün yok');
  const m = aday!.malzemeNo;
  await yaz('/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: m, miktar: '20' }] });
  const s = await siparisEkle(yaz, firma!, [m], 'uret');
  await yaz(`/siparisler/${String(s.id)}/onayla`, { surum: s.surum });
  const emir = (await acilis(s.id)).satirlar[0]!.emir!.id;
  const { emir: { surum } } = await oku<{ emir: { surum: number } }>(page, `/adimli-emirler/${String(emir)}`);
  await yaz(`/adimli-emirler/${String(emir)}/plana-al`, { surum });
  await uretiminiGir(page, yaz, emir);
  await gonderVeIadeAl(yaz, firma!, m, `urun:${String(emir)}`);
  return { id: s.id, no: s.no, satirId: s.satirlar[0]!.id, yaz };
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

test('5818: üretilen kalemde kutuyla yerine taslak emir açılır, numarası kararın altında yazar; taşma yok', async ({ page, ac }) => {
  const s = await uretilenIadeliSiparis(page);
  await ac(`/siparisler/${String(s.id)}`);
  const donenler = page.getByRole('table', { name: 'Müşteriden dönenler' });
  await expect(donenler.getByText('Karar bekliyor')).toBeVisible({ timeout: 15_000 });
  await donenler.getByRole('button', { name: /karar ver$/ }).click();
  const pencere = page.getByRole('dialog', { name: /Dönenin yenisi gönderilecek mi/ });
  await pencere.getByRole('radio', { name: 'Gönderilecek' }).check({ force: true });
  await expect(pencere.getByText(/^Depoda serbest/)).toBeVisible();
  const kutu = pencere.getByRole('checkbox', { name: /^2 .* için taslak üretim emri aç$/ });
  await expect(kutu).not.toBeChecked();
  await kutu.check();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await pencere.getByRole('button', { name: 'Kaydet' }).click();
  await expect(pencere).toHaveCount(0);
  const { kalemler: [kalem] } = await oku<SiparisIadeleriCevabi>(page, `/siparisler/${String(s.id)}/iadeler`);
  expect(kalem!.uretim!.emirler.map((e) => [e.adet, e.durum])).toEqual([[2, 'taslak']]);
  const emir = donenler.getByRole('link', { name: kalem!.uretim!.emirler[0]!.no });
  await expect(emir).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await emir.click();
  await page.getByRole('tab', { name: 'Bilgi' }).click();
  await expect(page.getByText(`${s.no} kalem 1 iadesinin yerine`).first()).toBeVisible({ timeout: 15_000 });
});
