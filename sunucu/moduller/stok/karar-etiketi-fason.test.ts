// 5678: fason dönüşü kararının etiketleri. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KararEtiketi } from '#paylasilan/etiket-sabitleri.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import { sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

type Karar = { bekleyenAdet: number; etiketler?: KararEtiketi[] };
describe('fason dönüşü kararının etiketleri (5678; gerçek PostgreSQL)', () => {
  const { o, istek, uretilen, firma, gonder, donus, olur, kisiler } = sartliFasonOrtami('karar_etiketi_fason');

  test('üç sonuç birden verilir: her durumun ve kalanın kendi etiketi', async () => {
    const e = await uretilen({ firma: await firma(), model: 'karantina' }, 9, 0);
    await gonder(e, 9);
    await olur(donus(e, 9));
    const c = await istek<Karar>('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 4, sartli: 2, red: 1, not: 'ORN' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const satirlar = new Map((await o().vt.sorgu<{ id: number; k: string; m: number }>(
      'SELECT id::int AS id, kalite_durumu AS k, miktar::float AS m FROM stok_bakiye WHERE id = ANY($1::int[])', [c.govde.etiketler!.map((x) => x.id)])).map((r) => [r.id, `${r.k}=${String(r.m / e.birim)}`]));
    assert.deepEqual(c.govde.etiketler!.map((x) => `${x.tur} ${satirlar.get(x.id)!}`).sort(),
      ['kalite-durum karar_bekliyor=2', 'kalite-durum red=1', 'kalite-durum sartli=2', 'kalite-durum serbest=4']);

    const oku = async () => {
      const l = await istek<{ fason: { uretimEmriId: number; sonuc: string; etiket: KararEtiketi | null }[] }>('kalite', 'GET', '/kalite-merkezi/giris/kayitlar?baslangic=2000-01-01&bitis=2100-01-01');
      assert.equal(l.durum, 200, JSON.stringify(l.govde));
      return new Map(l.govde.fason.filter((x) => x.uretimEmriId === e.id).map((x) => [x.sonuc, x.etiket]));
    };
    const liste = await oku();
    assert.deepEqual([...liste].map(([sonuc, x]) => `${sonuc}: ${satirlar.get(x!.id)!}`).sort(), ['red: red=1', 'sartli: sartli=2', 'serbest: serbest=4'], 'tablodaki satır kendi kararının etiketini açar');
    const { partiId } = (await o().vt.tek<{ partiId: number }>('SELECT parti_id::int AS "partiId" FROM stok_bakiye WHERE id = $1', [liste.get('red')!.id]))!;
    await o().vt.tx((db) => partiKaliteDurumuYap(db, kisiler.get('yonetici')!, { partiId, hedef: 'serbest', aciklama: 'ORN uygunsuzluk' }));
    assert.equal((await oku()).get('red'), null, 'reddi sonradan kalkan parçanın satırında eski etiket açılmaz');
  });
});

describe('lotsuz fason dönüşünün kararı (5678; gerçek PostgreSQL)', () => {
  const { istek, isKur, say, gidis, donusYazildi, karantinaAc } = fasonOrtami('karar_etiketi_lotsuz');

  test('lotu olmayan parçada etiket yoktur, karar yine yazılır', async () => {
    await karantinaAc();
    const x = await isKur({ kontrol: 'karantina' });
    await say(x.k.id, 9, 0, 10);
    await gidis(x, 9);
    await donusYazildi(x, 9);
    const c = await istek<Karar>('yonetici', 'POST', `/kalite-merkezi/giris/fason/${String(x.isEmriId)}/karar`, { serbest: 4, sartli: 0, red: 0, not: null });
    assert.deepEqual([c.durum, c.govde.bekleyenAdet, c.govde.etiketler], [200, 5, undefined]);
  });
});
