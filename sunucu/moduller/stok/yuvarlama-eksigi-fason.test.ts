import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5072: partilere dağıtılmış işte malzeme tam ihtiyaç kadarsa bütün parçalar fasona gider ve döner; gerçek eksik fasona kalmadan sayımda çıkar.
const ADET = 9;
const ROTA: DalAdimi[] = [
  { op: 5, dal: 'B', oncul: [], ikinci: '1' }, { op: 10, dal: 'A', oncul: [], ham: '1.6666' },
  { op: 12, dal: 'A', oncul: [10] }, { op: 15, dal: 'A', oncul: [12] }, { op: 30, oncul: [5, 15] },
];
describe('5072 yuvarlama eksiği ve fason (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_yuvarlama_fason');
  const sorgu = (q: string, p: unknown[]): Promise<{ id: number }[]> => t.o().sahip.sorgu<{ id: number }>(q, p);
  const partiler = async (stok: string, bol: readonly number[]): Promise<FasonIsi[]> => {
    return dagitilmis(await t.isKur({ adimlar: ROTA, fasonOp: 15, adet: ADET, stok }), bol);
  };
  const dagitilmis = async (x: FasonIsi, bol: readonly number[], fasonOp = 15): Promise<FasonIsi[]> => {
    const [e] = await t.o().sahip.sorgu<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [x.k.id]);
    const c = await t.istek('planlama', 'POST', `/adimli-emirler/${String(x.k.id)}/partilere-dagit`, { surum: e!.surum, partiler: bol.map((adet) => ({ adet })) });
    assert.ok(c.durum < 300, JSON.stringify(c.govde));
    const isler: FasonIsi[] = [];
    for (const { id } of await sorgu('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [x.k.id])) {
      const [adim] = await sorgu('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, fasonOp]);
      isler.push({ k: { ...x.k, id }, firma: x.firma, isEmriId: adim!.id });
    }
    return isler;
  };
  for (const kanal of ['ret', 'terminal'] as const) for (const bol of [[2, 2, 5], [1, 1, 1, 6]]) test(`${bol.join(' + ')} parti, ${kanal}: 15 kg ile dokuz parça gider ve döner`, async () => {
    t.kanalSec(kanal);
    try {
      const isler = await partiler('15', bol);
      for (const op of [10, 12]) for (const [i, e] of isler.entries()) await t.say(e.k.id, bol[i]!, 0, op);
      for (const [i, e] of isler.entries()) {
        assert.equal(await t.gidis(e, bol[i]!), 0, 'taşınamayan parça');
        await t.donusYazildi(e, bol[i]!);
        await t.tamamla(e);
      }
      assert.deepEqual(t.uyarilar.splice(0), []);
    } finally { t.kanalSec('ret'); }
  });
  // Tek seferde yuvarlanan 15 kg partilere paylaşılır; ilk partinin sayımı kendi yuvarlaması kadar eksik bulur. Gidişteki yuvarlamadan birkaç
  // gram artı kalabilir, eksi kalmaz.
  for (const bol of [[2, 2, 5], [1, 1, 1, 6]]) test(`düz rota, ilk adım bölünmeden sayılır, ${bol.join(' + ')} parti fasondan döner ve durmadan biter`, async () => {
    const x = await t.isKur({ fasonOp: 20, birAdet: '1.6666', stok: '15' });
    await t.say(x.k.id, ADET);
    const isler = (await dagitilmis(x, bol, 20)).map((e, i) => ({ e, adet: bol[i]! }));
    for (const { e, adet } of isler) assert.equal(await t.gidis(e, adet), 0, 'taşınamayan parça');
    // İlk parti ötekiler firmadayken biter.
    for (const { e, adet } of isler) { await t.donusYazildi(e, adet); assert.equal(await t.tamamla(e), 200); await t.istasyonaAl(x); await t.say(e.k.id, adet); }
    assert.deepEqual(t.uyarilar.splice(0), []);
    const kalan = Object.values(await t.stok(x.k.ham));
    assert.ok(kalan.every((m) => m > 0 && m <= 0.002), JSON.stringify(kalan));
  });
  for (const kanal of ['ret', 'terminal'] as const) for (const bol of [Array.from({ length: ADET }, () => 1), [1, 1, 1, 1, 1, 4]]) for (const kayip of ['0', '0.001']) {
    test(`${kanal}: ilk adım bölünmeden sayılır, ${bol.join(' + ')} parti, ${kayip} kg kayıp`, async () => {
      t.kanalSec(kanal);
      try {
        const x = await t.isKur({ fasonOp: 30, birAdet: '1.6666', stok: '15' });
        await t.say(x.k.id, ADET);
        const isler = await dagitilmis(x, bol, 30);
        await sorgu('UPDATE stok_bakiye SET miktar = miktar - $2::numeric WHERE malzeme_id = $1 AND miktar > 1 AND statu_id IS NOT NULL RETURNING id', [x.k.ham, kayip]);
        if (kanal === 'ret' && kayip !== '0') { await assert.rejects(t.say(isler[0]!.k.id, bol[0]!), /eksik/); return; }
        for (const [i, e] of isler.entries()) await t.say(e.k.id, bol[i]!);
        for (const [i, e] of isler.entries()) assert.equal(await t.gidis(e, bol[i]!), 0, 'taşınamayan parça');
        assert.equal(t.uyarilar.splice(0).length > 0, kayip !== '0');
        const kalan = Object.values(await t.stok(x.k.ham));
        assert.ok(kayip === '0' ? kalan.every((m) => m > 0) : kalan.some((m) => m < 0), JSON.stringify(kalan));
      } finally { t.kanalSec('ret'); }
    });
  }
  test('14,999 kg: eksik ilk adımın sayımında çıkar', async () => {
    const isler = await partiler('14.999', [2, 2, 5]);
    await t.say(isler[0]!.k.id, 2, 0, 10); await t.say(isler[1]!.k.id, 2, 0, 10);
    await assert.rejects(t.say(isler[2]!.k.id, 5, 0, 10), /eksik/);
  });
});
