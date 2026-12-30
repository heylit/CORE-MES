import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import { type Emir } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5538 ile 5386: ilk parça onayı yalnız kendi adımınındır; kolun önceki operasyonda şartlı kabul edilmiş parçası katıldığı işte de şartlı kalır.
describe('kolun şartlı parçası geç onaydan sonra şartlı kalır (gerçek PostgreSQL)', () => {
  const { denge, kararVer, katil, kisi, kolu, malKabul, o, op10Bitmis, statu, tx, yanYana, yer, yurut } = kolKarariOrtami('stok_gecen_kol_sart');
  // Lotun adımdaki parçası ya da (op null) işin ürünü: [serbest, bekleyen, şartlı].
  const duran = async (e: Emir, op: number | null): Promise<number[]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>(op === null
      ? 'SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.miktar <> 0 GROUP BY 1'
      : 'SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id = $2 AND miktar <> 0 GROUP BY 1', op === null ? [e.id] : [e.parti, statu.get(op)]);
    return ['serbest', 'karar_bekliyor', 'sartli'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  // OP 10'da duran 20 parçanın hepsi şartlı kabul edilmiş; kolun 3'ü OP 20'nin kararını bekler.
  const sartliKatilmis = async (): Promise<{ e: Emir; k: Emir }> => {
    const e = await op10Bitmis({ sartli: true }), k = await kolu(e, 8), kim = { e, k };
    assert.deepEqual(await duran(e, 10), [0, 0, 20]);
    await yurut(kim, 'k20bas k20+5 k20?+3');
    await katil(k, 20);
    await yurut(kim, 'e20bas e20+12 e20bit e30bas');
    return kim;
  };
  test('OP 30 sayılmadan onay: 3 parça OP 20 de şartlı olur', async () => {
    const { e, k } = await sartliKatilmis();
    assert.deepEqual(await duran(e, 20), [0, 3, 17]);
    assert.equal(await kararVer(k, 20, 'onay'), '');
    assert.deepEqual(await duran(e, 20), [0, 0, 20]);
    await denge();
  });
  test('OP 30 sayıldıktan sonra onay: 3 ürün şartlı olur; OP 30 da karar beklese de', async () => {
    for (const [sayim, sira] of [['e30+20', ['k20onay']], ['e30?+20', ['k20onay', 'e30onay']], ['e30?+20', ['e30onay', 'k20onay']]] as const) {
      const { e, k } = await sartliKatilmis();
      await yurut({ e, k }, sayim);
      for (const karar of sira) await yurut({ e, k }, karar);
      assert.deepEqual([await duran(e, 20), await duran(e, null)], [[0, 0, 0], [0, 0, 20]], `${sayim} ${sira.join(' ')}`);
      await denge();
    }
  });
  test("OP 20'yi yan yana sayan iş ve kolun bekleyenlerinden 4'ü şartlı yan malzemeyle yapılmış: OP 10'un onayı ikisinin toplamında 4'ünü şartlı yapar", async () => {
    for (const [sartliyla, saglamla] of [['k20+4', 'e20+6'], ['e20+4', 'k20+4']] as const) {
      const e = await op10Bitmis({ op20Ham: true, bekleyen: 10 }), k = await kolu(e, 8), kim = { e, k };
      const partiId = await malKabul({ ...e, ist: yer.freze }, '40'), kisiId = (await kisi('yonetici')).id;
      const malzemeyi = (kaynak: 'serbest' | 'sartli', hedef: 'serbest' | 'sartli', miktar: bigint): Promise<unknown> => tx((db) => kaliteDegistir(db, kisiId, {
        malzemeId: yer.hm, konumId: yer.freze.konum, partiId, statuId: null, kaynak, hedef, miktar, uretimEmriId: null, aciklama: 'ORN giriş kontrolü',
      }));
      // Parça lotta ve lotsuz satırda durur; istasyon her turda yenidir.
      const op20 = async (): Promise<Record<string, number>> => Object.fromEntries((await o().vt.sorgu<{ q: string; m: number }>(
        'SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND konum_id = $3 AND miktar <> 0 GROUP BY 1', [yer.hm, statu.get(20), yer.freze.konum])).map((x) => [x.q, x.m]));
      await yanYana(e, 20);
      await yanYana(k, 20);
      await yurut(kim, 'e20+2 k20+8');
      await malzemeyi('serbest', 'sartli', 30_000n);
      await yurut(kim, sartliyla);
      await malzemeyi('sartli', 'serbest', 26_000n);
      await yurut(kim, saglamla);
      const bekleyen = sartliyla === 'k20+4' ? 10 : 8;
      assert.deepEqual(await op20(), { serbest: 10, karar_bekliyor: bekleyen }, sartliyla);
      assert.equal(await kararVer(e, 10, 'onay'), '');
      assert.deepEqual(await op20(), { serbest: 10 + bekleyen - 4, sartli: 4 }, sartliyla);
      await denge();
    }
  });
});
