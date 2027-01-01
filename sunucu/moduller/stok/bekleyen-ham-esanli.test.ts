// 5836: kararını bekleyen ya da şartlı ham maddeden iki iş aynı anda sırasız sayılırken, biri sayarken ötekinin ilk parça kararı verilirken kilitlenme olmaz;
// ürünler sırayla koşulandaki gibidir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('bekleyen malzemeden iki iş aynı anda sırasız sayılır (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_bekleyen_ham_esanli');
  // Öncesi, aynı anda koşanlar (iş iş) ve sonrası. Her iş sonunda 11'er sayılmıştır: malzemenin hepsi bekliyorsa ürünün de hepsi bekler.
  const DURUMLAR = [
    ['karar_bekliyor', 'iki iş sayılır', '30+10 10+3', ['20+7', '10+3', '30+1'], ['20+7', '10+3', '30+1'], ['20+4 10+5', '20+4 10+5'], [0, 11, 0]],
    ['sartli', 'iki iş sayılır', '30+10 10+3', ['20+7', '10+3', '30+1'], ['20+7', '10+3', '30+1'], ['20+4 10+5', '20+4 10+5'], [0, 0, 0]],
    ['karar_bekliyor', 'biri sayılırken ötekinin ilk parçası onaylanır', '30+10 10?3', ['10onay', '20+7'], ['20+7', '30+1'], ['30+1 20+4 10+8', '20+4 10onay 10+8'], [0, 11, 0]],
  ] as const;
  for (const lotlu of [false, true]) for (const [kalite, ad, once, a1, b1, sonra, urun] of DURUMLAR) test(`${kalite} malzeme, ${ad} (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      // Lot akışında her işin kendi lotu vardır; kapalıyken ikisi aynı lottan, aynı satırlardan alır.
      const a = await t.ac(lotlu ? { lotlu: true } : {});
      const hazirla = async (e: Emir, adet: number): Promise<void> => { await t.hamHali(e, kalite, adet); await t.hamKalsin(e, 0); };
      if (lotlu) await hazirla(a, 11);
      const b = await t.ac({ ...(lotlu ? { lotlu: true } : {}), ortak: a });
      await hazirla(b, lotlu ? 11 : 22);
      for (const e of [a, b]) for (const olay of once.split(' ')) await t.yurut(e, olay);
      await Promise.all([...a1.map((o) => t.yurut(a, o)), ...b1.map((o) => t.yurut(b, o))]);
      for (const [i, e] of [a, b].entries()) {
        for (const olay of sonra[i]!.split(' ')) await t.yurut(e, olay);
        assert.deepEqual(await t.urunu(e), urun, `tur ${String(tur)}, iş ${String(i + 1)}`);
      }
    }
    await t.denge();
  });
});
