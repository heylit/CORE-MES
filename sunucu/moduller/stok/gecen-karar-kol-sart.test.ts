import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import { type Emir } from './karar-eksisi-ortak.test.ts';

// 5538 ile 5386: ilk parça onayı yalnız kendi adımınındır; kolun önceki operasyonda şartlı kabul edilmiş parçası katıldığı işte de şartlı kalır.
describe('kolun şartlı parçası geç onaydan sonra şartlı kalır (gerçek PostgreSQL)', () => {
  const { denge, kararVer, katil, kolu, o, op10Bitmis, statu, yurut } = kolKarariOrtami('stok_gecen_kol_sart');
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
});
