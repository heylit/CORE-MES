import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { sahteSatinAlmaSiparisiKur } from './sahte-satin-alma-siparisi.ts';
import type { SahteSatinAlma } from './sahte-satin-alma-siparisi.ts';
import {
  SATIN_ALMA_OKUMA_AYARI, SIPARIS_ONAY_AYARI, satinAlmaBasliklariniAyikla, satinAlmaDurumuYaz, satinAlmaGecmisi, satinAlmaGecmisiniAyikla, satinAlmaListesi,
} from './satin-alma-siparisi.ts';

// 4172-5: satın alma siparişi köprü işlevleri; her okuma ve yazma kendi anahtarıyla (varsayılan kapalı). Ağ yalnız 127.0.0.1'deki sahte köprü.

const BASLIK = { logicalRef: 701, number: 'SAS-ORN-1', date: '2026-11-02', arpCode: 'ORN-C-2001', status: 1, cancelled: false, currencyType: 0, grossTotal: 1200, netTotal: 1000 };

describe('4172-5 satın alma siparişi: ayıklama', () => {
  test('başlık ve geçmiş: kayıt numarası ya da durum yoksa okunmadı sayılır; tutarsız alan null kalır', () => {
    assert.equal(satinAlmaBasliklariniAyikla({ data: [{ ...BASLIK, status: undefined }] }), null);
    const r = satinAlmaBasliklariniAyikla({ data: [{ ...BASLIK, grossTotal: 'yok' }], next: 701 });
    assert.equal(r?.basliklar[0]?.brut, null, 'tutar uydurulmaz');
    assert.equal(r?.sonraki, 701);
    assert.equal(satinAlmaGecmisiniAyikla({ data: [] }), null, 'geçmiş dizi olmalı');
    assert.equal(satinAlmaGecmisiniAyikla([{ orderRef: 701, status: 1, amount: 2 }]), null, 'satır kaydı yok');
  });
});

describe('4172-5 satın alma siparişi: anahtar ve köprü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kopru: SahteKopru;
  let sahte: SahteSatinAlma;
  let yoneticiId = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const ayar = (anahtar: string, deger: boolean) => ortam!.sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [anahtar, JSON.stringify(deger), yoneticiId]);
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { yardimciSurumDurumu: () => 'ayni' });

  before(async () => {
    ortam = await testVeritabaniKur('logosatinalmasip');
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Satin Alma', kullaniciAdi: 'sas-yonetici', parola: 'dogru-parola-1' }));
  });
  after(async () => { await kopru?.kapat(); await ortam?.kaldir(); });
  beforeEach(async () => {
    await kopru?.kapat();
    kopru = await sahteKopruAc();
    sahte = sahteSatinAlmaSiparisiKur(kopru);
    sahte.basliklar.push({ ...BASLIK }, { ...BASLIK, logicalRef: 702, number: 'SAS-ORN-2', arpCode: 'ORN-C-2002', cancelled: true });
    sahte.gecmis.push({ orderRef: 701, number: 'SAS-ORN-1', status: 1, lineRef: 7011, amount: 5, shippedAmount: 2, unitCode: 'ADET', price: 40, closed: false });
    for (const a of ['logo.baglanti', 'logo.satin-alma-gonderimi', SATIN_ALMA_OKUMA_AYARI, SIPARIS_ONAY_AYARI]) await ayar(a, false);
  });

  test('anahtar kapalıyken okuma ve durum köprüye gitmez', async () => {
    await ayar('logo.baglanti', true);
    await ayar('logo.satin-alma-gonderimi', true);
    assert.deepEqual(await satinAlmaListesi(vt(), istemci(), { son: 0, baslangic: '2026-01-01' }), { tur: 'kapali' });
    assert.deepEqual(await satinAlmaGecmisi(vt(), istemci(), 'HM-DEN-00001', '2026-01-01'), { tur: 'kapali' });
    assert.deepEqual(await satinAlmaDurumuYaz(vt(), istemci(), 'SAS-ORN-1', 4), { tur: 'kapali' });
    await ayar(SIPARIS_ONAY_AYARI, true);
    await ayar('logo.satin-alma-gonderimi', false);
    assert.deepEqual(await satinAlmaDurumuYaz(vt(), istemci(), 'SAS-ORN-1', 4), { tur: 'kapali' }, 'satın alma gönderimi de gerekir');
    await ayar('logo.satin-alma-gonderimi', true);
    await ayar(SATIN_ALMA_OKUMA_AYARI, true);
    await ayar('logo.baglanti', false);
    assert.deepEqual(await satinAlmaListesi(vt(), istemci(), { son: 0, baslangic: '2026-01-01' }), { tur: 'kapali' }, 'okuma açık, bağlantı kapalı');
    assert.deepEqual(await satinAlmaGecmisi(vt(), istemci(), 'HM-DEN-00001', '2026-01-01'), { tur: 'kapali' });
    assert.deepEqual(await satinAlmaDurumuYaz(vt(), istemci(), 'SAS-ORN-1', 4), { tur: 'kapali' }, 'onay ve gönderim açık, bağlantı kapalı');
    assert.equal(kopru.istekler.filter((i) => i.yol.startsWith('/api/PurchaseOrder/')).length, 0);
  });

  test('okuma açık: liste, cariye göre başlıklar ve malzeme geçmişi okunur', async () => {
    await ayar('logo.baglanti', true);
    await ayar(SATIN_ALMA_OKUMA_AYARI, true);
    const l = await satinAlmaListesi(vt(), istemci(), { son: 0, baslangic: '2026-01-01' });
    assert.ok(l.tur === 'basarili');
    assert.deepEqual(l.veri.basliklar.map((b) => [b.no, b.iptal]), [['SAS-ORN-1', false], ['SAS-ORN-2', true]]);
    const c = await satinAlmaListesi(vt(), istemci(), { son: 0, baslangic: '2026-01-01', cariKodu: 'ORN-C-2002' });
    assert.ok(c.tur === 'basarili');
    assert.deepEqual(c.veri.basliklar.map((b) => b.logicalRef), [702]);
    const g = await satinAlmaGecmisi(vt(), istemci(), 'HM-DEN-00001', '2026-01-01');
    assert.ok(g.tur === 'basarili');
    assert.deepEqual(g.veri.map((x) => [x.satirRef, x.miktar, x.sevk]), [[7011, 5, 2]]);
  });

  test('durum açık: 4 yazılır; iptal edilmiş ve olmayan sipariş başarı dönmez', async () => {
    for (const a of ['logo.baglanti', 'logo.satin-alma-gonderimi', SIPARIS_ONAY_AYARI]) await ayar(a, true);
    assert.equal((await satinAlmaDurumuYaz(vt(), istemci(), 'SAS-ORN-1', 4)).tur, 'basarili');
    assert.equal(sahte.durumlar.get('SAS-ORN-1'), 4);
    assert.notEqual((await satinAlmaDurumuYaz(vt(), istemci(), 'SAS-ORN-2', 4)).tur, 'basarili');
    assert.notEqual((await satinAlmaDurumuYaz(vt(), istemci(), 'SAS-ORN-YOK', 1)).tur, 'basarili');
    assert.equal(sahte.durumlar.size, 1);
  });
});
