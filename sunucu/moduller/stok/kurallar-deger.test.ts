import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  alisFiyatlari,
  ihtiyacToplami,
  istekGecisEngeli,
  kalanSarf,
  rezerveSecimi,
  stokDegeri,
  tamamlamaEngeli,
} from './kurallar.ts';

describe('4680: mal kabulün emre ayırma seçimi (saf)', () => {
  test('işaretli satırın emri önde, işareti kaldırılanınki hariç; aynı malzeme ve emirde işaretli satır kazanır; malzemeler karışmaz', () => {
    const x = (malzemeId: number, uretimEmriId: number, emreRezerve: boolean) => ({ malzemeId, uretimEmriId, emreRezerve });
    const s = rezerveSecimi([x(1, 31, false), x(1, 31, true), x(1, 32, false), x(2, 31, false), x(2, 33, true)]);
    assert.deepEqual([...s.onde], [[1, new Set([31])], [2, new Set([33])]]);
    assert.deepEqual([...s.haric], [[1, new Set([32])], [2, new Set([31])]]);
    assert.deepEqual(rezerveSecimi([]), { onde: new Map(), haric: new Map() });
  });
});

describe('stok kuralları (saf)', () => {
  test('emir tamamlama: brüt malzeme başına toplanır ve üç ondalığa yukarı yuvarlanır; fazla verilen sarf kalanı eksiye düşürmez; engel sırası', () => {
    const t = ihtiyacToplami([{ malzemeId: 1, brut: '8.0000' }, { malzemeId: 2, brut: '1.3332' }, { malzemeId: 1, brut: '2.0000' }, { malzemeId: 3, brut: '0.0005' }, { malzemeId: 4, brut: '1.2340' }]);
    assert.deepEqual([...t.entries()], [[1, 10000n], [2, 1334n], [3, 1n], [4, 1234n]]);
    assert.deepEqual([...ihtiyacToplami([{ malzemeId: 5, brut: '0.0004' }, { malzemeId: 5, brut: '0.0006' }]).entries()], [[5, 1n]], 'önce toplanır, sonra yuvarlanır');
    assert.throws(() => ihtiyacToplami([{ malzemeId: 1, brut: '1.23456' }]));
    assert.equal(kalanSarf(10000n, 3000n), 7000n);
    assert.equal(kalanSarf(10000n, 12000n), 0n);
    assert.equal(tamamlamaEngeli({ durum: 'basladi', eksikVar: false, yapilacakVar: true }), 'Emir bitmedi; stokta tamamlama bitmiş emirde yapılır.');
    assert.equal(tamamlamaEngeli({ durum: 'bitti', eksikVar: true, yapilacakVar: true }), 'Eksik malzeme var; önce eksikleri teslim alın.');
    assert.equal(tamamlamaEngeli({ durum: 'bitti', eksikVar: false, yapilacakVar: false }), 'Bu emir stokta zaten tamamlandı.');
    assert.equal(tamamlamaEngeli({ durum: 'bitti', eksikVar: false, yapilacakVar: true }), null);
  });

  test('malzeme isteği yalnız ileri gider: açık hazırlanır; açık ve hazırlanan teslim ya da iptal olur; kapanan değişmez', () => {
    assert.equal(istekGecisEngeli('acik', 'hazirla'), null);
    assert.equal(istekGecisEngeli('hazirlaniyor', 'hazirla'), 'İstek zaten hazırlanıyor.');
    for (const g of ['teslim', 'iptal'] as const) {
      assert.equal(istekGecisEngeli('acik', g), null);
      assert.equal(istekGecisEngeli('hazirlaniyor', g), null);
    }
    for (const g of ['hazirla', 'teslim', 'iptal'] as const) {
      assert.equal(istekGecisEngeli('teslim', g), 'İstek teslim edildi; değiştirilemez.');
      assert.equal(istekGecisEngeli('iptal', g), 'İstek iptal edildi; değiştirilemez.');
    }
  });

  test('stok değeri: pozitif toplam x TRY birim fiyatı, kuruşa yarım yukarı; fiyatsız stoklu kart sayılır; hiç fiyat yoksa null', () => {
    const t = [{ malzemeId: 1, toplam: '3.5' }, { malzemeId: 2, toplam: '2' }, { malzemeId: 3, toplam: '-4' }, { malzemeId: 4, toplam: '0' }, { malzemeId: 5, toplam: '1' }];
    const f = new Map<number, string | null>([[1, '245'], [2, '175.12345'], [3, '10'], [5, null]]);
    // 3.5 x 245 = 857.5; 2 x 175.1235 (dördüncü ondalığa yuvarlanır) = 350.247 -> toplam 1207.747 -> 1207.75
    assert.deepEqual(stokDegeri(t, f), { deger: '1207.75', fiyatsizKart: 1 });
    assert.deepEqual(stokDegeri([{ malzemeId: 9, toplam: '2' }], new Map()), { deger: null, fiyatsizKart: 1 });
    assert.deepEqual(stokDegeri([], new Map()), { deger: null, fiyatsizKart: 0 });
    assert.deepEqual(stokDegeri([{ malzemeId: 1, toplam: '0.001' }], new Map([[1, '0.0049']])), { deger: '0.00', fiyatsizKart: 0 });
  });

  test('1382 d alış fiyatları: hareketli ortalama eldeki miktarla, çıkış ortalamayı değiştirmez; geri alınan kabul kendi fiyatıyla çıkar; son alış geri alınmamış en son; kesim öncesi olaylar', () => {
    const o = (gun: number, miktar: string, once: string, satir: number, fiyat: string | null, geri = false) =>
      ({ malzemeId: 1, zaman: `2026-01-${String(gun).padStart(2, '0')}T10:00:00Z`, miktar, once, malKabulSatirId: satir, geri, fiyat });
    const olaylar = [
      o(1, '5', '0', 11, '100'),
      // 4 birim çıktı: eldeki 1. Gelen 5 x 180: (1 x 100 + 5 x 180) / 6 = 166.6667.
      o(3, '5', '1', 12, '180'),
      // Fiyatsız kabul ortalamayı ve son alışı değiştirmez.
      o(4, '2', '6', 13, null),
      // 12 geri alınır: eldeki 8; (8 x 166.6667 - 5 x 180) / 3 = 144.4445.
      o(5, '5', '8', 12, '180', true),
      { ...o(2, '1', '0', 21, '50'), malzemeId: 2 },
    ];
    const [ilk, ara, son] = alisFiyatlari(olaylar, ['2026-01-02T00:00:00Z', '2026-01-04T00:00:00Z', null]);
    assert.deepEqual(ilk!.get(1), { ortalama: '100', sonAlis: '100' });
    assert.deepEqual(ilk!.get(2), { ortalama: null, sonAlis: null }, 'kesimden sonraki kabul sayılmaz');
    assert.deepEqual(ara!.get(1), { ortalama: '166.6667', sonAlis: '180' });
    assert.deepEqual(son!.get(1), { ortalama: '144.4445', sonAlis: '100' });
    assert.deepEqual(son!.get(2), { ortalama: '50', sonAlis: '50' });
    assert.equal(son!.has(3), false);
    // Eksi eldeki sıfır sayılır; kalanı sıfırlayan geri alma ortalamayı değiştirmez.
    const [eksi] = alisFiyatlari([o(1, '2', '-3', 31, '40'), o(2, '2', '0', 32, '60'), o(3, '2', '2', 32, '60', true)], [null]);
    assert.deepEqual(eksi!.get(1), { ortalama: '60', sonAlis: '40' });
    assert.deepEqual(alisFiyatlari([], [null, '2026-01-01T00:00:00Z']), [new Map(), new Map()]);
  });
});
