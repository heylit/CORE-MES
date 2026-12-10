import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { siparisListesiSorgusu, teklifListesiSorgusu } from '#paylasilan/sozlesme/siparisler.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import * as siparisler from './disari.ts';

// 3854: malzeme sayfasının Satış sekmesi teklif ve sipariş listesini kartla süzer; süzgeç verilmezse liste eskisi gibidir.
describe('siparisler malzeme süzgeci (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi: Kullanici;
  let firmaId = 0;
  let birinci = 0;
  let ikinci = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kart = async (sira: number, kisiId: number): Promise<number> => (await o().sahip.tek<{ no: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
     VALUES ($1, 'mamul', 'SMS-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
    [`sms-dnm-${String(sira)}`, sira, JSON.stringify({ id: `sms-dnm-${String(sira)}`, com: { ad: `Deneme mamul ${String(sira)}` } }), kisiId],
  ))!.no;
  const siparisAc = (malzemeNo: number) => o().vt.tx((db) => siparisler.siparisEkle(db, kisi, {
    firmaId, musteriSiparisNo: null, siparisTarihi: '2026-11-29', termin: '2026-12-30', paraBirimi: 'TRY', kdvOrani: '20', odemeKosulu: null, aciklama: null,
    cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null,
    satirlar: [{ malzemeNo, miktar: '1', birimFiyat: '1', termin: null, aciklama: null }],
  }));
  const teklifAc = (malzemeNo: number | null) => o().vt.tx((db) => siparisler.teklifEkle(db, kisi, {
    firmaId, baslik: 'Deneme talebi', paraBirimi: 'TRY', istenenTarih: null, aciklama: null,
    satirlar: [{ malzemeNo, tanim: 'Deneme parça', miktar: '2', birim: null, yerlilikOrani: null, siparisBirimiId: null }],
  }));

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_malzeme_suzgeci');
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yazan', kullaniciAdi: 'siparis-suzgec', parola: 'dogru-parola-1' }));
    kisi = { id, ad: 'Deneme Yazan', islemler: [] };
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.siparis-onayinda-ac', 'false', $1)", [id]);
    firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Firma', 'musteri', $1) RETURNING id", [id]))!.id;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SMS-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    birinci = await kart(1, id);
    ikinci = await kart(2, id);
  });
  after(async () => { await ortam?.kaldir(); });

  test('sipariş listesi yalnız kartı kaleminde taşıyanları verir; süzgeçsiz liste hepsini verir', async () => {
    const a = await siparisAc(birinci);
    const b = await siparisAc(ikinci);
    const { suzulen, hepsi } = await o().vt.tx(async (db) => ({
      suzulen: await siparisler.siparisListesi(db, siparisListesiSorgusu.parse({ malzemeNo: String(birinci) })),
      hepsi: await siparisler.siparisListesi(db, siparisListesiSorgusu.parse({})),
    }));
    assert.deepEqual(suzulen.satirlar.map((s) => s.id), [a.id]);
    assert.equal(suzulen.toplam, 1);
    assert.ok([a.id, b.id].every((i) => hepsi.satirlar.some((s) => s.id === i)));
  });

  test('teklif listesi yalnız kartı talep satırında taşıyanları verir; kartsız talep süzgeçte görünmez', async () => {
    const a = await teklifAc(birinci);
    const b = await teklifAc(ikinci);
    const c = await teklifAc(null);
    const { suzulen, hepsi } = await o().vt.tx(async (db) => ({
      suzulen: await siparisler.teklifListesi(db, teklifListesiSorgusu.parse({ malzemeNo: String(ikinci) })),
      hepsi: await siparisler.teklifListesi(db, teklifListesiSorgusu.parse({})),
    }));
    assert.deepEqual(suzulen.satirlar.map((t) => t.id), [b.id]);
    assert.equal(suzulen.toplam, 1);
    assert.ok([a.id, b.id, c.id].every((i) => hepsi.satirlar.some((t) => t.id === i)));
  });

  test('geçersiz kart numarası sorguda reddedilir', () => {
    for (const malzemeNo of ['0', '-3', 'abc', '2147483648']) {
      assert.equal(siparisListesiSorgusu.safeParse({ malzemeNo }).success, false, malzemeNo);
      assert.equal(teklifListesiSorgusu.safeParse({ malzemeNo }).success, false, malzemeNo);
    }
  });
});
