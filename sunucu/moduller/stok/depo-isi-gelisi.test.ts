import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Db } from '#cekirdek/db.ts';
import type { IsGelisIzi, IsGelisi } from './kurallar.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { gelisleriOku } from './servis/is-gelisi.ts';

// 5136 (kullanıcı 25.12): Depo işlerinde "kimden, ne zaman". Her işin anı ve kişisi kaydın sahibinden okunur; kayıt yoksa boş kalır.
// Veriler uydurmadır.
const AN = (gun: number): string => `2026-12-${String(gun).padStart(2, '0')}T08:00:00.000Z`;

describe('5136: depo işinin gelişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let ist = 0, tip = 0, firma = 0, kabul = 0, raf = 0, sira = 0;
  const kisi = { ana: 0, gonderen: 0, sayan: 0 };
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
    const im = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ASGM', 'Deneme merkezi')", []);
    ist = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ASGI', 'Deneme', $1, true)", [im]);
    tip = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Fasoncu', 'tedarikci', $1)", [kisi.ana]);
    kabul = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    raf = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ASG-ZEMIN', 'depo_zemini' FROM stok_konum WHERE id = $1", [kabul]);
  });
  after(async () => { await ortam?.kaldir(); });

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

  test('okunamazsa iş listesi düşmez: satır bildiği anla, kişisiz gelir ve günlüğe yazılır', async () => {
    const uyarilar: string[] = [];
    const bozuk = { sorgu: () => Promise.reject(new Error('deneme')), tek: () => Promise.reject(new Error('deneme')) } as unknown as Db;
    const gunluk = { uyar: (m: string) => { uyarilar.push(m); } } as unknown as NonNullable<Parameters<typeof gelisleriOku>[2]>;
    assert.deepEqual(await gelisleriOku(bozuk, [{ zaman: AN(5), gelis: [{ tur: 'siparis', id: 1 }] }, { zaman: null }], gunluk), [{ zaman: AN(5), kimden: null }, { zaman: null, kimden: null }]);
    assert.equal(uyarilar.length, 1);
  });
});
