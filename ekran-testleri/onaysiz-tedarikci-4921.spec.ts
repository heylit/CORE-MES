import { randomUUID } from 'node:crypto';
import { request, type APIRequestContext, type Page } from '@playwright/test';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4921 (4872 madde 17 a): gerçek sunucuyla değerlendirmesi olmayan tedarikçiye sipariş: pencere uyarır, gerekçesiz göndermez, gerekçeyle
// verir; siparişin sayfası durumu, gerekçeyi, yazanı ve zamanı gösterir. Onaya düşen siparişte onaylayan gerekçeyi görür.
test.use({ hesap: 'ornek.satinalma' });

const gun = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); // saat-serbest: sipariş ve teklif tarihi yalnız "bugün"dür, beklenen sayılar tarihten bağımsız
const yaz = async <T>(k: APIRequestContext, yol: string, data: unknown): Promise<T> => {
  const c = await k.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
  expect(c.status(), `${yol}: ${await c.text()}`).toBe(200);
  return c.json() as Promise<T>;
};
// Örnek veride satın alma tedarikçisi yok; her test kendi firmasını kendine özel adla açar: testler aynı anda koşar, aynı adı ikinci açan
// "Bu adla kayıtlı firma var" diye reddedilir.
async function tedarikci(sa: APIRequestContext): Promise<{ firmaId: number; ad: string }> {
  const ad = `ORN Deneme Tedarik ${randomUUID().slice(0, 8)}`;
  const yonetici = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.yonetici') });
  try {
    const { firma } = await yaz<{ firma: { id: number } }>(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' });
    await yaz(sa, '/satin-alma-tedarikcileri/kaydet', { firmaId: firma.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
    return { firmaId: firma.id, ad };
  } finally { await yonetici.dispose(); }
}
const govde = (t: Talep) => { const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t; return g; };


// Fiyatı onaylanmış, siparişi verilmemiş talep: tek teklif, 100 birim, 38 TL.
async function onayliTalep(sa: APIRequestContext): Promise<{ id: string; no: string; firma: string }> {
  const mudur = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.mudur') });
  try {
    const { malzemeler } = await (await sa.get('/api/satin-alma-malzeme-secenekleri?tur=malzeme')).json() as { malzemeler: { no: number }[] };
    const { id } = await yaz<{ id: string }>(sa, '/satin-alma-talepleri/hizli-ac', {
      id: randomUUID(), tur: 'malzeme', kategori: 'Sarf', aciklama: 'ORN deneme', uretimEmriId: null, kalemler: [{ malzemeNo: malzemeler[0]!.no, ad: '', birim: '', miktar: '100', aciklama: '' }],
    });
    const oku = async (): Promise<{ t: Talep; a: AcilisCevabi }> => {
      const a = await (await sa.get('/api/satin-alma-acilis')).json() as AcilisCevabi;
      return { t: a.talepler.find((x) => x.id === id)!, a };
    };
    await yaz(mudur, `/satin-alma-talepleri/${id}/talep-onayi`, { sonuc: 'onay', asama: 'onay', notlar: 'ORN planlama izinde', surum: (await oku()).t.surum });
    const { t, a } = await oku();
    const f = await tedarikci(sa);
    const teklif = {
      id: randomUUID(), firmaId: f.firmaId, tedarikciAdi: f.ad, teklifTarihi: gun(0), gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0',
      teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0,
      fiyatlar: [{ kalemId: t.kalemler[0]!.id, birimFiyat: '38' }],
    };
    const deg = await yaz<Talep>(sa, `/satin-alma-talepleri/${id}/kaydet`, { ...govde(t), durum: 'degerlendirme', teklifler: [teklif] });
    const onayda = await yaz<Talep>(sa, `/satin-alma-talepleri/${id}/kaydet`, { ...govde(deg), durum: 'onayda',
      karar: { mod: 'tek', teklifId: teklif.id, bolunme: [], gerekce: 'ORN gerekçe', kararVerenKisiId: a.kullanici.id, kararTarihi: gun(0), ogrenilenler: '', sabitKurlar: [], siparisler: [] } });
    await yaz<Talep>(mudur, `/satin-alma-talepleri/${id}/kaydet`, { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] });
    return { id, no: t.no, firma: f.ad };
  } finally { await mudur.dispose(); }
}
const penceresi = (page: Page, no: string) => page.getByRole('dialog', { name: `Satın alma siparişi · ${no}` });

test('değerlendirmesi olmayan tedarikçiye sipariş uyarıyla ve gerekçeyle verilir; kayıt siparişin sayfasında görünür', async ({ page, ac }) => {
  test.setTimeout(120_000);
  const { id, no, firma } = await onayliTalep(page.request);
  await ac(`/satin-alma/siparisler?talep=${id}&bolum=order`);
  const p = penceresi(page, no);
  await expect(p.getByRole('note')).toHaveText('Bu tedarikçinin değerlendirmesi yok. Sipariş verilir, gerekçesi kaydedilir.', { timeout: 20_000 });
  await expect(p.getByText('Değerlendirme yok', { exact: true })).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await p.getByRole('button', { name: 'Siparişi ver', exact: true }).click();
  await expect(p.getByRole('alert').getByText(`${firma}: onaylı olmayan tedarikçiye sipariş gerekçesini yazın.`)).toBeVisible();
  await expect(p.getByLabel(/^Bu tedarikçiye sipariş gerekçesi/)).toBeFocused();
  await p.getByLabel(/^Bu tedarikçiye sipariş gerekçesi/).fill('ORN tek kaynak');
  await p.getByRole('button', { name: 'Siparişi ver', exact: true }).click();
  await p.getByRole('button', { name: 'Siparişe git', exact: true }).click();
  const kayit = page.locator('.sa-sp-onaysiz');
  await expect(kayit).toContainText('Değerlendirme yok');
  await expect(kayit).toContainText('ORN tek kaynak');
  const t = ((await (await page.request.get('/api/satin-alma-acilis')).json()) as AcilisCevabi).talepler.find((x) => x.id === id)!;
  const o = t.karar!.siparisler[0]!.onaysizTedarikci!;
  expect([t.durum, o.durum, o.gerekce]).toEqual(['siparis_verildi', null, 'ORN tek kaynak']);
  await expect(kayit).toContainText(o.kisiAdi!);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});

test('onaya düşen siparişte onaylayan, tedarikçinin gerekçesini onay penceresinde görür', async ({ page, ac }) => {
  test.setTimeout(120_000);
  const { id, no, firma } = await onayliTalep(page.request);
  await ac(`/satin-alma/siparisler?talep=${id}&bolum=order`);
  const p = penceresi(page, no);
  await p.getByLabel(/^Bu tedarikçiye sipariş gerekçesi/).fill('ORN tek kaynak', { timeout: 20_000 });
  await p.getByLabel(/birim fiyatı \(TRY\)$/).fill('45');
  await p.getByLabel(/^Gerekçe/).fill('ORN zam');
  await p.getByRole('button', { name: 'Onaya gönder', exact: true }).click();
  await expect(p.getByText('Onaya gönderildi', { exact: true })).toBeVisible();
  const mudur = await page.context().browser()!.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.mudur'), viewport: page.viewportSize() });
  try {
    const m = await mudur.newPage();
    await m.goto('/satin-alma/onaylar');
    await m.getByRole('button', { name: `Onayla: ${no}`, exact: true }).click({ timeout: 20_000 });
    const ozet = m.getByRole('dialog').locator('.sa-fiyat-ozeti');
    await expect(ozet).toContainText('Onaylı olmayan tedarikçi');
    await expect(ozet).toContainText(`${firma}: ORN tek kaynak`);
    expect((await tasmaOlc(m)).belge).toBeLessThanOrEqual(0);
    await m.getByRole('dialog').getByRole('button', { name: 'Onayla', exact: true }).click();
    await expect(m.getByRole('dialog')).toBeHidden({ timeout: 15_000 });
  } finally { await mudur.close(); }
  const t = ((await (await page.request.get('/api/satin-alma-acilis')).json()) as AcilisCevabi).talepler.find((x) => x.id === id)!;
  const a = ((await (await page.request.get('/api/satin-alma-acilis')).json()) as AcilisCevabi).kullanici.ad;
  expect([t.durum, t.karar!.siparisler[0]!.onaysizTedarikci?.gerekce, t.karar!.siparisler[0]!.onaysizTedarikci?.kisiAdi]).toEqual(['siparis_verildi', 'ORN tek kaynak', a]);
});
