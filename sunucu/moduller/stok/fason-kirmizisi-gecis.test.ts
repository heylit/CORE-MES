// 5612: fasondan dönünce reddedilen parça, sonraki operasyonlar sırasız sayılsa da üründe kırmızıdır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

describe('5612 fasonda kırmızı parçanın ürüne varışı (gerçek PostgreSQL)', { timeout: 500_000 }, () => {
  for (const [akis, lotlu] of [['eski akış', false], ['lot akışı', true]] as const) {
    const t = fasonOrtami(`stok_fason_kirmizi_${lotlu ? 'l' : 'e'}`, { lotlu });
    // 10 sayılır, dokuzu fasona (20) gidip döner; 30 ve 40 içeridedir.
    const ac = async (kontrol: 'rota' | 'karantina' = 'rota'): Promise<FasonIsi> => {
      const x = await t.isKur({ kontrol, stok: '9', birAdet: '1', birim: 'adet', adet: 9, adimlar: [{ op: 10, ham: '1' }, { op: 20 }, { op: 30 }, { op: 40 }] });
      await t.makineVer(x.k.id);
      for (const op of [10, 30, 40]) {
        const id = await t.adimi(x.k.id, op);
        await t.tx((db) => emirBaslat(db, t.kim('operator'), x.k.id, undefined, undefined, id));
      }
      await say(x, 10, 9);
      await t.gidis(x, 9, { engelOnayi: true });
      await t.donusYazildi(x, 9);
      return x;
    };
    const say = async (x: FasonIsi, op: number, adet: number): Promise<void> => {
      const isEmriId = await t.adimi(x.k.id, op);
      await t.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, t.kim('operator'), x.k.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez', isEmriId })));
    };
    const elleKirmizi = async (x: FasonIsi, adet: number): Promise<void> => {
      const s = (await t.o().sahip.tek<{ p: number; k: number; s: number }>(
        "SELECT parti_id::int AS p, konum_id::int AS k, statu_id::int AS s FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND kalite_durumu = 'serbest' AND miktar >= $2 ORDER BY id LIMIT 1", [x.k.ham, adet]))!;
      await t.tx((db) => partiKaliteDurumuYap(db, t.yonetici(), { partiId: s.p, hedef: 'red', aciklama: 'ORN karar', uretimEmriId: x.k.id, satirlar: [{ konumId: s.k, statuId: s.s, kaliteDurumu: 'serbest', miktar: String(adet) }] }));
    };
    // Üründe serbest ve kırmızı; ara: yolda ya da istasyonda kalan ara hâl.
    const durum = async (x: FasonIsi): Promise<{ urun: number[]; ara: number[] }> => {
      const s = await t.o().sahip.sorgu<{ u: boolean; q: string; m: number }>(
        `SELECT malzeme_id <> $1 AS u, kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 OR malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $2) GROUP BY 1, 2`, [x.k.ham, x.k.id]);
      const oku = (u: boolean): number[] => ['serbest', 'red'].map((q) => s.find((y) => y.u === u && y.q === q)?.m ?? 0);
      return { urun: oku(true), ara: oku(false) };
    };
    // Eski akışta fasondan dönen parçanın lotu yoktur, elle kırmızıya alınamaz; orada ret yalnız giriş kaliteden gelir.
    if (lotlu) for (const [ad, sirasi] of [
      ['son operasyon önce sayılır', ['r3', '40+9', '30+9']],
      ['son operasyon iki sayımda önce', ['r3', '40+4', '40+5', '30+9']],
      ['kırmızı, son operasyon sayıldıktan sonra yazılır', ['40+9', 'r3', '30+9']],
      ['sayımlar iç içe', ['40+6', 'r3', '30+6', '30+3', '40+3']],
      ['sırasıyla', ['r3', '30+9', '40+9']],
    ] as const) test(`elle kırmızı, ${ad}: 6 serbest, 3 kırmızı (${akis})`, async () => {
      const x = await ac();
      await t.istasyonaAl(x);
      for (const a of sirasi) {
        if (a[0] === 'r') await elleKirmizi(x, Number(a.slice(1)));
        else await say(x, Number(a.slice(0, 2)), Number(a.slice(3)));
      }
      assert.deepEqual(await durum(x), { urun: [6, 3], ara: [0, 0] });
    });
    for (const [ad, adet, beklenen] of [
      ['kabul edilen altısı sayılınca ret ara hâlde kalır', 6, { urun: [6, 0], ara: [0, 3] }],
      ['istasyona konmuş reddedilenler de sayılınca üründe kırmızıdır', 9, { urun: [6, 3], ara: [0, 0] }],
    ] as const) test(`giriş kalitenin reddi, ${ad}; sayım sırası sonucu değiştirmez (${akis})`, async () => {
      await t.karantinaAc();
      for (const sirasi of [[30, 40], [40, 30]]) {
        const x = await ac('karantina');
        await t.fasonKarari(x, { serbest: 6, red: 3 });
        if (adet === 9) await t.o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND miktar > 0 AND statu_id IS NOT NULL', [x.k.ham, x.k.konum]);
        for (const op of sirasi) await say(x, op, adet);
        assert.deepEqual(await durum(x), beklenen, sirasi.join());
      }
    });
  }
});
