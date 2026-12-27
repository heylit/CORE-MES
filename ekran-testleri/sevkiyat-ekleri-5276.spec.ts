import { randomUUID } from 'node:crypto';
import { request, type APIRequestContext, type Page } from '@playwright/test';
import type { Arac as FiloAraci, AracGorevi, AraclarCevabi, AracGorevleriCevabi, GorevSevkiyatCevabi } from '#paylasilan/sozlesme/idari-isler.ts';
import type { Arac } from '#paylasilan/sozlesme/sevkiyat.ts';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 5276: planlama kayıtlı firmayı arayıp iş açar ve araca verir (gerçek sunucu); İdari İşler, sevkiyatta onaylı aracı göreve verirken uyarır.

test.describe('kayıtlı firmaya iş', () => {
  test.use({ hesap: 'ornek.planlama' });

  const yaz = async <T,>(k: APIRequestContext, yol: string, data: unknown): Promise<T> => {
    const c = await k.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
    expect(c.status(), `${yol}: ${await c.text()}`).toBe(200);
    return c.json() as Promise<T>;
  };
  // Tanımları nokta ve araç yazabilen kişi açar; her genişlik kendi adıyla çalışır. Araç işin sonunda pasif olur ki öteki sevkiyat testlerinin araç listesine girmesin.
  async function kur(yerli: boolean): Promise<{ firma: string; arac: string; kaldir: () => Promise<void> }> {
    const ek = randomUUID().slice(0, 8), firma = `ORN Kayıtlı Firma ${ek}`;
    const k = await request.newContext({ baseURL: ADRES, storageState: oturumDosyasi('ornek.yonetici') });
    const { firma: f } = await yaz<{ firma: { id: number } }>(k, '/musteri-tedarikci/firmalar/ekle', { ad: firma, tur: 'tedarikci' });
    if (yerli) await yaz(k, '/sevkiyat/noktalar/ekle', { ad: firma, tur: 'tedarikci', enlem: 39.97, boylam: 32.75, adres: null, durakSuresiDakika: 15, firmaId: f.id });
    const { arac } = await yaz<{ arac: Arac }>(k, '/sevkiyat/araclar/ekle', {
      ad: `ORN Araç ${ek}`, tur: 'kamyonet', plaka: null, kapasiteKilogram: 1500, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null,
    });
    return { firma, arac: arac.ad, kaldir: async () => { await yaz(k, `/sevkiyat/araclar/${String(arac.id)}/pasiflestir`, {}); await k.dispose(); } };
  }
  async function isAc(page: Page, firma: string, ne: string) {
    await page.getByRole('button', { name: 'Yeni iş', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Yeni iş' });
    await form.getByLabel(/: firma/).fill(firma);
    const secenek = form.getByRole('list', { name: 'Firmalar' }).getByRole('button', { name: new RegExp(firma) });
    await expect(secenek).toBeVisible();
    return { form, secenek, doldur: async () => {
      await secenek.click();
      await form.getByLabel(/^Ne \*/).fill(ne);
      expect(await kutusundanTasanlar(page, '[role="dialog"] form > *, [role="dialog"] .tc-fhucre, [role="dialog"] button'), 'formda taşan').toEqual([]);
      expect((await tasmaOlc(page)).belge, 'form açıkken yatay taşma').toBeLessThanOrEqual(0);
    } };
  }
  const satiri = (page: Page, ne: string) => page.getByRole('table', { name: 'Sevkiyat işleri' }).locator('tbody tr').filter({ hasText: ne }).first();

  test('planlama firmayı arar, iş firmanın yeriyle açılır ve hemen araca verilir', async ({ page, ag, ac }) => {
    const o = await kur(true), ne = `ORN çelik lama ${randomUUID().slice(0, 6)}`;
    try {
      await ac('/sevkiyat/tum-isler');
      const { form, secenek, doldur } = await isAc(page, o.firma, ne);
      await expect(secenek).not.toContainText('yeri kayıtlı değil');
      await doldur();
      await form.getByRole('button', { name: 'Kaydet ve araç seç' }).click();
      const ver = page.getByRole('dialog', { name: /işini araca ver$/ });
      await ver.getByRole('button', { name: new RegExp(o.arac) }).click();
      await expect(page.getByText(`1 iş ${o.arac} aracına verildi.`)).toBeVisible();
      await expect(ver).toHaveCount(0);
      await expect(satiri(page, ne)).toContainText(o.arac);
      expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
      expect(ag.hatalar).toEqual([]);
    } finally { await o.kaldir(); }
  });

  test('yeri kayıtlı olmayan firmanın işi açılır; araç adımı yerine nedeni yazar', async ({ page, ag, ac }) => {
    const o = await kur(false), ne = `ORN numune ${randomUUID().slice(0, 6)}`;
    try {
      await ac('/sevkiyat/tum-isler');
      const { form, secenek, doldur } = await isAc(page, o.firma, ne);
      await expect(secenek).toContainText('yeri kayıtlı değil');
      await doldur();
      await expect(form.getByRole('button', { name: /^Kaydet ve/ })).toHaveCount(0);
      await form.getByRole('button', { name: 'Kaydet', exact: true }).click();
      await expect(form).toHaveCount(0);
      await expect(page.getByText(/^Firmanın haritada yeri kayıtlı değil/)).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const satir = satiri(page, ne);
      await expect(satir).toContainText('Sevk noktası yok');
      await expect(satir.getByRole('button', { name: 'Araca ver', exact: true })).toHaveCount(0);
      expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
      expect(ag.hatalar).toEqual([]);
    } finally { await o.kaldir(); }
  });
});

test.describe('sevkiyattaki aracın göreve verilmesi', () => {
  test.use({ hesap: 'ornek.yonetici' });

  const PLAKA = '00 ORN 001';
  const arac: FiloAraci = {
    id: 41, plaka: PLAKA, tur: 'kamyonet', markaModel: 'ORN Uzun Marka ve Model Adı', sahiplik: 'sirket', durum: 'musait', km: 1000, sonrakiBakimKm: 1300, muayeneTarihi: null, sigortaTarihi: null, sevkiyatta: true,
    aciklama: null, uyarilar: [{ tur: 'bakim', gecti: false, kalanGun: null, kalanKm: 300 }], surum: 1,
  };
  const gorev = (id: number, varis: string, ek: Partial<AracGorevi>): AracGorevi => ({
    id, talepEdenKisiId: 4, talepEdenAd: 'ORN Personel', amac: 'ORN tedarikçi ziyareti', varis, tarih: '2099-03-02', donusTarihi: '2099-03-08', cikisSaati: null, donusSaati: null, aciklama: null, durum: 'bekliyor',
    talep: '2099-03-01T08:00:00+03:00', aracId: null, plaka: null, onaylayanAd: null, onay: null, redNedeni: null, cikisKm: null, cikis: null, donusKm: null, donus: null, kapanma: null, surum: 1, ...ek,
  });

  for (const yazi of [100, 130]) {
    test(`onay penceresi günleri yazar ve onaylatır, çıkış penceresi yazmaz; taşmaz (yazı %${String(yazi)})`, async ({ page, ac }) => {
      if (yazi === 130) await yazi130(page);
      let onayGovdesi: unknown = null;
      await page.route('**/api/idari-isler/araclar', (r) => r.fulfill({ json: { araclar: [arac] } satisfies AraclarCevabi }));
      await page.route('**/api/idari-isler/arac-gorevleri', (r) => r.fulfill({ json: {
        gorevler: [gorev(41, 'ORN Organize Sanayi', {}), gorev(42, 'ORN Fuar', { durum: 'onaylandi', aracId: 41, plaka: PLAKA, surum: 2 })],
      } satisfies AracGorevleriCevabi }));
      await page.route('**/api/idari-isler/arac-gorevleri/41/sevkiyat-gunleri?aracId=41', (r) => r.fulfill({ json: { gunler: ['2099-03-02', '2099-03-03', '2099-03-05', '2099-03-06'] } satisfies GorevSevkiyatCevabi }));
      await page.route('**/api/idari-isler/arac-gorevleri/41/onayla', (r) => { onayGovdesi = r.request().postDataJSON(); return r.fulfill({ json: { gorev: gorev(41, 'ORN Organize Sanayi', { durum: 'onaylandi', surum: 2 }) } }); });
      await ac('/idari-isler/arac-gorevleri');

      await page.getByRole('button', { name: 'Çıkış', exact: true }).click();
      const cikis = page.getByRole('dialog', { name: 'ORN Fuar' });
      await expect(cikis.getByRole('status')).toHaveCount(1);
      await expect(cikis.getByRole('status')).not.toContainText('sevkiyatta');
      await cikis.getByRole('button', { name: 'Vazgeç' }).click();

      await page.getByRole('button', { name: 'Onayla', exact: true }).click();
      const pencere = page.getByRole('dialog', { name: 'ORN Organize Sanayi' });
      await pencere.getByLabel('Verilecek araç').selectOption('41');
      const uyari = pencere.getByRole('status').filter({ hasText: 'sevkiyatta onaylı seferde' });
      await expect(uyari).toContainText(`${PLAKA}, 02.03.2099, 03.03.2099, 05.03.2099 ve 1 gün daha günü sevkiyatta onaylı seferde.`);
      await expect(pencere.getByRole('status')).toHaveCount(2);
      expect(await kutusundanTasanlar(page, '[role="dialog"] .tc-ii-uyari, [role="dialog"] .tc-ii-uyari > *, [role="dialog"] button'), 'kutusundan taşan').toEqual([]);
      expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
      await pencere.getByRole('button', { name: 'Onayla' }).click();
      await expect(page.getByText('Araç görevi onaylandı')).toBeVisible();
      expect(onayGovdesi).toEqual({ surum: 1, aracId: 41 });
    });
  }
});
