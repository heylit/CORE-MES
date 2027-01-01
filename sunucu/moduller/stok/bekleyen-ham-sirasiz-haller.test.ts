// 5836: sırasız sayımda bekleyen malzemenin parçası; kalitenin elle bıraktığı, hurda, parçalı ve yeniden girilen sayım, şartlıyla birlikte bekleyen
// malzeme, ürün başına iki ham parça, sonraki operasyonda giren malzeme ve ürünün bir bölümü çıkmışken. Üründe [serbest, bekleyen, kırmızı]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('bekleyen malzemeyle sırasız sayımın öteki hâlleri (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_bekleyen_ham_haller');
  const eksiYok = async (e: Emir): Promise<void> => {
    assert.deepEqual(await t.o().vt.sorgu('SELECT b.miktar FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.miktar < 0', [e.id]), []);
  };
  for (const lotlu of [false, true]) {
    const ad = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    // bekleyen: `gereken` ham parçanın kararını bekleyeni, kalanı sağlam.
    const ac = async (bekleyen: number, gereken = 7, ek: object = {}): Promise<Emir> => {
      const e = await t.ac({ ...(lotlu ? { lotlu: true } : {}), ...ek });
      if (bekleyen > 0) await t.hamHali(e, 'karar_bekliyor', bekleyen);
      await t.hamKalsin(e, gereken - bekleyen);
      return e;
    };
    for (const [neden, dizi, beklenen] of [
      ['kalitenin elle bıraktığı 2 ürün geri alınmaz', '10+2 20?3 20onay 10+5 20+4 30+6 K2 30+1', [2, 5, 0]],
      ['hurda serbest pay açmaz', '10+2 20?3 20onay 10+5 20+2 20h2 30+5', [0, 5, 0]],
      ['son sayım parçalı', '10+2 20?3 20onay 10+5 20+4 30+3', [0, 3, 0]],
      ['sayım geri alınıp yeniden girilir', '10+2 20?3 20onay 10+5 20+4 30+7 30-7 30+7', [0, 7, 0]],
    ] as const) test(`${neden}: ${dizi} (${ad})`, async () => {
      const e = await ac(7);
      assert.deepEqual(await t.kos(e, dizi), beklenen);
      await eksiYok(e);
    });
    test(`malzemenin 3'ü şartlı, 4'ü bekler: biri ötekinin yerine geçmez (${ad})`, async () => {
      const e = await t.ac(lotlu ? { lotlu: true } : {});
      await t.hamHali(e, 'karar_bekliyor', 4);
      await t.hamKalsin(e, 3);
      const kisi = (await t.kisi('yonetici')).id, [y] = await t.o().vt.sorgu<{ p: number; k: number }>(
        "SELECT parti_id::int AS p, konum_id::int AS k FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'serbest' AND statu_id IS NULL AND miktar = 3 ORDER BY id DESC LIMIT 1", [t.yer.hm]);
      await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: y!.p, hedef: 'sartli', aciklama: 'ORN karar', satirlar: [{ konumId: y!.k, statuId: null, kaliteDurumu: 'serbest', miktar: '3' }] }));
      assert.deepEqual(await t.kos(e, '10+2 20?3 20onay 10+5 20+4 30+7'), [0, 4, 0]);
      const [s] = await t.o().vt.sorgu<{ m: number }>("SELECT sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.kalite_durumu = 'sartli'", [e.id, t.yer.hm]);
      assert.equal(s!.m, 3);
      await eksiYok(e);
    });
    test(`ürün başına iki ham parça, 14'ün 5'i bekler: yarım ürün serbest kalmaz (${ad})`, async () => {
      const e = await ac(5, 14, { birim: '2' });
      assert.deepEqual(await t.kos(e, '10+2 20?3 20onay 10+5 20+4 30+7'), [4, 3, 0]);
      await eksiYok(e);
    });
    test(`OP 10'un malzemesi sağlam, OP 20'de giren malzeme bekler (${ad})`, async () => {
      const e = await ac(0), ikinci = await t.kart('hammadde'), kisi = (await t.kisi('yonetici')).id;
      await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, ikinci]);
      await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ikinci, miktar: '7', konumId: t.yer.freze.konum }] }));
      const [p] = await t.o().vt.sorgu<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1', [ikinci]);
      await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: p!.id, hedef: 'karar_bekliyor', aciklama: 'ORN karar' }));
      assert.deepEqual(await t.kos(e, '10+2 20?3 20onay 10+5 20+4 30+7'), [0, 7, 0]);
      await eksiYok(e);
    });
    test(`önceki operasyon sayılmadan ürünün 2'si çıkmış, sonra sayılır: kalanı bekler (${ad})`, async () => {
      const e = await ac(7);
      await t.kos(e, '20?7 20onay 30+7');
      const y = await t.urunYeri(e);
      await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: y.malzemeId, konumId: y.konumId, partiId: y.partiId, miktar: '2', cikisNedeni: 'diger', aciklama: 'ORN sevk' }));
      assert.deepEqual(await t.kos(e, '10+7'), [0, 5, 0]);
      await eksiYok(e);
    });
  }
});
