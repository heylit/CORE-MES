import assert from 'node:assert/strict';
import { before, test as kos } from 'node:test';
import type { bolumunTesti } from './bolum-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5210, 5223, 5242: hatalı parça karar beklerken fazla sağlam yazılır, karar verilir, fazla geri alınır. Parça kararın olur: önceki adımda kalmaz,
// hammadde eksilmez.
const ROTALAR = {
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }],
  öncüllü: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20], ikinci: '2' }],
  düz: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30, ikinci: '2' }],
} satisfies Record<string, readonly DalAdimi[]>;
export type KararRotasi = keyof typeof ROTALAR;
const rotasi = (rota: KararRotasi, birim: string): DalAdimi[] => ROTALAR[rota].map((a) => ('ham' in a ? { ...a, ham: birim } : { ...a }));

// describe içinde bir kez çağrılır; her dosya kendi veritabanıyla koşar. Bir rotanın bütün denemeleri tek dosyada yavaş makinede süre sınırına dayanır:
// malzemesi elle verilen işinkiler ('elle') ile rework, parti, eş zaman ve lot denemeleri ('parti') ayrı dosyadadır.
export function kararGeriDenemeleri(ad: string, rotalar: readonly KararRotasi[], bolum: 'temel' | 'elle' | 'parti' = 'temel', test: ReturnType<typeof bolumunTesti> = kos) {
  const t = hataliElleOrtami(ad);
  before(() => t.kanalSec('terminal'));
  type Is = Awaited<ReturnType<typeof t.kur>>;
  interface G { rota: KararRotasi; op?: 20 | 30; adet?: number; birim?: string; elle?: string; lot?: boolean; oncedenHurda?: boolean }
  // İş, denenecek adıma kadar sayılır; bir önceki adımda bir parça hurda olmuştur, denenen adım kalan `adet` parçayı yapar. Adım bir
  // sağlamla açılmıştır. Hammaddenin 10 kg'ı işe fazladır.
  async function hazirla({ rota, op = 30, adet = 2, birim = '5', elle, lot = false, oncedenHurda = true }: G): Promise<Is> {
    const bas = oncedenHurda ? adet + 1 : adet;
    const k = await t.kur({ adimlar: rotasi(rota, birim), adet: bas, stok: String(Number(birim) * bas + 10) });
    if (lot) await t.o().sahip.sorgu("WITH p AS (INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'ORN-LOT-' || $1::int) RETURNING id) UPDATE stok_bakiye SET parti_id = (SELECT id FROM p) WHERE malzeme_id = $1", [k.ham, t.yonetici()]);
    if (elle !== undefined) await t.verildi(k, elle);
    if (op === 30) await t.say(k.id, bas, 0, 10);
    await t.basla(k.id, op - 10);
    await t.sayimYaz(k.id, adet - 1);
    if (oncedenHurda) await t.karar(await t.hatali(k.id, 1), 'hurda');
    await t.bitir(k.id);
    if (rota === 'dallı') await t.say(k.id, bas, 0, 25);
    await t.basla(k.id, op);
    return k;
  }
  const hazirlaBolunecek = async (rota: KararRotasi): Promise<Is> => {
    const k = await t.kur({ adimlar: rotasi(rota, '5'), adet: 5, stok: '35' });
    await t.say(k.id, 5, 0, 10);
    return k;
  };
  const stok = async (k: Is): Promise<{ ham: number; parca: number[] }> => {
    const { null: ham = 0, ...oteki } = await t.stok(k.ham) as Record<string, number>;
    return { ham: Math.round(ham * 1000) / 1000, parca: Object.values(oteki).map((m) => Math.round(m * 1000) / 1000).filter((m) => m !== 0) };
  };
  const bitince = async (k: Is, ham = 10): Promise<void> => {
    const { ham: kalan, parca } = await stok(k);
    assert.deepEqual(parca, [], 'parça kalmaz, eksi satır yoktur');
    assert.ok(Math.abs(kalan - ham) <= 0.002, `hammadde ${String(kalan)}, beklenen ${String(ham)}`);
  };
  const kararlar = async (l: readonly (readonly [Ayrilan, 'kabul' | 'hurda' | 'rework'])[]): Promise<void> => { for (const [h, k] of l) await t.karar(h, k); };

  for (const rota of rotalar) {
    if (bolum === 'elle') {
      for (const elle of ['5', '10', '15', '25']) for (const k of ['hurda', 'kabul'] as const) test(`${rota}, elle verilen ${elle} kg: ${k}`, async () => {
        const x = await hazirla({ rota, adet: 3, elle });
        const h = await t.hatali(x.id, 1);
        await t.sayimYaz(x.id, 2);
        await t.karar(h, k);
        await t.sayimYaz(x.id, -1);
        await t.bitir(x.id);
        await bitince(x, Math.min(10, 30 - Number(elle)));
      });
      for (const ikinci of ['hurda', 'kabul'] as const) test(`${rota}: karar bekleyen varken geri alınan, elle verilen 5 kg; bekleyen ${ikinci} olunca parça artmaz`, async () => {
        const x = await hazirla({ rota, adet: 3, elle: '5', oncedenHurda: false });
        const h1 = await t.hatali(x.id, 1), h2 = await t.hatali(x.id, 1);
        await t.sayimYaz(x.id, 1);
        await t.karar(h1, 'hurda');
        await t.sayimYaz(x.id, -1);
        await t.karar(h2, ikinci);
        await t.bitir(x.id);
        await bitince(x);
      });
      // Yalnız işin sonuna bakmak yetmez: son karar ya da son geri alma ara adımda kalan parçayı da eksiyi de kapatır.
      for (const [ne, bekleyenVar, fazla] of [['ikinci hatalı karar beklerken', true, 1], ['ikinci fazla dururken', false, 2]] as const) test(`${rota}, elle verilen 5 kg: ${ne} geri alınan fazladan parça da eksi de kalmaz`, async () => {
        const x = await hazirla({ rota, adet: 3, elle: '5', oncedenHurda: false });
        const h = await t.hatali(x.id, 1);
        if (bekleyenVar) await t.hatali(x.id, 1);
        await t.sayimYaz(x.id, fazla);
        await t.karar(h, 'hurda');
        await t.sayimYaz(x.id, -1);
        assert.deepEqual(await stok(x), { ham: 10, parca: [] });
      });
      for (const elle of ['5', '10']) for (const k of ['hurda', 'kabul'] as const) test(`${rota}, ara adım, elle verilen ${elle} kg: ${k}`, async () => {
        const x = await hazirla({ rota, op: 20, adet: 3, elle });
        const h = await t.hatali(x.id, 1);
        await t.sayimYaz(x.id, 2);
        await t.karar(h, k);
        await t.sayimYaz(x.id, -1);
        await t.bitir(x.id);
        await t.say(x.id, k === 'hurda' ? 2 : 3, 0, 30);
        await bitince(x);
      });
      continue;
    }
    if (bolum === 'temel') {
      for (const k of ['hurda', 'kabul'] as const) for (const birim of ['5', '1.6666', '0.3334']) {
        test(`${rota}, son adım, ${birim} kg: ${k}, sonra fazla geri alınır`, async () => {
          const x = await hazirla({ rota, birim });
          const h = await t.hatali(x.id, 1);
          await t.sayimYaz(x.id, 1);
          await t.karar(h, k);
          await t.sayimYaz(x.id, -1);
          await t.bitir(x.id);
          await bitince(x);
        });
      }
      for (const geri of [[1, 1], [2]]) for (const [a, b] of [['hurda', 'kabul'], ['kabul', 'hurda'], ['hurda', 'hurda']] as const) {
        test(`${rota}: iki hatalı (${a}, ${b}), iki fazla ${geri.length === 2 ? 'birer birer' : 'birden'} geri alınır`, async () => {
          const x = await hazirla({ rota, adet: 3 });
          const h1 = await t.hatali(x.id, 1), h2 = await t.hatali(x.id, 1);
          await t.sayimYaz(x.id, 2);
          await kararlar([[h1, a], [h2, b]]);
          for (const n of geri) await t.sayimYaz(x.id, -n);
          await t.bitir(x.id);
          await bitince(x);
        });
      }
      for (const k of ['hurda', 'kabul'] as const) test(`${rota}, ara adım: ${k}, sonra fazla geri alınır; parça sonraki adıma yeter`, async () => {
        const x = await hazirla({ rota, op: 20 });
        const h = await t.hatali(x.id, 1);
        await t.sayimYaz(x.id, 1);
        await t.karar(h, k);
        await t.sayimYaz(x.id, -1);
        await t.bitir(x.id);
        assert.deepEqual(await stok(x), { ham: 10, parca: [k === 'hurda' ? 5 : 10] });
        t.uyarilar.splice(0);
        await t.say(x.id, k === 'hurda' ? 1 : 2, 0, 30);
        await bitince(x);
        assert.deepEqual(t.uyarilar.splice(0), []);
      });
      for (const oncedenHurda of [false, true]) test(`${rota}: iki fazladan biri geri alınınca, ikincisiyle kapanır${oncedenHurda ? '; önceki adımda hurda' : ''}`, async () => {
        const x = await hazirla({ rota, oncedenHurda });
        const h = await t.hatali(x.id, 1);
        await t.sayimYaz(x.id, 2);
        await t.karar(h, 'hurda');
        await t.sayimYaz(x.id, -1);
        // Kalan fazla parçanın eksisidir. İş adedini aşmıyorsa hurdanın payıdır: henüz düşülmemiştir, düz rotada hammaddeden düşülmüş olarak durur.
        assert.deepEqual(await stok(x), !oncedenHurda ? { ham: 10, parca: [-5] } : { ham: rota === 'düz' ? 5 : 10, parca: [] });
        await t.sayimYaz(x.id, -1);
        await t.bitir(x.id);
        await bitince(x);
      });
      continue;
    }
    test(`${rota}: rework'e giden parça geri alınan fazladan alır`, async () => {
      const x = await hazirla({ rota });
      const h = await t.hatali(x.id, 1);
      await t.sayimYaz(x.id, 1);
      await t.karar(h, 'rework');
      await t.sayimYaz(x.id, -1);
      await t.bitir(x.id);
      await t.kalaniSay(h.kol, 1);
      await bitince(x);
    });
    for (const elle of [undefined, '5']) test(`${rota}: parçası düşülmüş hurda, iki sağlam birden geri alınınca ikinci kez düşmez${elle === undefined ? '' : ', elle verilen 5 kg'}`, async () => {
      const x = await hazirla({ rota, adet: 3, elle });
      await t.karar(await t.hatali(x.id, 1), 'hurda');
      await t.sayimYaz(x.id, 2);
      await t.sayimYaz(x.id, -2);
      await t.sayimYaz(x.id, 1);
      await t.bitir(x.id);
      await bitince(x);
    });
    test(`${rota}: karar bekleyen parça varken geri alınan, kararı verilene değil bekleyene kalır`, async () => {
      const x = await hazirla({ rota, adet: 3 });
      const h1 = await t.hatali(x.id, 1), h2 = await t.hatali(x.id, 1);
      await t.sayimYaz(x.id, 2);
      await t.karar(h1, 'hurda');
      await t.sayimYaz(x.id, -1);
      await t.karar(h2, 'hurda');
      await t.sayimYaz(x.id, -1);
      await t.bitir(x.id);
      await bitince(x);
    });
    test(`${rota}: rework'te hurda olan parçanın hurdası geri alınıp yeniden girilir; parça bir kez döner`, async () => {
      const x = await hazirla({ rota });
      const h = await t.hatali(x.id, 1);
      await t.sayimYaz(x.id, 1);
      await t.karar(h, 'rework');
      await t.basla(h.kol);
      await t.sayimYaz(h.kol, -1);
      await t.sayimYaz(h.kol, 1, 'hurda');
      await t.sayimYaz(x.id, -1);
      await t.sayimYaz(h.kol, -1, 'hurda');
      assert.deepEqual(await stok(x), { ham: 10, parca: [5] });
      await t.sayimYaz(h.kol, 1, 'hurda');
      assert.deepEqual(await stok(x), { ham: 10, parca: [] });
      await t.bitir(h.kol);
      await t.bitir(x.id);
      await bitince(x);
    });
    test(`${rota}: öteki partinin parçasına dokunulmaz`, async () => {
      const x = await hazirlaBolunecek(rota);
      const [a, b] = await t.dagit(x.id, [3, 2]);
      await t.basla(a!, 20);
      await t.sayimYaz(a!, 1);
      await t.karar(await t.hatali(a!, 1), 'hurda');
      await t.bitir(a!);
      await t.say(b!, 2, 0, 20);
      if (rota === 'dallı') { await t.say(a!, 3, 0, 25); await t.say(b!, 2, 0, 25); }
      await t.basla(a!, 30);
      const h = await t.hatali(a!, 1);
      await t.sayimYaz(a!, 1);
      await t.karar(h, 'hurda');
      await t.sayimYaz(a!, -1);
      await t.bitir(a!);
      assert.deepEqual(await stok(x), { ham: 10, parca: [10] });
      t.uyarilar.splice(0);
      await t.say(b!, 2, 0, 30);
      await bitince(x);
      assert.deepEqual(t.uyarilar.splice(0), []);
    });
    test(`${rota}: iki partide de karar beklenirken fazla yazılmışsa geri alınan, kendi partisinin kararınındır`, async () => {
      const x = await hazirlaBolunecek(rota);
      const partiler = await t.dagit(x.id, [3, 2]);
      const kollar: number[] = [];
      for (const [i, p] of partiler.entries()) {
        const adet = [3, 2][i]!;
        await t.say(p, adet, 0, 20);
        if (rota === 'dallı') await t.say(p, adet, 0, 25);
      }
      for (const [i, p] of [...partiler.entries()].reverse()) {
        await t.basla(p, 30);
        if (i === 0) await t.sayimYaz(p, 1);
        const h = await t.hatali(p, 1);
        await t.sayimYaz(p, 1);
        await t.karar(h, 'hurda');
        kollar[i] = h.kol;
      }
      await t.sayimYaz(partiler[0]!, -1);
      await t.sayimYaz(partiler[1]!, -1);
      for (const p of partiler) await t.bitir(p);
      await bitince(x);
    });
    for (const k of ['hurda', 'kabul'] as const) test(`${rota}: karar ile geri alma aynı anda: ${k}`, async () => {
      for (const bekle of [0, 20, 60]) {
        const x = await hazirla({ rota });
        const h = await t.hatali(x.id, 1);
        await t.sayimYaz(x.id, 1);
        await Promise.all([t.karar(h, k), new Promise((r) => setTimeout(r, bekle)).then(() => t.sayimYaz(x.id, -1))]);
        await t.bitir(x.id);
        await bitince(x);
      }
    });
    test(`${rota}: lotlu hammadde düşüldüğü lota döner`, async () => {
      const x = await hazirla({ rota, lot: true });
      const { id: lot } = (await t.o().sahip.tek<{ id: number }>("SELECT id FROM stok_parti WHERE malzeme_id = $1 AND lot_no LIKE 'ORN-LOT-%'", [x.ham]))!;
      const h = await t.hatali(x.id, 1);
      await t.sayimYaz(x.id, 1);
      await t.karar(h, 'hurda');
      await t.sayimYaz(x.id, -1);
      await t.bitir(x.id);
      assert.deepEqual(await t.o().sahip.sorgu('SELECT parti_id AS lot, statu_id AS hal, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1, 2 HAVING sum(miktar) <> 0', [x.ham]), [{ lot, hal: null, m: 10 }]);
      // Hurda kaydında iki parçanın her biri bir kez görünür.
      assert.deepEqual(await t.o().sahip.sorgu(
        `SELECT sum(h.miktar)::float8 AS m FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND h.cikis_nedeni = 'fire' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [x.ham]), [{ m: 10 }]);
    });
  }
  return { t, stok };
}
