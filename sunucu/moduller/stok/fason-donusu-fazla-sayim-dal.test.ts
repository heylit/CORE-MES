import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';

// 5481'in öncüllü, dallı ve birleşmeli rotası (düz rota fason-donusu-fazla-sayim.test.ts'te): 6 parça, 2'si kısmi fasonda, içerideki 4'ü payından
// fazla sayılmış. Dönen parçanın hepsi yeni hâle geçer ya da ürüne girer; öteki dalın parçası değişmez. Veriler uydurmadır (ORN-).
const ROTALAR: Record<'öncüllü' | 'dallı' | 'birleşme' | 'iki dalı aynı kart olan birleşme', { op: number; once: number[]; adimlar: DalAdimi[] }> = {
  öncüllü: { op: 20, once: [10], adimlar: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }] },
  dallı: { op: 20, once: [10, 30], adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [20, 30] }] },
  birleşme: { op: 50, once: [10, 20], adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 20] }, { op: 60, oncul: [50] }] },
  'iki dalı aynı kart olan birleşme': { op: 50, once: [10, 20], adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '4' }, { op: 20, dal: 'B', oncul: [], ham: '1' }, { op: 50, oncul: [10, 20] }, { op: 60, oncul: [50] }] },
};

describe('fason dönüşü, içerideki kısım fazla sayılmışken: dallı ve birleşmeli rota (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const t = fasonOrtami('stok_fason_donus_fazla_dal');
  const { o } = t;
  type Satir = [kart: string, hal: number | null, yer: string, kalite: string, lot: 'lotlu' | 'lotsuz', miktar: number];
  const satirlar = async (x: FasonIsi, urun: number, ikinci: number, yerler: readonly string[]): Promise<Satir[]> => (await o().sahip.sorgu<{ k: string; s: number | null; y: string; q: string; l: boolean; m: number }>(
    `SELECT CASE b.malzeme_id WHEN $1 THEN 'hammadde' WHEN $2 THEN 'ikinci' ELSE 'ürün' END AS k, split_part(s.kaynak_adim, '-o', 2)::int AS s, y.tur AS y, b.kalite_durumu AS q, b.parti_id IS NOT NULL AS l, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b JOIN stok_konum y ON y.id = b.konum_id LEFT JOIN recete_rota_statu s ON s.id = b.statu_id
      WHERE b.malzeme_id IN ($1, $2, $3) AND y.tur = ANY($4) AND b.miktar <> 0 GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 2, 3, 4, 5`, [x.k.ham, ikinci, urun, [...yerler]])).map((r) => [r.k, r.s, r.y, r.q, r.l ? 'lotlu' : 'lotsuz', r.m]);

  // İçerideki kısım 4 yerine 6 sayılır; 2 parça firmadadır.
  const kur = async (ad: keyof typeof ROTALAR, lotlu: boolean) => {
    const r = ROTALAR[ad];
    await t.karantinaAc();
    t.kanalSec('terminal');
    const k = await t.kur({ adet: 6, stok: '100', adimlar: r.adimlar });
    if (lotlu) for (const m of [k.ham, k.ikinci]) await o().sahip.sorgu(
      "WITH p AS (INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 'ORN-L-' || $1::int, $2) RETURNING id) UPDATE stok_bakiye SET parti_id = (SELECT id FROM p) WHERE malzeme_id = $1", [m, t.yonetici()]);
    for (const op of r.once) await t.say(k.id, 6, 0, op);
    const firma = await t.fasonFirmasi();
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${k.id}/is-emirleri/${await t.adimi(k.id, r.op)}/kismi-fason`, { adet: 2, firmaId: firma, surum: await t.surum(k.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = (await o().sahip.tek<{ id: number; urun: number }>('SELECT id, malzeme_no AS urun FROM uretim_emri WHERE ust_emir_id = $1', [k.id]))!;
    const x: FasonIsi = { k: { ...k, id: kol.id }, firma, isEmriId: await t.adimi(kol.id, r.op) };
    assert.equal(await t.gidis(x, 2), 0);
    await t.basla(k.id, r.op);
    await t.sayimYaz(k.id, 6);
    return { k, kol, x };
  };

  for (const ad of ['öncüllü', 'dallı', 'birleşme', 'iki dalı aynı kart olan birleşme'] as const) test(`${ad} rota, 3 fazla sayım, parça parça dönüş`, async () => {
    const { k, kol, x } = await kur(ad, true);
    const oteki = async () => (await satirlar(x, kol.urun, k.ikinci, ['istasyon'])).filter((s) => s[0] === 'ikinci');
    const once = await oteki();
    const donen = ad.includes('birleşme') ? { ...x, k: { ...x.k, ham: kol.urun } } : x;
    const donenler = (n: number, yer: string, kalite: string): Satir[] => [ad.includes('birleşme') ? ['ürün', 50, yer, kalite, 'lotlu', n] : ['hammadde', 20, yer, kalite, 'lotlu', n * 5]];
    const donusYeri = () => satirlar(x, kol.urun, k.ikinci, ['karantina', 'kabul']);
    for (const n of [1, 2]) {
      await t.donusYazildi(donen, 1);
      assert.deepEqual(await donusYeri(), donenler(n, 'karantina', 'karar_bekliyor'));
    }
    assert.deepEqual(await oteki(), once);
    await t.fasonKarari(donen, { serbest: 2 });
    assert.deepEqual(await donusYeri(), donenler(2, 'kabul', 'serbest'));
  });

  for (const parcalar of [[2], [1, 1]]) test(`dallı rota, kontrolsüz dönüş (${parcalar.join(' + ')}), kabulde başka işin eksisi: dönen lotsuz parçalar çevrilir, eksi yerinde kalır`, async () => {
    const { k, kol, x } = await kur('dallı', false);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET donus_kontrolu = 'adet_hasar' WHERE id = $1", [x.isEmriId]);
    const baska = await t.kur({ adet: 6, stok: '100', adimlar: ROTALAR.dallı.adimlar });
    const yer = (await o().sahip.tek<{ konum: number; statu: number }>(
      `SELECT (SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1)::int AS konum, (SELECT DISTINCT b.statu_id FROM stok_bakiye b JOIN recete_rota_statu s ON s.id = b.statu_id
         WHERE b.malzeme_id = $1 AND s.kaynak_adim LIKE '%-o10')::int AS statu`, [k.ham]))!;
    await o().vt.tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'cikis', cikisNedeni: 'uretime_sarf', aciklama: 'ORN', malzemeId: k.ham, partiId: null, partiSecimi: null, miktar: '5', kisiId: t.yonetici(), uretimEmriId: baska.id,
        kaynakKonumId: yer.konum, kaynakStatuId: yer.statu, kaynakKaliteDurumu: 'serbest', onayliEksi: true }));
      await bakiyeDegistir(db, { malzemeId: k.ham, partiId: null, konumId: yer.konum, statuId: yer.statu, kaliteDurumu: 'serbest', fark: -5000n });
    });
    for (const n of parcalar) await t.donusYazildi(x, n);
    assert.deepEqual(await satirlar(x, kol.urun, k.ikinci, ['karantina', 'kabul']), [['hammadde', 10, 'kabul', 'serbest', 'lotsuz', -5], ['hammadde', 20, 'kabul', 'serbest', 'lotsuz', 10]]);
  });
});
