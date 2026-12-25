import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { sayimYap } from './servis/hareket.ts';
import { aktifKonum, bakiyeDegistir } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

// 4968: aşınmış ve bilemedeki takım kullanılabilir stok değildir. "Şu türlerin dışındaki yerler" diye yazılmış sorgular
// yeni türü kendiliğinden içeri alırdı; her biri burada denenir.
describe('takım bileme yerleri Stok\'un hesaplarına girmez (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisi = 0; let malzeme = 0; let emir = 0; let istasyonKonumu = 0;
  const yerler: Record<string, number> = {};
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  const girisYaz = (db: Db, konum: number, miktar: number, parti: number | null): Promise<unknown> => db.sorgu(
    `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $4) RETURNING id),
       h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi, parti_id, parti_secimi) VALUES ('giris', $1, $2, $3, $4, 'mal_kabul', $5, $6) RETURNING id)
     INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f RETURNING hareket_id`, [malzeme, konum, String(miktar), kisi, parti, parti === null ? null : 'giris']);

  before(async () => {
    ortam = await testVeritabaniKur('takim_yeri');
    const { sahip, vt } = ortam;
    kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme kişi', kullaniciAdi: 'takim-yeri', parola: 'dogru-parola-1' }));
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TKM-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tkm-yer', 'sarf', 'TKM-', 1, 'aktif', '{"id":"tkm-yer","com":{"ad":"Deneme takım"}}', $1, $1) RETURNING no`, [kisi]))!.no;
    const im = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TYR-IM', 'Deneme merkezi') RETURNING id"))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('TYR-IST', 'Deneme tezgâhı', $1, true) RETURNING id", [im]))!.id;
    const konumAc = async (kod: string, tur: string): Promise<number> => (await sahip.tek<{ id: number }>(
      `INSERT INTO stok_konum (depo_id, kod, tur, ad, bolme_no, kat_no, istasyon_id)
       SELECT id, $1, $2, 'Bilemecilik ' || $1, CASE WHEN $2 = 'raf_gozu' THEN 1 END, CASE WHEN $2 = 'raf_gozu' THEN 1 END, $3 FROM stok_depo WHERE kod = 'ANA' RETURNING id`,
      [kod, tur, tur === 'istasyon' ? ist : null]))!.id;
    for (const tur of ['raf_gozu', 'bileme_bekler', 'bilemede']) yerler[tur] = await konumAc(`TYR-${tur.replace('_', '-').toUpperCase()}`, tur);
    istasyonKonumu = await konumAc('IST-TYR', 'istasyon');
    emir = (await sahip.tek<{ id: number }>("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-ORN-TYR', 'Deneme parça', 5, $1, $2) RETURNING id", [ist, kisi]))!.id;
    for (const [tur, miktar] of [['raf_gozu', 1], ['bileme_bekler', 3], ['bilemede', 2]] as const) {
      await vt.tx(async (db) => {
        await girisYaz(db, yerler[tur]!, miktar, null);
        await bakiyeDegistir(db, { malzemeId: malzeme, konumId: yerler[tur]!, partiId: null, kaliteDurumu: 'serbest', fark: BigInt(miktar) * 1000n, ilkGiris: '2026-12-01T08:00:00Z' });
      });
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('üretim girdisi, rezerve edilebilir toplam ve sevk yalnız raftaki adedi görür', async () => {
    const raf = [yerler['raf_gozu']];
    assert.deepEqual((await sorgular.uretimGirdiKaynaklari(o().vt, malzeme, null, istasyonKonumu, emir)).map((x) => x.konumId), raf);
    assert.deepEqual((await sorgular.uretimGirdiKaynaklari(o().vt, malzeme, null, istasyonKonumu, emir, true, true)).map((x) => x.konumId), raf);
    assert.equal(Number(await sorgular.statuToplami(o().vt, malzeme, null)), 1);
    assert.deepEqual((await sorgular.malzemeninSevkBakiyeleri(o().vt, malzeme)).map((x) => x.konumId), raf);
  });

  test('ada göre yer aramada ve kaliteden dönüş yerlerinde bu iki yer çıkmaz', async () => {
    assert.deepEqual((await sorgular.adiGecenKonumlar(o().vt, 'bilemecilik')).map((x) => x.id), [yerler['raf_gozu']]);
    const donus = (await sorgular.karantinaDisiKonumlar(o().vt)).map((x) => x.id);
    assert.ok(donus.includes(yerler['raf_gozu']!));
    assert.ok(!donus.includes(yerler['bileme_bekler']!) && !donus.includes(yerler['bilemede']!));
  });

  test('sayım listesinde bu iki yer durur, ama satırı emre ayrılmış sayılmaz', async () => {
    const satirlar = (await sorgular.sayimListesiBakiyeleri(o().vt)).filter((s) => s.malzemeId === malzeme).map((s) => [s.konumKod, Number(s.miktar), s.ayrilabilir]);
    assert.deepEqual(satirlar, [['TYR-BILEME-BEKLER', 3, false], ['TYR-BILEMEDE', 2, false], ['TYR-RAF-GOZU', 1, true]]);
  });

  test('bu iki yer sayılır, ama ortak konum denetimi genel yazma yollarına kapalı tutar', async () => {
    const sayan = { id: kisi, ad: 'Deneme kişi', islemler: ['stok.sayim'] } as never;
    for (const [tur, sayilanMiktar] of [['bileme_bekler', '3'], ['bilemede', '2']] as const) {
      const konumId = yerler[tur]!;
      const c = await o().vt.tx((db) => sayimYap(db, sayan, { konumId, satirlar: [{ malzemeId: malzeme, partiId: null, sayilanMiktar }] } as never));
      assert.deepEqual(c.hareketIdler, []);
      await assert.rejects(o().vt.tx((db) => aktifKonum(db, konumId, 'konumId')), /yalnız Takımhane ekranından taşınır/);
    }
  });

  test('stok değerinde fason değil, diğer grubunda görünür', async () => {
    const gruplar = (await sorgular.degerGrubuMalzemeToplamlari(o().vt, [malzeme])).map((g) => [g.grup, Number(g.toplam)]);
    assert.deepEqual(gruplar, [['diger', 5], ['kullanilabilir', 1]]);
  });

  test('emrin lotu bu yerlerdeyse emrin parça yerlerinde ve sevkinde görünmez', async () => {
    const { sahip, vt } = o();
    const parti = (await sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, 'ORN-TYR-LOT', $2, $3) RETURNING id", [malzeme, emir, kisi]))!.id;
    for (const tur of ['raf_gozu', 'bileme_bekler', 'bilemede']) {
      await vt.tx(async (db) => {
        await girisYaz(db, yerler[tur]!, 1, parti);
        await bakiyeDegistir(db, { malzemeId: malzeme, konumId: yerler[tur]!, partiId: parti, kaliteDurumu: 'serbest', fark: 1000n, ilkGiris: '2026-12-01T08:00:00Z' });
      });
    }
    const raf = [yerler['raf_gozu']];
    assert.deepEqual((await sorgular.emirlerinParcaYerleri(vt, [emir])).map((x) => x.konumId), raf);
    assert.deepEqual((await sorgular.emrinSevkBakiyeleri(vt, malzeme, emir)).map((x) => x.konumId), raf);
  });
});
