import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import { karmaKesirOrtami } from './bolunmus-karma-kesir-ortak.test.ts';

describe('5770: bölünmüş işin kesirli kilolu parçası art arda ayrılır', { timeout: 280_000 }, () => {
  const { t, kabulEt, kalan, kur } = karmaKesirOrtami('stok_bolunmus_karma_kesir_d');
  // 5770: art arda ayırma, karar ve kabul lotta birkaç gram artık bırakır; artık ne ayrı bir lot diye sorulur ne de sıradaki parçanın payını eksik bırakır.
  // a üst iş (5 parça), b bölünen (4). aH3 üç parça ayrılır, k/s/h/r/w son ayrılanın kararı, aK2 iki parça yeniden kabul, aB başlar.
  // Beklenen: serbest, karar bekleyen, kırmızı, şartlı; 5 kg'da artık yoktur, sonuç aynıdır.
  const KARARLAR = { k: 'kabul', s: 'sartli_kabul', h: 'hurda', r: 'red', w: 'rework' } as const;
  const DIZILER: readonly (readonly [number, string, readonly number[]])[] = [
    [2, 'aK2 aH3 k bH2 aH1', [6, 3, 0, 0]],
    [2, 'bH3 h aH3 k bH1 h aH1 w aH1', [4, 1, 0, 0]],
    [4, 'aB aH2 aH1 aK3 bH1', [4, 4, 1, 0]],
    [4, 'aB bH1 w bH1 h bH2 h aH1 h aH1', [1, 1, 3, 0]],
    [2, 'aK2 aH3 r bH3 s bK1 bH1', [2, 1, 3, 3]],
    [4, 'aB bB aH3 w aK2 aH1', [7, 1, 1, 0]],
    [0, 'aH2 w aK1 aK3 aK1 bH3 w bH1 r', [8, 0, 1, 0]],
    [0, 'aH2 k aK1 aH3 r bK2 bK1 bH1 s', [5, 0, 3, 1]],
    [1, 'aH3 r bH4 h aH2', [0, 2, 3, 0]],
  ];
  for (const birim of ['5', '1.3333', '0.0143']) for (const [n, dizi, beklenen] of DIZILER) test(`${birim} kg, 4 parçanın ${String(n)}'i kabul, sonra ${dizi}`, async () => {
    const x = await kur(birim, n), uyari: string[] = [], baslayan = new Set<number>();
    let son: Ayrilan | null = null;
    for (const [i, olay] of dizi.split(' ').entries()) {
      const e = olay.startsWith('a') ? x.id : x.kol, adet = Number(olay.slice(2));
      if (olay in KARARLAR) await t.karar(son!, KARARLAR[olay as keyof typeof KARARLAR]);
      else if (olay[1] === 'K') await kabulEt(x, e, adet, `ORN-K${String(i)}-${String(x.id)}`);
      else {
        if (olay[1] === 'B') await t.basla(e);
        else son = await (baslayan.has(e) ? t.hatali(e, adet) : t.hataliylaKolsuz(e, adet));
        baslayan.add(e);
      }
      uyari.push(...t.uyarilar.splice(0).filter((u) => /eksik|yetmiyor|boşta|stoksuz|birden çok/.test(u)));
    }
    const kalanlar = await kalan(x.ham);
    assert.deepEqual([['serbest', 'karar_bekliyor', 'red', 'sartli'].map((k) => Math.round((kalanlar[k] ?? 0) / (Number(birim) * 1000))), uyari], [beklenen, []], JSON.stringify(kalanlar));
  });
});
