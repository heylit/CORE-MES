import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { isMalzemesiIste, komuttaIsMalzemeleri } from './servis/is-malzemesi.ts';

// 5437: başka adımın hurdası bu adımın malzemesini bölmez. Malzeme gerçekten binde bir eksikse sayım durur; ekran da eksik gösterir ve istek alır.
// Veriler uydurmadır.
describe('5437 başka adımda yazılan hurda gerçek eksiği örtmez', { timeout: 600_000 }, () => {
  const { o, kim, tx, istasyon, kur, basla, sayimYaz, say, dagit, uyarilar } = ellePayiOrtami('stok_is_malzemesi_gercek_eksik');
  async function sonParca(e: number, op: number, malzemeId: number, eksikMi: boolean): Promise<void> {
    const is = (await tx((db) => komuttaIsMalzemeleri(db, kim('yonetici'), istasyon()))).isler.find((x) => x.uretimEmriId === e && x.opNo === op)!;
    const m = is.malzemeler.find((x) => x.malzemeId === malzemeId)!;
    assert.deepEqual([is.kalanAdet, m.eksik, Number(m.gereken) > Number(m.istasyonda) + 1e-9], [1, eksikMi, eksikMi], `${m.istasyonda} / ${m.gereken}`);
    const iste = () => tx((db) => isMalzemesiIste(db, kim('yonetici'), { istasyonId: istasyon(), uretimEmriId: e, opNo: op, malzemeId, kaynakKonumId: null, kaynakKimligi: randomUUID() }));
    if (eksikMi) {
      await assert.rejects(sayimYaz(e, 1), /0\.001 eksik/);
      await iste();
    } else {
      await assert.rejects(iste());
      await sayimYaz(e, 1);
      assert.deepEqual(uyarilar.splice(0), []);
    }
  }
  for (const [birAdet, stok, eksikMi] of [['0.0033', '0.066', false], ['0.0033', '0.065', true], ['0.3333', '6.666', false], ['0.3333', '6.665', true]] as const) {
    test(`${birAdet} x 20, iki parti; öteki parti OP 20 ve OP 30'da hurda yazmış, hammadde ${stok}`, async () => {
      const k = await kur({ adet: 20, birAdet, stok });
      const [a, b] = await dagit(k.id, [10, 10]);
      await say(a!, 10, 0, 10); await say(a!, 9, 1, 20); await say(a!, 8, 1, 30);
      await basla(b!); await sayimYaz(b!, 8);
      await sonParca(b!, 10, k.ham, eksikMi);
    });
  }
  for (const [birAdet, hurda, stok, eksikMi] of [['0.0143', 2, '0.258', false], ['0.0143', 2, '0.257', true], ['1.6667', 1, '31.668', false], ['1.6667', 1, '31.667', true]] as const) {
    test(`${birAdet} x 20, OP 10'da ${String(hurda)} hurda; OP 20'de ilk kez harcanan malzeme ${stok}`, async () => {
      const k = await kur({ adet: 20, stok: '100', adimlar: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10], ikinci: birAdet }, { op: 30, oncul: [20] }] });
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = $2 WHERE malzeme_id = $1', [k.ikinci, stok]);
      await say(k.id, 20 - hurda, hurda, 10);
      await basla(k.id, 20); await sayimYaz(k.id, 18 - hurda);
      await sonParca(k.id, 20, k.ikinci, eksikMi);
    });
  }
});
