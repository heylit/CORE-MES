// 5611: sayım azaltılınca önceki operasyonda sayılmadan geçmiş parça hâllere oranla bölünmez. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5611 azaltılan sayım (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, adimaBasla, halde, istek, makineEkle, o, olur, op20, surumu, urunu, yurut } = urunHesabiOrtami('urun_hesabi_azaltma');
  const kesirli = async (e: Emir): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND miktar <> round(miktar)', [e.id]))!.n;
  const say = async (olaylar: string, lotlu = false) => {
    const e = await ac(lotlu ? { lotlu } : {});
    await yurut(e, olaylar);
    return { e, op20: await op20(), urun: await urunu(e), kesir: await kesirli(e) };
  };
  for (const lotlu of [false, true]) {
    test(`K1-K4, hurda, sıfıra azaltma, geç karar: kesir yazılmaz, kırmızı toplamı reddedileni aşmaz (${lotlu ? 'lot akışı' : 'eski akış'})`, async () => {
      for (const [olaylar, ara, urun] of [
        ['10?4 20+7 10ret 30+10 30-8', [3, 0, 2], [0, 0, 2]],
        ['10?4 10ret 20+6 30+5 30+3 10+9 30-5 30-2', [2, 0, 3], [0, 0, 1]],
        ['10?3 10ret 20+3 30+8 30-6 10+2 20+5 30+1', [4, 0, 1], [1, 0, 2]],
        ['10?2 10ret 20+5 30+9 30+8 10+1 30-16 10+6', [3, 0, 1], [0, 0, 1]],
        // Hurda azaltmadan önce, arada, sonra; hurdanın geri alınması.
        ['10?4 20+7 20h1 10ret 30+10 30-8', [3, 0, 2], [0, 0, 2]],
        ['10?4 20+7 10ret 30+10 20h1 30-8', [3, 0, 2], [0, 0, 2]],
        ['10?4 20+7 10ret 30+10 30-8 20h1', [3, 0, 2], [0, 0, 2]],
        ['10?4 20+7 20h1 10ret 30+10 30-8 20y1', [3, 0, 2], [0, 0, 2]],
        // Hepsi azaltılır; azaltılır, yeniden sayılır, yine azaltılır.
        ['10?4 20+7 10ret 30+10 30-10', [3, 0, 4], [0, 0, 0]],
        ['10?4 20+7 10ret 30+10 30-8 30+8 30-8', [3, 0, 2], [0, 0, 2]],
        ['10?4 20+7 10ret 30+10 30-8 30+3 30-4', [3, 0, 3], [0, 0, 1]],
        // Karar azaltmadan sonra; onaydan sonra dönen parça beklemede kalmaz.
        ['10?4 20+7 30+10 30-8 10ret', [3, 0, 2], [0, 0, 2]],
        ['10?4 20+7 30+10 30-8 10onay', [5, 0, 0], [2, 0, 0]],
        ['10?4 20+7 30+10 10onay 30-8', [5, 0, 0], [2, 0, 0]],
        // Hurda yüzünden hesapta olmayan parça bekler çıkmıştı: kararı verildiyse o da beklemez.
        ['10?1 20+3 20h1 30+3 10onay 30-3', [3, 0, 0], [0, 0, 0]],
        ['10?1 20+3 20h1 30+3 10onay 30-1 30-2', [3, 0, 0], [0, 0, 0]],
        ['10?1 20+3 20h1 30+3 10ret 30-3', [2, 0, 1], [0, 0, 0]],
        ['10?2 20+4 30+1 20h2 30+3 10onay 30-1 30-3', [4, 0, 0], [0, 0, 0]],
        // Önceki partinin reddi, sonra onaylanan parçayı kırmızı yapmaz.
        ['10?1 20+2 20h1 30+2 10ret 10?1 20+1 30+1 10onay 30-3', [2, 0, 1], [0, 0, 0]],
      ] as const) {
        const s = await say(olaylar, lotlu);
        assert.deepEqual([s.op20, s.urun, s.kesir], [ara, urun, 0], olaylar);
      }
    });
    test(`K5: iş tamamlanınca ara operasyonlar boşalır (${lotlu ? 'lot akışı' : 'eski akış'})`, async () => {
      const s = await say('10?4 20+7 10ret 30+10 30-8 20+3 10+6 30+8', lotlu);
      assert.deepEqual([await halde(10), s.op20, s.urun, s.kesir], [[0, 0, 0, 0], [0, 0, 0], [6, 0, 4], 0]);
    });
  }
  test('K6: son operasyon öncekini aşmamışsa azaltma hesabın dediği hâlde döner', async () => {
    const s = await say('10+6 10?4 20+10 30+10 10ret 30-8');
    assert.deepEqual([s.op20, s.urun, s.kesir], [[6, 0, 2], [0, 0, 2], 0]);
  });
  test('parça başına 0,333 kg: miktar, dönen parça sayısı kadardır', async () => {
    for (const [olaylar, serbest, red] of [['10?4 20+7 10ret 30+10 30-8', 3, 2], ['10?4 20+7 20h1 10ret 30+10 30-8', 3, 2], ['10?4 20+7 10ret 30+10 30-10', 3, 4]] as const) {
      const e = await ac({ birim: '0.333' });
      await yurut(e, olaylar);
      assert.deepEqual((await op20()).map((n) => Math.round(n * 1000)), [serbest * 333, 0, red * 333], olaylar);
    }
  });
  test('partilere dağıtılmış iş: azaltma yalnız partinin parçasını değiştirir', async () => {
    for (const lotlu of [false, true]) {
      const e = await ac({ baslat: 0, ...(lotlu ? { lotlu: true as const } : {}) });
      const { altEmirIdleri } = await olur(istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: [{ adet: 15 }, { adet: 20 }] }));
      const [parti, kardes] = altEmirIdleri.map((id) => ({ ...e, id })) as [Emir, Emir];
      for (const p of [parti, kardes]) for (const op of [10, 20, 30]) {
        await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = $4', [p.id, await makineEkle(e.ist.id), e.ist.id, op]);
        await adimaBasla(p, op);
      }
      await yurut(kardes, '10+5 20+5');
      await yurut(parti, '10?4 20+7 10ret 30+10 30-8');
      assert.deepEqual([await op20(), await kesirli(parti)], [[5 + 3, 0, 2], 0], `lot akışı ${String(lotlu)}`);
      const kardesin = await o().vt.sorgu("SELECT 1 FROM stok_hareketi WHERE uretim_emri_id = $1 AND 'red' IN (kaynak_kalite_durumu, hedef_kalite_durumu)", [kardes.id]);
      assert.equal(kardesin.length, 0, 'kardeş partinin parçası kırmızı olmaz');
      await yurut(parti, '20+3 10+6 30+8');
      assert.deepEqual([await op20(), await urunu(parti)], [[5, 0, 0], [6, 0, 4]]);
    }
  });
});
