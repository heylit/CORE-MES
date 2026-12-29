import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BakilacakIs } from '#paylasilan/sozlesme/stok.ts';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { eksiKapanisiNotu } from './kurallar.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5577: sorgunun hareketleri ayırdığı yerler. Düzeltmeler (5576, 5586) kurulmadan önceki kayıtlar elle kurulur; veriler uydurmadır.
describe('5577 geri dönen ve eksik alınan ham madde: sorgunun ayrımları (gerçek PostgreSQL)', () => {
  const { adimaSay, alindi, basla, ekle, emirAc, gonder, kisi, o, tx, yer, yeniFreze } = uygunsuzlukKarariOrtami('stok_bakilacak_donen');
  let sira = 0;
  const liste = async (e: Emir): Promise<[string, number | null][]> => (await o().vt.okumaTx((db) => bakilacakIsleriHesapla(db)))
    .filter((s: BakilacakIs) => s.emirId === e.id).map((s): [string, number | null] => [s.neden, s.miktar === null ? null : Number(s.miktar)]).sort();
  async function kur() {
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
    await yeniFreze();
    const raf = await ekle(`INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'ORN-RD${String(++sira)}', 'ORN raf', 'depo_zemini' FROM stok_depo RETURNING id`);
    const e = await emirAc(20, { hamYeri: { id: 0, konum: raf, makine: 0 } }), malzemeId = yer.hm, kisiId = (await kisi('yonetici')).id;
    await basla(e.id);
    const lotlu = async (konumId: number): Promise<number> => (await o().vt.tek<{ p: number }>(`SELECT b.parti_id::int AS p FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.miktar > 0 AND r.lot_no IS NOT NULL ORDER BY p.id DESC LIMIT 1`, [malzemeId, konumId]))!.p;
    const yola = (miktar: number, partiId: number, geri = false) => gonder(e, miktar, { statuId: null, partiId, kaynak: { konumId: geri ? e.ist.konum : raf }, hedef: { konumId: geri ? raf : e.ist.konum } });
    const git = async (miktar: number, partiId: number, geri = false, alinan = miktar): Promise<{ parti: number; no: string }> => {
      const g = await yola(miktar, partiId, geri);
      await alindi(g, alinan);
      return (await o().vt.tek<{ parti: number; no: string }>('SELECT parti_id::int AS parti, no FROM stok_teslim WHERE id = $1', [g.id]))!;
    };
    // Eski kodun yazdığı taşıma: raftan istasyona, verilen açıklamayla.
    const tasi = (miktar: number, partiId: number, aciklama: string) => tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'transfer', aciklama, malzemeId, partiId, partiSecimi: 'kisi', miktar: String(miktar), kisiId, uretimEmriId: e.id, kaynakKonumId: raf, kaynakKaliteDurumu: 'serbest', hedefKonumId: e.ist.konum, hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { malzemeId, partiId, kaliteDurumu: 'serbest', statuId: null, konumId: raf, fark: BigInt(miktar) * -1000n });
      await bakiyeDegistir(db, { malzemeId, partiId, kaliteDurumu: 'serbest', statuId: null, konumId: e.ist.konum, fark: BigInt(miktar) * 1000n });
    });
    const gitDon = async (): Promise<number> => { await git(5, e.parti); await git(5, await lotlu(e.ist.konum), true); return lotlu(raf); };
    return { e, raf, lotlu, yola, git, tasi, gitDon };
  }

  test('teslim yoldayken açılan eksi dönenden beklenmez', async () => {
    const { e, yola, gitDon } = await kur();
    await gitDon();
    const g = await yola(1, e.parti);
    await adimaSay(e, 10, 4);
    await alindi(g, 1);
    assert.deepEqual(await liste(e), [], 'gönderildikten sonra açılan eksi gelen parçadan kapanır');
  });
  test('başka alıştan gelen malzeme dönenin eksisini doğurmaz', async () => {
    const { e, tasi, gitDon } = await kur();
    await gitDon();
    await adimaSay(e, 10, 4);
    const baska = await emirAc(20, { hamYeri: { id: 0, konum: (await o().vt.tek<{ k: number }>('SELECT max(id)::int AS k FROM stok_konum WHERE kod = $1', [`ORN-RD${String(sira)}`]))!.k, makine: 0 } });
    assert.notEqual(baska.parti, e.parti);
    await tasi(1, baska.parti, 'Teslim ORN-TS-8');
    assert.deepEqual(await liste(e), []);
    await tasi(1, e.parti, 'Teslim ORN-TS-7');
    assert.deepEqual((await liste(e)).map((x) => x[0]), ['donen-malzeme'], 'kendi alışından gelince listelenir');
  });
  test('ikisi birden: eksik teslimden düşülen, dönenden kapanmış sayılmaz', async () => {
    const { e, git, tasi, gitDon } = await kur();
    await gitDon();
    const t = await git(4, e.parti, false, 1);
    await adimaSay(e, 10, 5);
    await tasi(1, e.parti, 'Teslim ORN-TS-9');
    assert.deepEqual(await liste(e), [['donen-malzeme', 3]]);
    await tasi(2, t.parti, eksiKapanisiNotu(t.no, null));
    assert.deepEqual(await liste(e), [['donen-malzeme', 3], ['eksik-teslim', 2]]);
  });
  test('dönen lotun bölünen parçası da dönendir', async () => {
    const { e, git, tasi, gitDon } = await kur();
    const lot = await gitDon();
    const t = await git(3, lot, false, 1);
    assert.notEqual(t.parti, lot);
    await tasi(2, t.parti, eksiKapanisiNotu(t.no, null));
    assert.deepEqual(await liste(e), []);
  });
});
