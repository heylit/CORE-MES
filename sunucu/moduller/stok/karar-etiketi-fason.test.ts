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

  // Yapılan listesindeki satırların etiketi.
  const oku = async (e: { id: number }) => {
    const l = await istek<{ fason: { uretimEmriId: number; sonuc: string; etiket: KararEtiketi | null }[] }>('kalite', 'GET', '/kalite-merkezi/giris/kayitlar?baslangic=2000-01-01&bitis=2100-01-01');
    assert.equal(l.durum, 200, JSON.stringify(l.govde));
    return new Map(l.govde.fason.filter((x) => x.uretimEmriId === e.id).map((x) => [x.sonuc, x.etiket]));
  };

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

    const liste = await oku(e);
    assert.deepEqual([...liste].map(([sonuc, x]) => `${sonuc}: ${satirlar.get(x!.id)!}`).sort(), ['red: red=1', 'sartli: sartli=2', 'serbest: serbest=4'], 'tablodaki satır kendi kararının etiketini açar');
    const { partiId } = (await o().vt.tek<{ partiId: number }>('SELECT parti_id::int AS "partiId" FROM stok_bakiye WHERE id = $1', [liste.get('red')!.id]))!;
    await o().vt.tx((db) => partiKaliteDurumuYap(db, kisiler.get('yonetici')!, { partiId, hedef: 'serbest', aciklama: 'ORN uygunsuzluk' }));
    assert.equal((await oku(e)).get('red'), null, 'reddi sonradan kalkan parçanın satırında eski etiket açılmaz');
  });

  test('taşınan, başka hâle geçen ya da eksiye düşen parçanın satırında simge kalmaz', async () => {
    const e = await uretilen({ firma: await firma(), model: 'karantina' }, 9, 0);
    await gonder(e, 9);
    await olur(donus(e, 9));
    await olur(istek<Karar>('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 4, sartli: 2, red: 0, not: 'ORN' }));
    // Satır stokta sıfırla durmaz: bütünü giden parça öbür yerde ya da hâlde yaşar, karışan sayımda satır eksiye düşer.
    const liste = await oku(e);
    const yaz = (sonuc: string, sutun: string) => o().sahip.sorgu(`UPDATE stok_bakiye b SET ${sutun} WHERE id = $1`, [liste.get(sonuc)!.id]);
    const simgeler = async () => { const l = await oku(e); return [l.get('sartli')?.id ?? null, l.get('serbest')?.id ?? null]; };
    const [sartli, serbest] = [liste.get('sartli')!.id, liste.get('serbest')!.id];
    assert.deepEqual(await simgeler(), [sartli, serbest]);
    await yaz('sartli', 'konum_id = (SELECT max(id) FROM stok_konum WHERE id <> b.konum_id)');
    assert.deepEqual(await simgeler(), [null, serbest], 'taşınan parçanın satırında simge kalmaz, yerinde durandaki kalır');
    await yaz('serbest', 'miktar = -miktar');
    assert.deepEqual(await simgeler(), [null, null], 'eksideki satırın etiketi açılmaz');
    await yaz('serbest', 'miktar = -miktar, statu_id = (SELECT max(id) FROM recete_rota_statu WHERE id IS DISTINCT FROM b.statu_id)');
    assert.deepEqual(await simgeler(), [null, null], 'başka hâle geçen parçanın satırında simge kalmaz');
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
