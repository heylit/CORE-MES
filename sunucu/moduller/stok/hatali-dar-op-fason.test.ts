import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5085: tekrar adımından bir kısmı ayrılan parça fasona gider, döner; fason hatalı adımdan sonra ya da öncedir, düz ya da dallı rotadadır. İş 9
// parça, parça başına 5 kg. Veriler uydurmadır.
const DALLI = (birlesme: boolean): DalAdimi[] => [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, ...(birlesme ? [] : [{ op: 20, dal: 'A', oncul: [10] }]),
  { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 40, oncul: [birlesme ? 10 : 20, 30] },
];

describe('5085 tekrar adımından ayrılan parça fasonda (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_hatali_dar_op_fason');
  const { o, verildi, say, isKur, gidis, donusYazildi, tamamla, firmada, istasyonaAl, elleKalan, denkMi, toplam } = t;
  t.kanaliAyarla('ret');
  const ayir = async (emir: number, adet: number): Promise<number> => {
    const h = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${emir}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar: 'rework', not: 'ORN', ncrKimlik: null }));
    return h.govde.hedefEmir.id;
  };
  // Hepsi rework görür; tekrar adımında 4'ü yeniden hatalı ayrılır. Döner: ayrılanların işi.
  const tekrardaAyir = async (emir: number, op?: number): Promise<number> => {
    await t.makineVer(emir);
    const ie = op === undefined ? undefined : await t.adimi(emir, op);
    await t.tx((db) => emirBaslat(db, t.kim('operator'), emir, undefined, undefined, ie));
    await ayir(emir, 9);
    const [rework, tekrar] = (await o().sahip.sorgu<{ op: number }>(
      "SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND op_no % 10 <> 0 ORDER BY sira", [emir])).map((x) => x.op) as [number, number];
    await say(emir, 9, 0, rework);
    await t.basla(emir, tekrar);
    const kol = await ayir(emir, 4);
    assert.notEqual(kol, emir);
    await t.sayimYaz(emir, 4); await t.bitir(emir);
    return kol;
  };
  const kolBitir = async (kol: number): Promise<void> => { await say(kol, 4); await say(kol, 4); };
  const donsun = async (x: FasonIsi, birlesme = false): Promise<void> => {
    const urun = (await o().sahip.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [x.k.id]))!.no;
    await donusYazildi(birlesme ? { ...x, k: { ...x.k, ham: urun } } : x, 9);
    assert.deepEqual([await tamamla(x), await firmada(x), await elleKalan(x)], [200, [], 0]);
  };

  for (const elle of [null, '10', '45']) {
    const hal = elle === null ? 'elle malzeme yok' : `${elle} kg elle`;
    for (const once of [true, false]) test(`KN-22 ${hal}: OP 10 tekrarından 4 parça ayrılır, OP 20 fason; ana işin 5 parçası ayrılanlardan ${once ? 'önce' : 'sonra'} gider`, async () => {
      const x = await isKur();
      if (elle !== null) await verildi(x.k, elle);
      const kol = await tekrardaAyir(x.k.id);
      if (once) { assert.equal(await gidis(x, 5), 0); await kolBitir(kol); assert.equal(await gidis(x, 4), 0); } else { await kolBitir(kol); assert.equal(await gidis(x, 9), 0); }
      assert.deepEqual((await firmada(x)).map((r) => r[1]), [45]);
      await donsun(x);
      await t.sonaErdir(x, 9);
    });
    test(`KN-23 ${hal}: OP 20 fasondan döner, OP 30 tekrarından 4 parça ayrılır`, async () => {
      const x = await isKur();
      if (elle !== null) await verildi(x.k, elle);
      await say(x.k.id, 9);
      assert.equal(await gidis(x, 9), 0);
      await donsun(x);
      await istasyonaAl(x);
      await kolBitir(await tekrardaAyir(x.k.id));
      await denkMi(x.k);
    });
    for (const birlesme of [false, true]) test(`KN-24 ${hal}, ${birlesme ? 'birleşme' : 'dalın içi'} fasonda: dal başının tekrarından 4 parça ayrılır`, async () => {
      const x = await isKur({ adimlar: DALLI(birlesme), fasonOp: birlesme ? 40 : 20 });
      if (elle !== null) await verildi(x.k, elle);
      await kolBitir(await tekrardaAyir(x.k.id, 10));
      if (birlesme) await say(x.k.id, 9, 0, 30);
      assert.equal(await gidis(x, 4), 0); assert.equal(await gidis(x, 5), 0);
      assert.deepEqual((await firmada(x)).map((r) => r[1]), [45]);
      await donsun(x, birlesme);
      if (birlesme) { assert.deepEqual([await toplam(x.k.ham), await toplam(x.k.ikinci)], [0, 0]); return; }
      await istasyonaAl(x);
      await say(x.k.id, 9, 0, 30); await say(x.k.id, 9, 0, 40);
      await denkMi(x.k);
    });
  }
});
