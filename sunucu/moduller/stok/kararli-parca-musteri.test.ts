// 5597 ile 5459 birlikte: kararı verilen hatalı parça müşterinin lotundaysa sonuç bizim lottakiyle aynıdır ve mal müşterinin kalır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { ACIK, type Alinca, ayiklamaOrtami, type Dizi } from './ayiklanan-lot-ortak.test.ts';
import { musteriPartisiOrtami } from './musteri-partisi-ortak.test.ts';

describe('kararı verilen parça müşterinin lotunda (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { t, olcul } = ayiklamaOrtami('stok_kararli_parca_musteri');
  let no = 0, firma = 0, alis = 0;
  const alinca: Alinca = async (isler, parti) => {
    const kisi = (await t.kisi('yonetici')).id;
    alis = parti;
    firma = await t.ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`ORN Müşteri ${String(no += 1)}`, kisi]);
    const proje = await t.ekle('INSERT INTO projeler_proje (kod, ad, firma_id, olusturan_id) VALUES ($1, $1, $2, $3) RETURNING id', [`ORN.KM${String(no)}`, firma, kisi]);
    for (const e of isler) await t.o().sahip.sorgu('UPDATE uretim_emri SET proje_id = $2, siparis_satiri_id = NULL WHERE id = $1', [e.id, proje]);
    await t.o().sahip.sorgu('INSERT INTO stok_parti_sahibi (parti_id, sahip_firma_id, kisi_id) VALUES ($1, $2, $3)', [parti, firma, kisi]);
  };
  const DIZILER: readonly Dizi[] = [
    ['R8 H3 dK3 K5', '8/0/0 5'], ['M3 R8 H2 dK2 K6', { acik: '8/0/0 3', kapali: '8/0/0 6' }], ['M3 R8 H2 dS2 K6', { acik: '6/2/0 3', kapali: '6/2/0 6' }], ['M3 R8 H2 dR2 K6', { acik: '6/0/2 3', kapali: '6/0/2 6' }], ['M3 H3 R5 dK3 K5', { acik: '8/0/0 2', kapali: '8/0/0 5' }],
    ['M3 H2 R6 dS2', { acik: '3/2/3', kapali: '0/2/6' }], ['R6 H4 H4 dK4 dK4', '8/0/0'], ['A3 R8 H2 dK2 K6 aK Y6 Y8', '8/0/0 0,5,yok', ACIK], ['A5 H1 aK dK1', '8/0/0'],
  ];
  for (const lotlu of [true, false]) test(`sayılmış parçanın kararı (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (const d of DIZILER) {
      await olcul(lotlu, d, { alinca });
      const s = await t.o().vt.tek<{ onun: number; hepsi: number }>(
        `SELECT coalesce(sum(b.miktar) FILTER (WHERE s.sahip_firma_id = $2), 0)::float AS onun, sum(b.miktar)::float AS hepsi FROM stok_bakiye b LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
          WHERE b.malzeme_id = $1 AND b.statu_id IS NOT NULL AND b.miktar > 0 AND b.parti_id >= $3`, [t.yer.hm, firma, alis]);
      assert.deepEqual(s, { onun: 8, hepsi: 8 }, d[0]);
    }
  });
});

// İlk operasyonda ayrılan parça ham maddenin kendisidir: hak ve müşteri süzgeci burada birlikte işler.
describe('ilk operasyonda kararı verilen parça müşterinin lotunda (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { basla, denge, depodan, elleGonder, gitti, hataliAyir, hepsiAlindi, kisi, kolAyir, kur, musterisi, o, say, tx, yer, ayir } = musteriPartisiOrtami('stok_kararli_ilk_musteri');
  const sahipli = async (): Promise<(string | number | null)[][]> => (await o().sahip.sorgu<{ f: number | null; k: string; s: boolean; m: number }>(
    `SELECT s.sahip_firma_id AS f, b.kalite_durumu AS k, b.statu_id IS NOT NULL AS s, sum(b.miktar)::float8 AS m FROM stok_bakiye b LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1 NULLS FIRST, 3, 2`, [yer.hm])).map((x) => [x.f, x.s ? 'işlenmiş' : 'ham', x.k, x.m]);
  for (const acik of [true, false]) for (const [ad, bolunmus, degisen] of [['tek iş', false, false], ['bölünmüş iş', true, false], ['müşterisi sonradan değişen iş', false, true]] as const) {
    // Kapalı ayarda müşterisi değişen işin kararı bugün de reddedilir ("yeniden sayın"); stok değişmez.
    if (degisen && !acik) continue;
    test(`${ad} (üretim lotu akışı ${acik ? 'açık' : 'kapalı'})`, async () => {
      await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', $1::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik)]);
      const { a, b, a1, a2, anin, stokIsi } = await kur();
      gitti(await elleGonder(depodan(a1, anin, 10)));
      await hepsiAlindi();
      await basla(a1.id);
      await say(a1.id, 4);
      if (bolunmus) await kolAyir(a1.id, 2, 30, 1, a1.ist);
      const k = await hataliAyir(a1.id, 2);
      // Ayrılmamış mal kalmaz: kararı verilen parça onu aramaz, kendisidir.
      await ayir(a2, 60);
      await ayir(stokIsi, 40);
      if (degisen) for (const e of await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE $1 IN (id, ust_emir_id)', [a1.id])) await musterisi({ ...a1, id: e.id }, b);
      const y = await kisi('yonetici');
      const { uyari } = await tx((db) => hataliKarariVer(db, y, k.kayit, { karar: 'kabul', not: 'ORN not', ncrKimlik: null }));
      assert.match(uyari ?? '', degisen ? /başka müşterinin işi\. · lot \S+ kartı basılsın$/ : /^(lot \S+ kartı basılsın)?$/);
      assert.deepEqual(await sahipli(), [[null, 'ham', 'serbest', 40], [a, 'ham', 'serbest', 54], [a, 'işlenmiş', 'serbest', 6]]);
      await denge();
    });
  }
});
