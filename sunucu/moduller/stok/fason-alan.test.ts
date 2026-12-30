import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { KaliteDurumu, KonumAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirBaslat, emirSayim } from '../uretim-emirleri/disari.ts';
import type { UrunSevkSatiri } from '../sevkiyat/disari.ts';
import { yaristir } from './fason-adet-ortak.test.ts';
import { sevkKalemlerininLotlari, urunSevkiYansit } from './disari.ts';
import { type Cevap, type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';
import { binde } from './kurallar.ts';
import { adimCiktisiCozucusuKaydet, uretimGirisi } from './servis.ts';
import { type AdetliSatir, isAdetleri } from './servis/is-adetleri.ts';
import { bakiyeDegistir } from './servis/ortak.ts';
import { kullanilabilirStatu } from './servis/uretim.ts';

// 5031: fasona gidecek parça sevkiyat alanında bekler. Gönderim onu orada bulur; müşteri sevki almaz. Veriler uydurmadır (ORN-).
describe('fasona gidecek parça sevkiyat alanında (gerçek PostgreSQL)', () => {
  const ortam = sartliFasonOrtami('stok_fason_alan');
  const { d, o, ekle, istek, kisi, kisiler, uretilen, cevir, firma, gidis, gonder, duzelt, donus, yerde, istasyonda, denge, oda, rafaKoy, olur } = ortam;
  let n = 0;
  const alanAc = (tur = 'sevkiyat'): Promise<number> => ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ALN-' || $1::int, $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [n += 1, tur]);
  const tasiIstegi = (e: Emir, kaynak: number, hedef: number, adet: number, ek: object = {}): Promise<Cevap<{ teslim: { durum: string } }>> => istek('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: e.malzeme, miktar: String(adet * e.birim), statuId: e.statu, partiId: e.parti, kaynak: { konumId: kaynak }, hedef: { konumId: hedef }, uretimEmriId: e.id,
    birak: true, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...ek,
  });
  const tasi = async (e: Emir, hedef: number, adet: number, kaliteDurumu: KaliteDurumu = 'serbest', kaynak = e.ist.konum): Promise<void> => {
    const c = await tasiIstegi(e, kaynak, hedef, adet, { kaliteDurumu });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.teslim.durum, 'teslim', 'taşıma tek adımda kapanır');
  };
  // OP 10'un çıktısı kendi yarı mamul kartıdır.
  async function yarimamullu(adet: number, firmaId: number, stoksuz?: true): Promise<Emir> {
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun && g.opNo === 10 ? d.ym : null));
    const e = await uretilen({ firma: firmaId, gkksiz: true }, adet, 0);
    if (stoksuz) return e;
    const parti = await ekle('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e.id, d.ym]);
    return { ...e, malzeme: d.ym, statu: null, birim: 1, parti };
  }
  const ciktisiz = (): void => adimCiktisiCozucusuKaydet(async () => null);
  // Girdisiz rotada son adım bitmiş ürünü de emrin aynı lotuna koyar.
  async function bitmis(e: Emir, adet: number, konumId: number): Promise<void> {
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = $2, baslama = now(), bitis = now() WHERE uretim_emri_id = $1 AND sira = (SELECT max(sira) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)", [e.id, adet]);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id)
      SELECT $1, $2, $3, 'saglam', $4, false, now(), id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1`, [e.id, kisiler.get('yonetici'), e.ist.id, adet]);
    await ortam.urunGir(e, adet);
    if (konumId !== e.ist.konum) await tasi(e, konumId, adet);
  }
  const sevk = (e: Emir, adet: number, isId = 700000 + (n += 1), onceki: 'planlandi' | 'tamamlandi' = 'planlandi', yeni: 'planlandi' | 'tamamlandi' = 'tamamlandi') => {
    const s: UrunSevkSatiri = { isId, uretimEmriId: e.id, adet: `${String(adet)}.0000`, firmaId: null };
    return o().vt.tx((db) => urunSevkiYansit(db, { onceki, yeni, kisiId: kisiler.get('yonetici')!, satirlar: [s] }));
  };
  const erkenCikis = async (e: Emir): Promise<Cevap<{ uyarilar?: string[] }>> => {
    const b = await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(e.id)}`], tasima: 'firma', erkenGerekce: 'ORN erken çıkış' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    return istek('yonetici', 'POST', `/stok/depo-sevk/${String(b.govde.kalemIdleri[0])}/cikis`);
  };
  // Satış siparişinden (emirsiz) çıkış.
  const siparisCikisi = async (malzemeNo: number, miktar: number): Promise<Cevap<{ uyarilar?: string[] }>> => {
    const alici = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Alıcı ${String(n += 1)}`, kisiler.get('yonetici')]);
    const id = await ekle(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
      VALUES ($1, 'taslak', $2, current_date, current_date + 3, 20, $3) RETURNING id`, [`ORN-FA-${String(n)}`, alici, kisiler.get('yonetici')]);
    const satir = await ekle("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 5, 'stok') RETURNING id", [id, malzemeNo, miktar]);
    await olur(istek('yonetici', 'POST', `/siparisler/${String(id)}/onayla`, { surum: (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum }));
    const b = await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`siparis:${String(satir)}`], tasima: 'firma' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    return istek('yonetici', 'POST', `/stok/depo-sevk/${String(b.govde.kalemIdleri[0])}/cikis`);
  };

  for (const rota of ['girdili', 'girdisiz'] as const) {
    test(`madde 3, 4 (${rota}): 5 alanda, 2 istasyondayken 5 gönderilince alandaki gider, kalan 2 istasyondan; başka işin parçası kalır`, async () => {
      const f = await firma();
      const alan = await alanAc();
      const oteki = await uretilen({ firma: f, rota }, 3, 0);
      await tasi(oteki, alan, 3);
      const e = await uretilen({ firma: f, rota }, 7, 0);
      await tasi(e, alan, 5);
      const alanda = async (x: Emir) => (await yerde(x, { konum: alan }, x.parti)).serbest ?? 0;
      assert.deepEqual([await alanda(e), await istasyonda(e)], [5 * e.birim, { serbest: 2 * e.birim }]);
      assert.equal((await gonder(e, 5))[0], 0);
      assert.deepEqual([await alanda(e), await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [0, { serbest: 2 * e.birim }, { serbest: 5 * e.birim }]);
      assert.equal((await gonder(e, 2))[0], 0);
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti), await alanda(oteki)], [{}, { serbest: 7 * e.birim }, 3 * e.birim]);
      await denge();
    });
  }

  test('madde 10: alan ekranında aynı satırdaki bitmiş ürün fasona gidecek bölümüne girmez; iki bölümün toplamı alanın bakiyesidir', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e, alan, 4);
    await bitmis(e, 3, alan);
    const c = await istek<KonumAyrintiCevabi>('yonetici', 'GET', `/stok/konumlar/${String(alan)}`);
    assert.deepEqual([c.govde.fasonlar?.map((x) => [Number(x.miktar), x.opNo, x.kapali]), c.govde.bakiyeler.map((b) => Number(b.miktar))], [[[4, 20, false]], [7]]);
    assert.equal(c.govde.fasonlar?.[0]?.bakiyeId, c.govde.bakiyeler[0]?.id);
  });

  test('madde 3: 7 birden gönderilince alan ve istasyon birlikte boşalır; kendi kartlı yarı mamul de alanda bulunur', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await yarimamullu(7, f);
    try {
      await tasi(e, alan, 5);
      assert.equal((await gonder(e, 7))[0], 0);
      assert.deepEqual([await yerde(e, { konum: alan }), await yerde(e, { konum: e.ist.konum }), await yerde(e, { firma: f })], [{}, {}, { serbest: 7 }]);
      await denge();
    } finally { ciktisiz(); }
  });

  test('madde 12: kalite önce, yer sonra: alandaki serbest, istasyondaki serbest, depodaki serbest, sonra alandaki şartlı; karar bekleyen ve red gitmez', async () => {
    const f = await firma();
    const [alan, raf] = [await alanAc(), await oda()];
    const e = await uretilen({ firma: f }, 6, 1, { karar_bekliyor: 1, red: 1 });
    await tasi(e, alan, 2);
    await tasi(e, alan, 1, 'sartli');
    await rafaKoy(e, raf, 2, 'serbest');
    await cevir(e, alan, 'serbest', 'karar_bekliyor', 1);
    const durum = async () => [await yerde(e, { konum: alan }), await istasyonda(e), await yerde(e, { konum: raf })];
    assert.deepEqual(await durum(), [{ serbest: 2.5, sartli: 2.5, karar_bekliyor: 2.5 }, { serbest: 5, karar_bekliyor: 2.5, red: 2.5 }, { serbest: 5 }]);
    await gonder(e, 1);
    assert.deepEqual(await durum(), [{ sartli: 2.5, karar_bekliyor: 2.5 }, { serbest: 5, karar_bekliyor: 2.5, red: 2.5 }, { serbest: 5 }]);
    await gonder(e, 2);
    await gonder(e, 2);
    assert.deepEqual(await durum(), [{ sartli: 2.5, karar_bekliyor: 2.5 }, { karar_bekliyor: 2.5, red: 2.5 }, {}]);
    assert.equal((await gidis(e, 2)).durum, 409, 'yalnız şartlı kabul edilen gider');
    assert.equal((await gonder(e, 1))[0], 0);
    assert.deepEqual([await yerde(e, { konum: alan }), await yerde(e, { firma: f })], [{ karar_bekliyor: 2.5 }, { serbest: 12.5, sartli: 2.5 }]);
    await denge();
  });

  test('madde 22: onaylı aşımda alandaki parça istasyon eksiye düşmeden önce gider', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f }, 5, 0);
    await tasi(e, alan, 5);
    assert.equal((await gonder(e, 6, { engelOnayi: true }))[0], 0);
    assert.deepEqual([await yerde(e, { konum: alan }), await istasyonda(e), await yerde(e, { firma: f })], [{}, { serbest: -2.5 }, { serbest: 15 }]);
    await denge(1);
  });

  test('madde 14, 23: ilk fasondan dönen parça alana taşınınca ikinci fasona oradan gider', async () => {
    const [f, f2] = [await firma(), await firma()];
    const alan = await alanAc();
    const e = await uretilen({ firma: f, ikinciFirma: f2, model: 'rota' }, 6, 0);
    await gonder(e, 6);
    await olur(donus(e, 6));
    const donen: Emir = { ...e, statu: ortam.statu.get(20)! };
    const kabul = await ekle("SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar > 0 AND k.tur IN ('kabul', 'karantina')", [e.malzeme]);
    await tasi(donen, alan, 4, 'serbest', kabul);
    await cevir(donen, alan, 'serbest', 'sartli', 1);
    assert.equal((await gonder(e, 6, {}, e.op30))[0], 0);
    assert.deepEqual([await yerde(e, { konum: alan }), await yerde(e, { konum: kabul }), await yerde(e, { firma: f2 })], [{}, {}, { serbest: 12.5, sartli: 2.5 }]);
    await denge();
  });

  test('madde 13: gidiş düzeltilince parça seçilen sevkiyat alanına döner ve yeniden oradan gider; depo istasyona geri taşır', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f }, 4, 0);
    await tasi(e, alan, 4);
    const [, h] = await gonder(e, 4);
    assert.equal((await duzelt(e, h, 1, { hedefKonumId: alan })).durum, 200);
    assert.deepEqual([await yerde(e, { konum: alan }), await yerde(e, { firma: f })], [{ serbest: 7.5 }, { serbest: 2.5 }]);
    await tasi(e, e.ist.konum, 1, 'serbest', alan);
    assert.deepEqual([await yerde(e, { konum: alan }), await istasyonda(e)], [{ serbest: 5 }, { serbest: 2.5 }]);
    assert.equal((await gonder(e, 3))[0], 0);
    assert.deepEqual(await yerde(e, { firma: f }), { serbest: 10 });
    await denge();
  });

  test('madde 33: iadesi yolda olan parçayı gönderim almaz', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f }, 4, 0);
    await tasi(e, alan, 4);
    const g = await tasiIstegi(e, alan, e.ist.konum, 1, { birak: undefined });
    assert.equal(g.govde.teslim.durum, 'yolda', JSON.stringify(g.govde));
    assert.equal((await gonder(e, 4))[0], 1);
    assert.deepEqual([await yerde(e, { konum: alan }), await yerde(e, { firma: f })], [{ serbest: 2.5 }, { serbest: 7.5 }]);
    await denge();
  });

  test('madde 32: işlenmiş parça sevkiyat alanına emirsiz taşınmaz', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 2, 0);
    const c = await tasiIstegi(e, e.ist.konum, await alanAc(), 1, { emirsiz: true, uretimEmriId: null });
    assert.deepEqual([c.durum, /üretim emriyle/.test(c.govde.mesaj ?? '')], [400, true], JSON.stringify(c.govde));
  });

  test('madde 21: rotada çıkış yeri ara alan seçilmişse parça orada bulunur; başka ara alana bakılmaz', async () => {
    const f = await firma();
    const [cikis, baska] = [await alanAc('ara_alan'), await alanAc('ara_alan')];
    const e = await uretilen({ firma: f }, 5, 0);
    await o().sahip.sorgu(`INSERT INTO rota_is_emri_yeri (is_emri_id, cikis_konum_id) SELECT id, $2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10`, [e.id, cikis]);
    await tasi(e, cikis, 3);
    await tasi(e, baska, 2);
    assert.equal((await gonder(e, 5))[0], 2);
    assert.deepEqual([await yerde(e, { konum: cikis }), await yerde(e, { konum: baska })], [{}, { serbest: 5 }]);
    await denge();
  });

  test('madde 15, 20: aynı anda iki gönderim ve gönderim ile taşıma parçayı bir kez düşer', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f }, 6, 0);
    await tasi(e, alan, 3);
    const iki = await yaristir(() => [gidis(e, 3), gidis(e, 3), tasiIstegi(e, e.ist.konum, alan, 2), tasiIstegi(e, alan, e.ist.konum, 1)]);
    assert.deepEqual(iki.slice(0, 2).map((c) => c.durum), [200, 200], JSON.stringify(iki.map((c) => c.govde.mesaj)));
    const toplam = (x: Partial<Record<KaliteDurumu, number>>) => Object.values(x).reduce((t, m) => t + m, 0);
    assert.equal(toplam(await yerde(e, { konum: alan })) + toplam(await istasyonda(e)) + toplam(await yerde(e, { firma: f })), 15);
    await denge();
  });

  // ---- Müşteri sevki --------------------------------------------------------------------------------------------------------------
  test('madde 5, 27 (emir ürünü): bitmiş 3 ve fasona gidecek 4 aynı satırdayken 3 çıkar; 5 reddedilir, erken çıkış yalnız bitmişi alır', async () => {
    const f = await firma();
    const alan = await alanAc();
    const kur = async (): Promise<Emir> => {
      const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
      await tasi(e, alan, 4);
      await bitmis(e, 3, alan);
      assert.deepEqual(await yerde(e, { konum: alan }, e.parti), { serbest: 7 });
      return e;
    };
    const e = await kur();
    await assert.rejects(sevk(e, 5), (h: { kod?: string; message: string }) => h.kod === 'CAKISMA' && /stokta 3 adet var.*4 adet fasona gidecek/.test(h.message));
    assert.deepEqual(await yerde(e, { konum: alan }, e.parti), { serbest: 7 }, 'ret hiçbir şey yazmaz');
    // 5695: listenin hazır adedi de fasona gidecek parçayı saymaz.
    const satir: AdetliSatir = {
      anahtar: `urun:${String(e.id)}`, tur: 'sevk', no: 'ORN-1', ozet: 'ORN', malzeme: null, miktar: '5', birim: 'adet', nereden: null, nereye: null, aciklama: 'ORN', durum: 'Hazır', ton: 'tamam', zaman: null,
      eylemler: [{ anahtar: 'sevkiyata-birak', kayitId: null }], emirId: e.id, urunSevki: { firmaId: null },
    };
    const [ek] = await o().vt.okumaTx((db) => isAdetleri(db, [satir], true));
    assert.deepEqual([ek!.adetler?.hazir, ek!.enCokGonderilir], [3, 3]);
    const isId = 799000;
    assert.deepEqual(await sevk(e, 2, isId), []);
    await assert.rejects(sevk(e, 2), /1 adet var/);
    // madde 26: geri alma payı değiştirmez.
    await sevk(e, 2, isId, 'tamamlandi', 'planlandi');
    assert.deepEqual(await sevk(e, 3), []);
    await assert.rejects(sevk(e, 1), /4 adet fasona gidecek/);
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual([await yerde(e, { konum: alan }, e.parti), await yerde(e, { firma: f }, e.parti)], [{}, { serbest: 4 }]);

    const e2 = await kur();
    const c = await erkenCikis(e2);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await yerde(e2, { konum: alan }, e2.parti), { serbest: 4 });
    const e3 = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e3, alan, 4);
    const bos = await erkenCikis(e3);
    assert.deepEqual([bos.durum, /4 adet fasona gidecek/.test(bos.govde.mesaj ?? '')], [409, true], JSON.stringify(bos.govde));
    await denge();
  });

  test('madde 5: bitmiş ürün alanda, fasona gidecek parça hâlâ istasyonda (ve tersi): sevk bitmişin durduğu yerden alır', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await bitmis(e, 3, alan);
    await sevk(e, 3);
    assert.deepEqual([await yerde(e, { konum: alan }, e.parti), await yerde(e, { konum: e.ist.konum }, e.parti)], [{}, { serbest: 4 }]);
  });

  test('5313: koli etiketi alanda fasona gidecek lotu yazmaz; çıkışın alacağı bitmiş lotu yazar', async () => {
    const f = await firma();
    const [alan, raf] = [await alanAc(), await oda()];
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e, alan, 4);
    // Bitmiş 3 parça emrin ikinci lotunda, sevkiyat alanı dışında durur.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 3, baslama = now(), bitis = now() WHERE uretim_emri_id = $1 AND sira = (SELECT max(sira) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)", [e.id]);
    const lotNo = `ORN-BTN-${String(e.id)}`;
    const refakat = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 90, $2, $3, $4, 3) RETURNING id::int AS id', [e.id, e.malzeme, kisiler.get('yonetici'), lotNo]);
    const partiId = await ekle('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id', [e.malzeme, lotNo, e.id, kisiler.get('yonetici'), refakat]);
    await o().vt.tx(async (db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
           h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi, parti_id, parti_secimi)
                 VALUES (now(), 'giris', $1, $2, 3, $3, 'mal_kabul', $4, 'kisi') RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [e.malzeme, raf, kisiler.get('yonetici'), partiId]);
      await bakiyeDegistir(db, { malzemeId: e.malzeme, konumId: raf, partiId, kaliteDurumu: 'serbest', fark: binde('3') });
    });
    const isId = 700000 + (n += 1);
    const etiket = async () => (await o().vt.tx((db) => sevkKalemlerininLotlari(db, [{ kalemId: 2147483001, isId, uretimEmriId: e.id, adet: '3' }]))).get(2147483001);
    assert.deepEqual(await etiket(), [lotNo]);
    await sevk(e, 3, isId);
    assert.deepEqual([await yerde(e, { konum: alan }, e.parti), await etiket()], [{ serbest: 4 }, [lotNo]]);
  });

  test('madde 7: stokta karşılığı olmayan gidecek adet bitmiş ürünü durdurmaz; fasonu kalmayan işin sevki değişmez', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz', stoksuz: 3 }, 1, 0);
    await bitmis(e, 3, alan);
    assert.deepEqual(await sevk(e, 3), []);
    const e2 = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e2, alan, 4);
    // Geri alınan sevk bitmişten düşülmez.
    const e3 = await uretilen({ firma: f, rota: 'girdisiz', stoksuz: 3 }, 1, 0);
    await bitmis(e3, 3, alan);
    await sevk(e3, 3, 799100);
    await sevk(e3, 3, 799100, 'tamamlandi', 'planlandi');
    assert.deepEqual(await sevk(e3, 3), []);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 0, baslama = now(), bitis = now() WHERE id = $1", [e2.op20]);
    assert.deepEqual(await sevk(e2, 4), []);
  });

  test('madde 6 (kendi kartlı yarı mamul): siparişten çıkış fasona gidecek yarı mamulü almaz, serbest olanı alır', async () => {
    const f = await firma();
    const alan = await alanAc();
    const eskiYm = d.ym;
    d.ym = await ortam.kart('yarimamul');
    const e = await yarimamullu(4, f);
    try {
      await tasi(e, alan, 4);
      const raf = await oda();
      await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: d.ym, miktar: '3', konumId: raf }] }));
      const c = await siparisCikisi(d.ym, 5);
      assert.deepEqual([c.durum, /4 adet fasona gidecek/.test(c.govde.mesaj ?? '')], [409, true], JSON.stringify(c.govde));
      const c2 = await siparisCikisi(d.ym, 3);
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      assert.deepEqual([await yerde(e, { konum: alan }), await yerde(e, { konum: raf })], [{ serbest: 4 }, {}]);
      await denge();
    } finally { ciktisiz(); d.ym = eskiYm; }
  });

  test('siparişten çıkış stok satırını beklerken fasona gidecek parça sayılırsa eksik ona yüklenmez', async () => {
    const eskiYm = d.ym;
    d.ym = await ortam.kart('yarimamul');
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun && g.opNo === 10 ? d.ym : null));
    try {
      const e = await ortam.emir({ firma: await firma(), gkksiz: true });
      const operator = await kisi('operator');
      await o().vt.tx((db) => emirBaslat(db, operator, e.id));
      await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: d.ym, miktar: '3', konumId: await oda() }] }));
      let cikis: ReturnType<typeof siparisCikisi> | undefined;
      await o().vt.tx(async (db) => {
        await emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 4 }), { ilkParca: 'gerekmez' });
        await db.sorgu('SELECT 1 FROM stok_bakiye WHERE malzeme_id = $1 ORDER BY id FOR UPDATE', [d.ym]);
        cikis = siparisCikisi(d.ym, 5);
        await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      });
      const c = await cikis!;
      assert.deepEqual([c.durum, /4 adet fasona gidecek/.test(c.govde.mesaj ?? '')], [409, true], JSON.stringify(c.govde));
    } finally { ciktisiz(); d.ym = eskiYm; }
  });

  test('madde 28: aynı satırdan aynı anda iki sevk fasona gidecek parçayı almaz; biri reddedilir', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e, alan, 4);
    await bitmis(e, 3, alan);
    const r = await Promise.allSettled([sevk(e, 3), sevk(e, 3)]);
    assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    assert.deepEqual(await yerde(e, { konum: alan }, e.parti), { serbest: 4 });
    await denge();
  });

  test('madde 30: alandaki parçanın ayrılanı başka işin hakkını azaltmaz', async () => {
    const f = await firma();
    const alan = await alanAc();
    const raf = await oda();
    const eskiYm = d.ym;
    d.ym = await ortam.kart('yarimamul');
    const e = await yarimamullu(7, f);
    try {
      await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: d.ym, miktar: '5', konumId: raf }] }));
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 7) ON CONFLICT DO NOTHING', [d.ym, e.id]);
      const hak = () => o().vt.tx((db) => kullanilabilirStatu(db, d.ym, null, null, 100_000n));
      assert.equal(await hak(), 5000n);
      await tasi(e, alan, 7);
      assert.equal(await hak(), 5000n);
    } finally { ciktisiz(); d.ym = eskiYm; }
  });

  test('madde 13 (sayım): parça alandayken OP 10 sayımı istasyonda kalanın altına düzeltilemez, stok eksiye inmez', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f }, 6, 0);
    await tasi(e, alan, 4);
    const k = (await o().vt.tek<{ id: number }>("SELECT id FROM uretim_sayimi WHERE emir_id = $1 AND adet > 0 ORDER BY id LIMIT 1", [e.id]))!;
    const dus = (adet: number) => istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/elle-duzeltme`, { sayimId: k.id, adet, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    const ret = await dus(3);
    assert.deepEqual([ret.durum, /4 adet bu istasyondan ayrıldı/.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    assert.deepEqual([await yerde(e, { konum: alan }), await istasyonda(e)], [{ serbest: 10 }, { serbest: 5 }]);
    await olur(dus(4));
    assert.deepEqual([await yerde(e, { konum: alan }), await istasyonda(e)], [{ serbest: 10 }, {}]);
    await denge();
  });

  test('madde 24: aynı işin iki partisi alandayken gönderim yalnız kendi partisini alır; müşteri sevki ikisini de almaz', async () => {
    const f = await firma();
    const alan = await alanAc();
    const [ana, a, b] = [await uretilen({ firma: f, rota: 'girdisiz' }, 1, 0), await uretilen({ firma: f, rota: 'girdisiz' }, 3, 0), await uretilen({ firma: f, rota: 'girdisiz' }, 3, 0)];
    for (const [i, x] of [a, b].entries()) await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = $3 WHERE id = $1', [x.id, ana.id, i + 1]);
    for (const x of [a, b]) await tasi(x, alan, 3);
    for (const x of [a, b]) await assert.rejects(sevk(x, 1), /3 adet fasona gidecek/);
    assert.equal((await gonder(b, 3))[0], 0);
    assert.deepEqual([await yerde(a, { konum: alan }, a.parti), await yerde(b, { konum: alan }, b.parti), await yerde(b, { firma: f }, b.parti)], [{ serbest: 3 }, {}, { serbest: 3 }]);
    await assert.rejects(sevk(a, 1), /3 adet fasona gidecek/);
    await denge();
  });

  // Bitmiş 3 ve fasona gidecek 4 alandayken bitmişin 1'i müşteriye çıkamaz hâle gelir ya da stoktan çıkar: 3. adet fasonun parçasıdır.
  const cik = (e: Emir, konumId: number, cikisNedeni: string): Promise<Cevap<{ id: number }>> =>
    istek('yonetici', 'POST', '/stok/cikis', { malzemeId: e.malzeme, konumId, partiId: e.parti, miktar: '1', cikisNedeni });
  const azalt: Record<string, (e: Emir, konumId: number) => Promise<unknown>> = {
    fire: (e, k) => olur(cik(e, k, 'fire')),
    'sayım eksiği': async (e, k) => {
      await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: k, satirlar: [{ malzemeId: e.malzeme, partiId: e.parti, beklenenMiktar: '7', sayilanMiktar: '6' }] }));
      const l = await istek<{ farklar: { id: number; surum: number; konumId: number }[] }>('yonetici', 'GET', '/stok/sayim-farklari');
      for (const x of l.govde.farklar.filter((y) => y.konumId === k)) await olur(istek('yonetici', 'POST', `/stok/sayim-farklari/${String(x.id)}/onayla`, { surum: x.surum }));
    },
    'karar bekleyen': (e, k) => cevir(e, k, 'serbest', 'karar_bekliyor', 1),
  };
  for (const [ad, yap] of Object.entries(azalt)) test(`bitmişin 1'i eksilince (${ad}) sevk 3 reddedilir, 2 çıkar, fasona 4 gider`, async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e, alan, 4);
    await bitmis(e, 3, alan);
    await yap(e, alan);
    assert.equal((await yerde(e, { konum: alan }, e.parti)).serbest, 6);
    await assert.rejects(sevk(e, 3), /4 adet fasona gidecek/);
    assert.deepEqual(await sevk(e, 2), []);
    assert.equal((await gonder(e, 4))[0], 0);
    assert.equal((await yerde(e, { firma: f }, e.parti)).serbest, 4);
    await denge();
  });
  test('bitmişin 1\'i redse sevk 3 onu uyarıyla alır, fasona gidecek 4 yerinde kalır', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e, alan, 4);
    await bitmis(e, 3, alan);
    await cevir(e, alan, 'serbest', 'red', 1);
    assert.match((await sevk(e, 3)).join(), /1 adet red parça sevk edildi/);
    assert.deepEqual(await yerde(e, { konum: alan }, e.parti), { serbest: 4 });
    await assert.rejects(sevk(e, 1), /4 adet fasona gidecek/);
    assert.equal((await gonder(e, 4))[0], 0);
  });
  test('bitmişin çıkışı geri alınınca sevk 3 yine geçer', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e, alan, 4);
    await bitmis(e, 3, alan);
    await olur(cik(e, alan, 'diger'));
    const h = await ekle("SELECT max(id)::int AS id FROM stok_hareketi WHERE parti_id = $1 AND tur = 'cikis'", [e.parti]);
    await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {}));
    assert.deepEqual(await sevk(e, 3), []);
    assert.equal((await gonder(e, 4))[0], 0);
  });

  test('madde 24 (kol): parça ana işin lotundayken kolun fasona gidecek adedi de müşteriye çıkmaz', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 10, 0);
    await tasi(e, alan, 10);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const b = await istek<{ altEmirId: number }>('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    await assert.rejects(sevk(e, 1), /10 adet fasona gidecek/);
    assert.equal((await gonder(e, 6))[0], 0);
    await assert.rejects(sevk(e, 1), /4 adet fasona gidecek/);
    const kolOp20 = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [b.govde.altEmirId]);
    assert.equal((await gonder({ ...e, id: b.govde.altEmirId }, 4, {}, kolOp20))[0], 0);
    assert.deepEqual(await yerde(e, { konum: alan }, e.parti), {});
    await denge();
  });

  test('sevk beklerken sayılan ve fasona gidecek parçaya eksik yüklenmez', async () => {
    const f = await firma();
    const e = await ortam.emir({ firma: f, rota: 'girdisiz' });
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await ortam.urunGir(e, 1);
    e.parti = await ekle('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e.id, d.urun]);
    await bitmis(e, 2, e.ist.konum);
    let sevkSonucu: Promise<unknown> | undefined;
    await o().vt.tx(async (db) => {
      await emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 4 }), { ilkParca: 'gerekmez' });
      await uretimGirisi(db, kisiler.get('yonetici')!, { uretimEmriId: e.id, malzemeId: d.urun, miktar: '4', konumId: e.ist.konum });
      sevkSonucu = sevk(e, 5).then(() => 'geçti', (h: Error) => h.message);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
    });
    assert.match(String(await sevkSonucu), /4 adet fasona gidecek/);
    assert.deepEqual(await yerde(e, { konum: e.ist.konum }, e.parti), { serbest: 7 });
  });

  test('müşteri sevki işin bütün emirlerini stoktan önce bekler; beklerken stok satırı tutmaz', async () => {
    const f = await firma();
    const [e, e2] = [await uretilen({ firma: f, rota: 'girdisiz' }, 6, 0), await uretilen({ firma: f, rota: 'girdisiz' }, 6, 0)];
    await bitmis(e, 3, e.ist.konum);
    await bitmis(e2, 3, e2.ist.konum);
    const satir = (x: Emir): UrunSevkSatiri => ({ isId: 700000 + (n += 1), uretimEmriId: x.id, adet: '3.0000', firmaId: null });
    for (const satirlar of [[satir(e), satir(e2)], [satir(e2), satir(e)]]) {
      let sonuc: Promise<unknown> | undefined;
      await o().sahip.tx(async (db) => {
        await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [e2.id]);
        sonuc = o().vt.tx(async (v) => { await urunSevkiYansit(v, { onceki: 'planlandi', yeni: 'tamamlandi', kisiId: kisiler.get('yonetici')!, satirlar }); throw new Error('ORN geri'); }).catch((h: Error) => h.message);
        await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
        await db.sorgu('SELECT 1 FROM stok_bakiye WHERE parti_id = ANY($1::bigint[]) FOR UPDATE NOWAIT', [[e.parti, e2.parti]]);
      });
      assert.equal(await sonuc, 'ORN geri');
    }
  });

  test('bir emrin sevki birkaç yerdeki satırları kimlik sırasıyla bekler; beklerken sonrakini tutmaz', async () => {
    const e = await uretilen({ firma: await firma(), rota: 'girdisiz' }, 6, 0);
    await gonder(e, 6);
    await bitmis(e, 4, e.ist.konum);
    await tasi(e, await alanAc(), 2);
    const [ilk, son] = (await o().sahip.sorgu<{ id: string }>('SELECT id FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0 AND konum_id IN (SELECT id FROM stok_konum WHERE firma_id IS NULL) ORDER BY id', [e.parti])).map((x) => x.id);
    let sonuc: Promise<string[]> | undefined;
    await o().sahip.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM stok_bakiye WHERE id = $1 FOR UPDATE', [ilk]);
      sonuc = sevk(e, 4);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      assert.equal((await db.sorgu('SELECT 1 FROM stok_bakiye WHERE id = $1 FOR UPDATE NOWAIT', [son])).length, 1);
    });
    assert.deepEqual(await sonuc, []);
  });

  test('gönderim ile müşteri sevki birkaç yerden aynı anda alırken kilitlenmez', async () => {
    const f = await firma();
    await o().sahip.sorgu('CREATE FUNCTION orn_bekle() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN PERFORM pg_sleep(0.15); RETURN NEW; END $f$');
    for (const gecikme of [30, 120, 210]) {
      const e = await uretilen({ firma: f, rota: 'girdisiz' }, 6, 0);
      const alan = await alanAc();
      await bitmis(e, 3, e.ist.konum);
      await tasi(e, alan, 4);
      await o().sahip.sorgu('CREATE TRIGGER orn_bekle AFTER UPDATE ON stok_bakiye FOR EACH ROW EXECUTE FUNCTION orn_bekle()');
      try {
        const g = gonder(e, 6);
        await new Promise((r) => { setTimeout(r, gecikme); });
        assert.deepEqual((await Promise.all([g, sevk(e, 3)]))[1], []);
      } finally { await o().sahip.sorgu('DROP TRIGGER orn_bekle ON stok_bakiye'); }
      assert.deepEqual([await yerde(e, { konum: alan }, e.parti), await yerde(e, { firma: f }, e.parti)], [{}, { serbest: 6 }]);
    }
  });

  test('bitmişin 1\'i hurda yerine taşınınca sevk 3 reddedilir; oradan çıkışı ikinci kez düşülmez, 2 çıkar', async () => {
    const f = await firma();
    const alan = await alanAc();
    const e = await uretilen({ firma: f, rota: 'girdisiz' }, 4, 0);
    await tasi(e, alan, 4);
    await bitmis(e, 3, alan);
    const hurda = await alanAc('hurda');
    await olur(istek('yonetici', 'POST', '/stok/tasima', { malzemeId: e.malzeme, kaynakKonumId: alan, hedefKonumId: hurda, partiId: e.parti, miktar: '1' }));
    await assert.rejects(sevk(e, 3), /4 adet fasona gidecek/);
    await olur(cik(e, hurda, 'fire'));
    assert.deepEqual(await sevk(e, 2), []);
    assert.equal((await gonder(e, 4))[0], 0);
    await denge();
  });

  for (const oteki of ['gönderim', 'sevk'] as const) test(`iki emirli sevk ile başka işin ${oteki}i aynı ürünü aynı anda alırken kilitlenmez`, async () => {
    const f = await firma();
    const [e, e2] = [await uretilen({ firma: f, rota: 'girdisiz' }, 6, 0), await uretilen({ firma: f, rota: 'girdisiz' }, 6, 0)];
    await bitmis(e, 3, e.ist.konum);
    await bitmis(e2, 3, e2.ist.konum);
    const biten = async (): Promise<Emir> => {
      const x = await uretilen({ firma: f, rota: 'girdisiz' }, 6, 0);
      await gonder(x, 6);
      await bitmis(x, 4, x.ist.konum);
      return x;
    };
    const [b, b2] = [await biten(), await biten()];
    const ikili = (...emirler: Emir[]) => o().vt.tx((db) => urunSevkiYansit(db, {
      onceki: 'planlandi', yeni: 'tamamlandi', kisiId: kisiler.get('yonetici')!, satirlar: emirler.map((x) => ({ isId: 700000 + (n += 1), uretimEmriId: x.id, adet: '3.0000', firmaId: null })),
    }));
    await o().sahip.sorgu('CREATE OR REPLACE FUNCTION orn_bekle() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $f$');
    await o().sahip.sorgu('CREATE TRIGGER orn_bekle AFTER UPDATE ON stok_bakiye FOR EACH ROW EXECUTE FUNCTION orn_bekle()');
    try {
      const ilk = ikili(b, e);
      await new Promise((r) => { setTimeout(r, 120); });
      assert.deepEqual((await yaristir(() => [ilk, oteki === 'sevk' ? ikili(b2, e2) : gonder(e2, 6).then(() => [])])), [[], []]);
    } finally { await o().sahip.sorgu('DROP TRIGGER orn_bekle ON stok_bakiye'); }
  });

  for (const [ad, once, yeni] of [['yoldan teslimi', 'yolda', 'tamamlandi'], ['yoldan geri alınması', 'yolda', 'planlandi']] as const) test(`iki emirli sevkin ${ad} ile başka işin gönderimi aynı ürünü aynı anda alırken kilitlenmez`, async () => {
    const [f, m] = [await firma(), await firma()];
    const biten = async (): Promise<Emir> => {
      const x = await uretilen({ firma: f, rota: 'girdisiz' }, 6, 0);
      await gonder(x, 6);
      await bitmis(x, 3, x.ist.konum);
      return x;
    };
    const [a, b] = [await biten(), await biten()];
    const g = await uretilen({ firma: f, rota: 'girdisiz' }, 6, 0);
    const satirlar = [a, b].map((x) => ({ isId: 700000 + (n += 1), uretimEmriId: x.id, adet: '3.0000', firmaId: m }));
    const gec = (onceki: 'planlandi' | 'yolda', sonraki: 'planlandi' | 'yolda' | 'tamamlandi', s = satirlar) =>
      o().vt.tx((db) => urunSevkiYansit(db, { onceki, yeni: sonraki, kisiId: kisiler.get('yonetici')!, satirlar: s }));
    await gec('planlandi', once);
    await o().sahip.sorgu('CREATE OR REPLACE FUNCTION orn_bekle() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN PERFORM pg_sleep(0.3); RETURN NULL; END $f$');
    await o().sahip.sorgu('CREATE TRIGGER orn_bekle AFTER INSERT OR UPDATE OR DELETE ON stok_bakiye FOR EACH ROW EXECUTE FUNCTION orn_bekle()');
    try {
      // Satırların kimlik sırasının tersi: tek tek alınsaydı gönderimle birbirini beklerdi.
      const ilk = gec(once, yeni, satirlar.toReversed());
      await new Promise((r) => { setTimeout(r, 120); });
      assert.deepEqual((await yaristir(() => [ilk, gonder(g, 6).then(() => [])])), [[], []]);
    } finally { await o().sahip.sorgu('DROP TRIGGER orn_bekle ON stok_bakiye'); }
  });
});
