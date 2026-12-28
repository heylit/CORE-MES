// 5385: ayrılmış hatalı parça (-H lotu) kararını hatalı parça kaydında bekler; yalnız iş emriyle açılan uygunsuzluk onu kırmızıya almaz.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { hataliLotOrtami, type Karar } from './hatali-lot-ortak.test.ts';

describe('Etkilenen parça: ayrılmış hatalı parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { basla, defterTutar, hatali, istek, karar, kur, lotStogu, o, stok } = hataliLotOrtami('uygunsuzluk_etkilenen_hatali');
  // 10 parçalık işin biri hatalı ayrılmış.
  async function ayrilmis() {
    const x = await kur({ adet: 10, statulu: true });
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    return { x, kayit: h.kayit, hLot: h.hLot!, emir: (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [x.e]))!.no };
  }
  let sira = 0;
  const ac = async (emir: string, miktar: string, etkilenenParcalar?: EtkilenenSecim) => {
    const no = `ORN-ETH-${String(sira += 1)}`;
    const c = await istek<{ uyari?: string; bilgi?: string; ayrinti?: { etkilenenParcalar?: EtkilenenSoru } }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${no}/yaz`, {
      govde: { no, durum: 'Açık', lot: '', emir, miktar }, surum: null, ...(etkilenenParcalar === undefined ? {} : { etkilenenParcalar }),
    });
    return { durum: c.durum, ileti: c.govde.uyari ?? c.govde.bilgi, soru: c.govde.ayrinti?.etkilenenParcalar };
  };

  test('miktar 1: sağlam parça kendiliğinden ayrılmaz, sorulur; hatalı parçanın satırı seçilemez ve hiçbiri denebilir', async () => {
    const { x, hLot, emir } = await ayrilmis(), once = await stok(x);
    const c = await ac(emir, '1');
    assert.deepEqual([c.durum, c.soru?.satirlar.map((s) => [s.hal, s.enCok])], [409, [['serbest', '9'], ['hatali', '1']]]);
    const [saglam, h] = c.soru!.satirlar;
    assert.equal((await ac(emir, '1', [{ anahtar: h!.anahtar, miktar: '1' }])).durum, 409);
    const y = await ac(emir, '1', [{ anahtar: saglam!.anahtar, miktar: '0' }]);
    assert.match(y.ileti ?? '', new RegExp(`${hLot.lotNo} lotu ayrılmış hatalı parça, bu kayıtla ayrılmadı; kararı Hatalı parçalar'da verilir\\.`));
    assert.equal(await stok(x), once);
  });

  test('kararı verilmiş hatalı parçanın lotuna "kararı Hatalı parçalar\'da verilir" denmez', async () => {
    const { kayit, emir } = await ayrilmis();
    await karar(kayit, 'red');
    const c = await ac(emir, '1');
    const y = c.soru === undefined ? c : await ac(emir, '1', c.soru.satirlar.filter((s) => s.hal === 'serbest').slice(0, 1).map((s) => ({ anahtar: s.anahtar, miktar: '1' })));
    assert.deepEqual([y.durum, c.soru?.satirlar.some((s) => s.hal === 'hatali')], [200, false]);
    assert.doesNotMatch(y.ileti ?? '', /ayrılmış hatalı parça/);
  });

  for (const k of ['red', 'hurda', 'kabul'] as const satisfies readonly Karar[]) {
    test(`miktar boşken hatalı parça alınmaz; hatalı kaydında "${k}" uygunsuzluk yokmuş gibi işler`, async () => {
      const [a, b] = [await ayrilmis(), await ayrilmis()];
      assert.equal((await ac(a.emir, '')).durum, 200);
      assert.match(await lotStogu(a.x, a.hLot), /karar_bekliyor=1$/);
      for (const y of [a, b]) { await karar(y.kayit, k); await defterTutar(y.x); }
      assert.equal(await lotStogu(a.x, a.hLot), await lotStogu(b.x, b.hLot));
    });
  }
});
