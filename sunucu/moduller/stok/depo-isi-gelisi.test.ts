import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IslerCevabi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { IS_KAYNAKLARI, type IsGelisIzi, type IsGelisi, type IsKaynagi } from './kurallar.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { yoldakiGelenler } from './sorgular.ts';
import { gelisleriOku } from './servis/is-gelisi.ts';
import { IS_OKUYUCULARI, isler, menuSayaclari } from './servis/isler.ts';

// 5136 (kullanıcı 25.12): Depo işlerinde "kimden, ne zaman". Her işin anı ve kişisi kaydın sahibinden okunur; kayıt yoksa boş kalır.
// Veriler uydurmadır.
const bosKaynaklar = Object.fromEntries(IS_KAYNAKLARI.map((k) => [k, () => Promise.resolve([])])) as unknown as typeof IS_OKUYUCULARI;
const AN = (gun: number): string => `2026-12-${String(gun).padStart(2, '0')}T08:00:00.000Z`;

describe('5136: depo işinin gelişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let ist = 0, tip = 0, firma = 0, kabul = 0, raf = 0, sira = 0;
  const kisi = { ana: 0, gonderen: 0, sayan: 0 };
  let yonetici: Kullanici;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: unknown[]): Promise<number> => Number((await o().sahip.tek<{ id: number }>(`${sql} RETURNING id`, p))!.id);
  const oku = async (iz: IsGelisIzi, zaman: string | null = null): Promise<IsGelisi> => {
    const g = (await o().vt.tx((db) => gelisleriOku(db, [{ zaman, gelis: [iz] }])))[0]!;
    return { ...g, zaman: g.zaman === null ? null : new Date(g.zaman).toISOString() };
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_depo_isi_gelisi');
    for (const [anahtar, ad] of [['ana', 'Deneme Yönetici'], ['gonderen', 'Deneme Gönderen'], ['sayan', 'Deneme Operatör']] as const) {
      kisi[anahtar] = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad, kullaniciAdi: anahtar, parola: 'dogru-parola-1' }));
    }
    yonetici = { id: kisi.ana, ad: 'Deneme Yönetici', islemler: ['sayfa.stok', 'stok.giris', 'stok.transfer', 'stok.istek', 'stok.sayim', 'stok.sayim-onayla'] } as unknown as Kullanici;
    const im = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ASGM', 'Deneme merkezi')", []);
    ist = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ASGI', 'Deneme', $1, true)", [im]);
    tip = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Fasoncu', 'tedarikci', $1)", [kisi.ana]);
    kabul = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    raf = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ASG-ZEMIN', 'depo_zemini' FROM stok_konum WHERE id = $1", [kabul]);
  });
  after(async () => { await ortam?.kaldir(); });

  const kaynaktan = (kaynak: IsKaynagi): Promise<IslerCevabi> => o().vt.tx((db) => isler(db, yonetici, { ...bosKaynaklar, [kaynak]: IS_OKUYUCULARI[kaynak] }));
  const an = (s: IsSatiri | undefined): unknown => s && { zaman: s.zaman === null ? null : new Date(s.zaman).toISOString(), kimden: s.kimden };

  const emir = (): Promise<number> => ekle("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ASG-P', 'Deneme', 5, $1, $2)", [ist, kisi.ana]);
  const adim = (emirId: number, no: number, fason = false): Promise<number> => ekle(
    'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [emirId, no, no * 10, tip, `Deneme ${String(no)}`, fason ? firma : null, fason ? null : ist]);
  const sayim = (emirId: number, isEmriId: number, adet: number, gun: number, kim = kisi.sayan, kaynak: string | null = null): Promise<number> => ekle(
    "INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, kaynak) VALUES ($1, $2, $3, $4, 'saglam', $5, $6, $7, $8)",
    [emirId, isEmriId, kim, ist, adet, adet < 0, AN(gun), kaynak]);
  const fasonHareketi = (isEmriId: number, yon: 'gidis' | 'donus', adet: number, gun: number, ters: number | null = null): Promise<number> => ekle(
    'INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, hurda_adet, kisi_id, zaman, ters_hareket_id, gerekce) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [isEmriId, yon, adet, yon === 'donus' ? 0 : null, kisi.gonderen, AN(gun), ters, ters === null ? null : 'Deneme düzeltme']);
  async function siparisSatiri(kararVeren: number | null, durum = 'siparis_verildi'): Promise<number> {
    const [t, k, q, s] = [randomUUID(), randomUUID(), randomUUID(), o().sahip];
    sira += 1;
    await s.sorgu('INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, durum_zamani) VALUES ($1, 2099, $2, $3, $4, $4, $5, $6)',
      [t, 95000 + sira, `Deneme ${String(sira)}`, kisi.ana, durum, AN(3)]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad) VALUES ($1, $2, 1, 'Deneme sac')", [t, k]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, 'Deneme Celik')", [t, q]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi, karar_veren_kisi_id) VALUES ($1, 'bolunmus', current_date, $2)", [t, kararVeren]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, q]);
    return ekle("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 4, 'adet')", [t, q, k]);
  }

  test('sipariş: verildiği an ve kararı veren; karar vereni yazılmamışsa talebi açan', async () => {
    assert.deepEqual(await oku({ tur: 'siparis', id: await siparisSatiri(kisi.gonderen) }), { zaman: AN(3), kimden: 'Deneme Gönderen' });
    assert.deepEqual(await oku({ tur: 'siparis', id: await siparisSatiri(null) }), { zaman: AN(3), kimden: 'Deneme Yönetici' });
  });

  test('fasona gidecek: yalnız öncül adımın son sağlam girişi; eksilten düzeltme, geçmiş giriş ve başka adım sayılmaz', async () => {
    const e = await emir();
    const [bir, iki, fason, son] = [await adim(e, 1), await adim(e, 2), await adim(e, 3, true), await adim(e, 4)];
    const iz: IsGelisIzi = { tur: 'fasona', id: fason, emirId: e };
    await sayim(e, bir, 5, 9);
    assert.deepEqual(await oku(iz), { zaman: null, kimden: null }, 'öncül üretmediyse an uydurulmaz');
    await sayim(e, iki, 2, 4, kisi.ana);
    await sayim(e, iki, 2, 5);
    await sayim(e, iki, -1, 7, kisi.ana);
    await sayim(e, iki, 1, 8, kisi.ana, 'gecmis');
    await sayim(e, son, 1, 9, kisi.ana);
    assert.deepEqual(await oku(iz), { zaman: AN(5), kimden: 'Deneme Operatör' });
  });

  test('fasonda: son duran gidiş; tamamı ters edilen gidiş sayılmaz. Öncülü fason olan fason dönüşten sonra gider', async () => {
    const e = await emir();
    const [bir, iki] = [await adim(e, 1, true), await adim(e, 2, true)];
    await fasonHareketi(bir, 'gidis', 3, 4);
    const yanlis = await fasonHareketi(bir, 'gidis', 2, 6);
    await fasonHareketi(bir, 'gidis', -2, 7, yanlis);
    assert.deepEqual(await oku({ tur: 'fasonda', id: bir }), { zaman: AN(4), kimden: 'Deneme Gönderen' });
    await fasonHareketi(bir, 'donus', 3, 10);
    assert.deepEqual(await oku({ tur: 'fasona', id: iki, emirId: e }), { zaman: AN(10), kimden: 'Deneme Gönderen' });
  });

  test('biten ürün: emrin son adımının son girişi; sevk kalemi: anı kaynağında, kişisi bırakan', async () => {
    const e = await emir();
    const [bir, iki] = [await adim(e, 1), await adim(e, 2)];
    await sayim(e, bir, 5, 9, kisi.ana);
    await sayim(e, iki, 5, 8);
    assert.deepEqual(await oku({ tur: 'emir', id: e }, AN(8)), { zaman: AN(8), kimden: 'Deneme Operatör' });
    const kalem = await ekle(
      "INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani) VALUES ('urun', 'gidis', $1, 5, now(), 'biz', $2, 'tum-isler', now())",
      [e, kisi.gonderen]);
    assert.deepEqual(await oku({ tur: 'sevk', id: kalem }, AN(11)), { zaman: AN(11), kimden: 'Deneme Gönderen' });
    const nokta = await ekle("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Nokta', 'musteri', 39.95, 32.75, $1)", [firma]);
    const isId = await ekle("INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, durum, tetiklendi, tetikleyen_kisi_id) VALUES (current_date, current_date, 'teslimat', $2, 10, 1, 'planlandi', now(), $1)", [kisi.sayan, nokta]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE id = $1', [kalem, isId]);
    assert.equal((await oku({ tur: 'sevk', id: kalem }, AN(11))).kimden, 'Deneme Operatör', 'araç işini tetikleyen');
  });

  test('raftaki yer: mal kabul eden; teslimle geldiyse gönderen (alan değil); hareketi olmayan bakiyede kişi yok', async () => {
    const s = o().sahip;
    await s.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ASG-DNM-', 0)");
    const malzeme = async (no: number): Promise<number> => (await s.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id) VALUES ($1, 'hammadde', 'ASG-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`asg-${String(no)}`, no, JSON.stringify({ id: `asg-${String(no)}`, com: { ad: 'Deneme' } }), kisi.ana]))!.no;
    const bakiye = (m: number, konum: number): Promise<number> => ekle('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, konuma_gelis) VALUES ($1, $2, 1, $3, $3)', [m, konum, AN(5)]);
    const hareket = async (m: number, tur: 'giris' | 'transfer', kaynak: number | null, hedef: number, kim: number): Promise<number> => Number((await s.tek<{ id: number }>(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ($1, pg_current_xact_id(), $5) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, giris_kaynagi, kisi_id, aciklama, zaman)
               VALUES ($1, $2, $3, $4, 1, CASE WHEN $1 = 'giris' THEN 'mal_kabul' END, $5, 'ORN 5136', $6) RETURNING id),
         x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
       SELECT id FROM h`, [tur, m, kaynak, hedef, kim, AN(5)]))!.id);
    const [kabulde, teslimli, izsiz] = [await malzeme(1), await malzeme(2), await malzeme(3)];
    await hareket(kabulde, 'giris', null, kabul, kisi.sayan);
    const h = await hareket(teslimli, 'transfer', kabul, raf, kisi.ana);
    await s.sorgu(`INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, durum, alinan, hareket_id, gonderen_kisi_id, kapatan_kisi_id, gonderim, kapanis)
      VALUES ('ORN-TS-5136', 'orn-5136', $1, 1, $2, $3, 'teslim', 1, $4, $5, $6, $7, $8)`, [teslimli, kabul, raf, h, kisi.gonderen, kisi.ana, AN(4), AN(5)]);
    assert.equal((await oku({ tur: 'bakiye', id: await bakiye(kabulde, kabul) }, AN(5))).kimden, 'Deneme Operatör');
    assert.equal((await oku({ tur: 'bakiye', id: await bakiye(teslimli, raf) }, AN(5))).kimden, 'Deneme Gönderen');
    assert.deepEqual(await oku({ tur: 'bakiye', id: await bakiye(izsiz, kabul) }, AN(5)), { zaman: AN(5), kimden: null });
  });

  // Okuyucu izi doğru kayda bağlar mı: satırın kendisi, isler() üzerinden.
  test('teslim satırı: gönderildiği an ve gönderen; 201 teslimde en yeni 200 gelir, sınır yazılır, teslim kutusunun sırası değişmez', async () => {
    const s = o().sahip;
    const mal = (await s.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'asg-1'"))!.no;
    await s.sorgu(`INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, durum, gonderen_kisi_id, gonderim)
      SELECT 'ORN-Y-' || g, 'orn-y-' || g, $1, 1, $2, $3, 'yolda', $4, $5::timestamptz + g * interval '1 minute' FROM generate_series(1, 201) g`, [mal, kabul, raf, kisi.gonderen, AN(6)]);
    const c = await kaynaktan('teslim');
    const dakika = (g: number): string => new Date(Date.parse(AN(6)) + g * 60_000).toISOString();
    assert.deepEqual([c.satirlar.length, c.sinirAsan, c.satirlar[0]?.no, c.satirlar.at(-1)?.no], [200, ['teslim'], 'ORN-Y-201', 'ORN-Y-2']);
    assert.deepEqual(an(c.satirlar[0]), { zaman: dakika(201), kimden: 'Deneme Gönderen' });
    const kutu = await o().vt.tx((db) => yoldakiGelenler(db, null, true));
    assert.deepEqual([kutu.length, kutu[0]?.no], [100, 'ORN-Y-1']);
    await s.sorgu("DELETE FROM stok_teslim WHERE no = 'ORN-Y-1'");
    assert.deepEqual((await kaynaktan('teslim')).sinirAsan, []);
    await s.sorgu("DELETE FROM stok_teslim WHERE no LIKE 'ORN-Y-%'");
  });

  test('sayım satırı: sürenin dolduğu gün, kişisiz; 201 gözde süresi en son dolan 200 gelir, hiç sayılmamış göz düşer', async () => {
    const s = o().sahip;
    const mal = (await s.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'asg-1'"))!.no;
    const gun = 45;
    await s.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.sayim-hatirlatma-gun', to_jsonb($1::int), $2)", [gun, kisi.ana]);
    await s.sorgu('UPDATE stok_konum SET son_sayim = now()');
    await s.sorgu(`WITH k AS (INSERT INTO stok_konum (depo_id, kod, tur, son_sayim) SELECT d.depo_id, 'ASG-S-' || g, 'depo_zemini', CASE WHEN g > 1 THEN '2020-01-01T08:00:00Z'::timestamptz + g * interval '1 day' END
        FROM stok_konum d, generate_series(1, 201) g WHERE d.id = $1 RETURNING id)
      INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, konuma_gelis) SELECT $2, id, 1, now(), $3 FROM k`, [kabul, mal, AN(5)]);
    const c = await kaynaktan('sayim');
    assert.deepEqual([c.satirlar.length, c.sinirAsan, c.satirlar.some((x) => x.zaman === null)], [200, ['sayim'], false]);
    assert.deepEqual(an(c.satirlar[0]), { zaman: new Date(Date.parse('2020-01-01T08:00:00Z') + (201 + gun) * 86_400_000).toISOString(), kimden: null });
    await s.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.sayim-hatirlatma-gun'");
    const kapali = await kaynaktan('sayim');
    assert.deepEqual([kapali.satirlar.length, kapali.sinirAsan], [0, []], 'hatırlatma kapalıyken sınır uyarısı da çıkmaz');
    await s.sorgu("DELETE FROM stok_bakiye WHERE konum_id IN (SELECT id FROM stok_konum WHERE kod LIKE 'ASG-S-%')");
  });

  test('biten ürün satırı: hazır olduğu an ve son girişi yapan; bırakılınca bırakan', async () => {
    const s = o().sahip;
    const kalemAc = (e: number, serbest: string | null): Promise<number> => ekle(
      "INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, hazir_zamani, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani) VALUES ('urun', 'gidis', $1, 5, '2026-12-09T08:00:00Z', $2::timestamptz, CASE WHEN $2::timestamptz IS NOT NULL THEN 'biz' END, $3, 'tum-isler', now())", [e, serbest, kisi.gonderen]);
    // Kalem ve emir kimliği farklı olmalı ki yanlış kimlik okunursa test düşsün.
    await emir(); await emir(); await emir();
    const [biten, birakilan] = [await emir(), await emir()];
    for (const e of [biten, birakilan]) await sayim(e, await adim(e, 1), 5, 8);
    const [k1, k2] = [await kalemAc(biten, null), await kalemAc(birakilan, AN(10))];
    assert.notEqual(k1, biten); assert.notEqual(k2, birakilan);
    const c = await kaynaktan('urun-sevki');
    assert.deepEqual(an(c.satirlar.find((x) => x.emir?.id === biten)), { zaman: AN(9), kimden: 'Deneme Operatör' });
    // 5416: bırakılan kalem araç beklerken de gönderim listesindedir.
    assert.equal(c.satirlar.some((x) => x.emir?.id === birakilan), false);
    assert.deepEqual(an((await kaynaktan('sevk')).satirlar.find((x) => x.emir?.id === birakilan)), { zaman: AN(10), kimden: 'Deneme Gönderen' });
    await s.sorgu('DELETE FROM sevkiyat_bekleyen WHERE id = ANY($1::int[])', [[k1, k2]]);
  });

  test('sevk satırı: araç işini tetikleyen; sayım farkı satırı: sayan', async () => {
    const s = o().sahip;
    const e = await emir();
    const nokta = (await s.tek<{ id: number }>('SELECT id FROM sevkiyat_noktasi ORDER BY id LIMIT 1'))!.id;
    const isId = await ekle("INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, durum, tetiklendi, tetikleyen_kisi_id) VALUES (current_date, current_date, 'teslimat', $2, 10, 1, 'planlandi', $3, $1)", [kisi.gonderen, nokta, AN(11)]);
    const kalem = await ekle("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, serbest_zamani, tasima, is_id) VALUES ('urun', 'gidis', $1, 5, $2, 'biz', $3)", [e, AN(10), isId]);
    assert.deepEqual(an((await kaynaktan('sevk')).satirlar.find((x) => x.emir?.id === e)), { zaman: AN(11), kimden: 'Deneme Gönderen' });
    await s.sorgu('DELETE FROM sevkiyat_bekleyen WHERE id = $1', [kalem]);
    const mal = (await s.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'asg-3'"))!.no;
    const fark = await ekle('INSERT INTO stok_sayim_farki (konum_id, malzeme_id, sistem_miktar, sayilan_miktar, sayan_kisi_id) VALUES ($1, $2, 1, 3, $3)', [kabul, mal, kisi.sayan]);
    assert.deepEqual((await kaynaktan('sayim-farki')).satirlar.map((x) => x.kimden), ['Deneme Operatör']);
    await s.sorgu('DELETE FROM stok_sayim_farki WHERE id = $1', [fark]);
  });

  test('fason satırları: gidecek parça son üretimle, firmadaki parça gidişle', async () => {
    const e = await emir();
    const [bir, fason] = [await adim(e, 1), await adim(e, 2, true)];
    await sayim(e, bir, 3, 5);
    await fasonHareketi(fason, 'gidis', 1, 6);
    const l = (await kaynaktan('fasona')).satirlar.filter((x) => x.emir?.id === e);
    assert.deepEqual(l.map(an), [{ zaman: AN(6), kimden: 'Deneme Gönderen' }, { zaman: AN(5), kimden: 'Deneme Operatör' }]);
  });

  test('parça satırı: bakiyeyi yerine getiren', async () => {
    const s = o().sahip;
    const mal = (await s.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'asg-1'"))!.no;
    const e = await emir();
    await s.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [e, mal]);
    await adim(e, 1);
    const parti = await ekle("INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, 'ORN-L-1', $2, $3)", [mal, e, kisi.ana]);
    await s.sorgu(`WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
        h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, hedef_konum_id, miktar, giris_kaynagi, kisi_id, aciklama, zaman) VALUES ('giris', $1, $4, 'giris', $2, 1, 'mal_kabul', $3, 'ORN 5136', $5) RETURNING id),
        x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f) SELECT id FROM h`, [mal, kabul, kisi.gonderen, parti, AN(7)]);
    await s.sorgu("INSERT INTO stok_bakiye (malzeme_id, parti_id, konum_id, miktar, kalite_durumu, ilk_giris, konuma_gelis) VALUES ($1, $2, $3, 1, 'karar_bekliyor', $4, $4)", [mal, parti, kabul, AN(7)]);
    assert.deepEqual((await kaynaktan('parca')).satirlar.map(an), [{ zaman: AN(7), kimden: 'Deneme Gönderen' }]);
    await s.sorgu('DELETE FROM stok_bakiye WHERE parti_id = $1', [parti]);
  });

  test('rafa, istek ve toplama satırı: mal kabul eden, isteyen ve listeyi açan', async () => {
    const s = o().sahip;
    const mal = (await s.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'asg-1'"))!.no;
    await s.sorgu("INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id, acilis) VALUES ('ORN-I-1', 'orn-i-1', $1, 1, $2, $3)", [mal, kisi.gonderen, AN(12)]);
    await s.sorgu("INSERT INTO stok_toplama (no, ad, kisi_id, acilis) VALUES ('ORN-T-1', 'Deneme', $1, $2)", [kisi.sayan, AN(13)]);
    const rafa = (await kaynaktan('rafa')).satirlar;
    const bakiyesi = async (kimlik: string): Promise<IsSatiri | undefined> => {
      const b = (await s.tek<{ id: number }>('SELECT b.id::int AS id FROM stok_bakiye b JOIN malzeme_katalog_karti m ON m.no = b.malzeme_id WHERE m.kimlik = $1', [kimlik]))!.id;
      return rafa.find((x) => x.anahtar === `rafa:${String(b)}`);
    };
    assert.deepEqual(an(await bakiyesi('asg-1')), { zaman: AN(5), kimden: 'Deneme Operatör' });
    assert.deepEqual(an(await bakiyesi('asg-2')), { zaman: AN(5), kimden: 'Deneme Gönderen' });
    assert.deepEqual(an((await kaynaktan('istek')).satirlar[0]), { zaman: AN(12), kimden: 'Deneme Gönderen' });
    assert.deepEqual(an((await kaynaktan('toplama')).satirlar[0]), { zaman: AN(13), kimden: 'Deneme Operatör' });
    await s.sorgu("DELETE FROM stok_malzeme_istegi WHERE no = 'ORN-I-1'");
    await s.sorgu("DELETE FROM stok_toplama WHERE no = 'ORN-T-1'");
  });

  test('sınır: 201 lotta son gelen 200 gelir, en eskisi düşer ve tür sınırı aşan listesine girer; 200 lotta uyarı yok', async () => {
    const s = o().sahip;
    await s.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ASG-SNR-', 0)");
    await s.sorgu(`WITH m AS (INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
        SELECT 'asg-snr-' || g, 'hammadde', 'ASG-SNR-', g, 'aktif', jsonb_build_object('id', 'asg-snr-' || g, 'com', jsonb_build_object('ad', 'Deneme')), $1, $1 FROM generate_series(1, 201) g RETURNING no, sira_no)
      INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, konuma_gelis) SELECT no, $2, 1, now(), '2026-12-20T00:00:00Z'::timestamptz + sira_no * interval '1 minute' FROM m`, [kisi.ana, kabul]);
    // Önceki testin bakiyeleri sayıyı bozmasın.
    await s.sorgu("DELETE FROM stok_bakiye WHERE konuma_gelis < '2026-12-20'");
    const c = await kaynaktan('rafa');
    assert.equal(c.satirlar.length, 200);
    assert.deepEqual(c.sinirAsan, ['mal_kabul']);
    const enYeni = Date.parse('2026-12-20T00:00:00Z') + 201 * 60_000;
    assert.deepEqual([Date.parse(c.satirlar[0]!.zaman!), Date.parse(c.satirlar.at(-1)!.zaman!)], [enYeni, enYeni - 199 * 60_000]);
    await s.sorgu("DELETE FROM stok_bakiye WHERE konum_id = $1 AND konuma_gelis = '2026-12-20T00:01:00Z'", [kabul]);
    const tam = await kaynaktan('rafa');
    assert.deepEqual([tam.satirlar.length, tam.sinirAsan], [200, []]);
  });

  test('sınır: 201 açık istekte ve 201 açık toplamada tür sınırı aşan listesine girer; 200 kayıtta girmez', async () => {
    const s = o().sahip;
    const mal = (await s.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'asg-snr-1'"))!.no;
    await s.sorgu("INSERT INTO stok_malzeme_istegi (no, kaynak_kimligi, malzeme_id, miktar, kisi_id) SELECT 'ORN-SNR-' || g, 'orn-snr-' || g, $1, 1, $2 FROM generate_series(1, 201) g", [mal, kisi.ana]);
    await s.sorgu("INSERT INTO stok_toplama (no, ad, kisi_id) SELECT 'ORN-SNR-' || g, 'Deneme', $1 FROM generate_series(1, 201) g", [kisi.ana]);
    const asan = async (kaynak: 'istek' | 'toplama') => (await kaynaktan(kaynak)).sinirAsan;
    assert.deepEqual([await asan('istek'), await asan('toplama')], [['istek'], ['transfer']]);
    await s.sorgu("DELETE FROM stok_malzeme_istegi WHERE no = 'ORN-SNR-1'");
    await s.sorgu("DELETE FROM stok_toplama WHERE no = 'ORN-SNR-1'");
    const fazla = async (t: string) => (await s.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`))!.n;
    assert.deepEqual([await fazla('stok_malzeme_istegi'), await fazla('stok_toplama')], [200, 200]);
    assert.deepEqual([await asan('istek'), await asan('toplama')], [[], []]);
  });

  test('menü sayacı kimden ve ne zaman okumaz; liste okur', async () => {
    const satir = { anahtar: 'rafa:1', tur: 'mal_kabul' as const, no: 'ORN', ozet: '', malzeme: null, miktar: null, birim: null, nereden: null, nereye: null, aciklama: '', durum: '', ton: 'bilgi' as const,
      zaman: AN(5), eylemler: [], gelis: [{ tur: 'bakiye' as const, id: 1 }] };
    const kaynaklar = { ...bosKaynaklar, rafa: () => Promise.resolve([satir]) };
    const kosulan = async (is: (db: Db) => Promise<unknown>): Promise<boolean> => {
      const sorgular: string[] = [];
      await o().vt.tx((db) => is({ ...db, sorgu: ((sql: string, p?: unknown[]) => { sorgular.push(sql); return db.sorgu(sql, p); }) as Db['sorgu'] }));
      return sorgular.some((q) => q.includes('gonderen_kisi_id AS kisi'));
    };
    assert.equal(await kosulan((db) => isler(db, yonetici, kaynaklar)), true);
    assert.equal(await kosulan(async (db) => { assert.equal((await menuSayaclari(db, yonetici, undefined, kaynaklar))['is-kutusu'], 1); }), false);
  });

  test('okunamazsa iş listesi düşmez: satır bildiği anla, kişisiz gelir ve günlüğe yazılır', async () => {
    const uyarilar: string[] = [];
    const bozuk = { sorgu: () => Promise.reject(new Error('deneme')), tek: () => Promise.reject(new Error('deneme')) } as unknown as Db;
    const gunluk = { uyar: (m: string) => { uyarilar.push(m); } } as unknown as NonNullable<Parameters<typeof gelisleriOku>[2]>;
    assert.deepEqual(await gelisleriOku(bozuk, [{ zaman: AN(5), gelis: [{ tur: 'siparis', id: 1 }] }, { zaman: null }], gunluk), [{ zaman: AN(5), kimden: null }, { zaman: null, kimden: null }]);
    assert.equal(uyarilar.length, 1);
  });
});
