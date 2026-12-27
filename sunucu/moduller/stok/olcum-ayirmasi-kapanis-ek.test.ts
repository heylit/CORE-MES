import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';

describe('ayrılandan açılan uygunsuzluğun kapanışı yalnız o lotun ayrılanını bekletir (4877 D3c; gerçek PostgreSQL)', () => {
  const { basla, bitir, dogru, emirAc, kalite, karar, kisi, o, olc, olur, say, statu, uygunsuzluguKapat, yeniFreze } = olcumAyirmasiOrtami('olcum_ayirma_kapanis');
  const sayilan = async (adet: number): Promise<Emir> => { await yeniFreze(); const e = await emirAc(35); await basla(e.id); await say(e.id, adet); return e; };

  for (const baskaLotta of [false, true]) test(`lotta ayrılan kalmadıysa kapanış yalnız uygunsuzluğun parçasını açar, uyarmaz${baskaLotta ? '; başka lotun ayrılanı tutmaz' : ''}`, async () => {
    const oteki = baskaLotta ? await sayilan(4) : null;
    if (oteki !== null) await dogru(await olc(oteki, false));
    const e = await sayilan(8);
    const parti = async (x: Emir): Promise<number> => (await o().vt.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE konum_id = $1 AND statu_id IS NOT NULL AND miktar > 0 LIMIT 1', [x.ist.konum]))!.p;
    const lot = await parti(e);
    if (oteki !== null) assert.notEqual(await parti(oteki), lot);
    const a = await dogru(await olc(e, false));
    await bitir(e.id);
    const { ncr } = await olur(karar(a.id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }));
    await olur(karar(a.id, { karar: 'saglam', adet: 5 }));
    const op = await kisi('yonetici');
    await o().vt.tx((db) => partiKaliteDurumuYap(db, op.id, { partiId: lot, hedef: 'karar_bekliyor', aciklama: 'ORN', satirlar: [{ konumId: e.ist.konum, statuId: statu.get(10)!, kaliteDurumu: 'serbest', miktar: '2' }] }));
    assert.deepEqual(await kalite(e.ist.konum), [3, 2, 3]);
    assert.doesNotMatch(await uygunsuzluguKapat(ncr!.kimlik), /kararı verilmemiş parça da var/);
    assert.deepEqual(await kalite(e.ist.konum), [6, 2, 0], 'karar bekleyen 2 kararını bekler');
  });
});
