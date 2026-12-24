import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aracYuku, durakPaletleri, seferYuku, ugramaPaletleri, type YukUgramasi } from './sevk-yuku.ts';
import { YUK_ORNEKLERI, type YukOrnegi } from './test-fiksturleri/sevk-yuku-ornekleri.ts';

const seferler = (o: YukOrnegi): YukUgramasi[][] => {
  const sonuc: YukUgramasi[][] = [[]];
  for (const oge of o.ogeler) {
    if ('araDonus' in oge) { sonuc.push([]); continue; }
    const i = o.isler.find((x) => x.id === oge.isId)!;
    sonuc.at(-1)!.push({ tur: i.tur, alis: oge.alis, noktaId: oge.alis ? i.alisNoktasiId : i.birakisNoktasiId, kilogram: i.agirlikKilogram === null ? null : Number(i.agirlikKilogram), palet: i.paletSayisi, durakPaleti: i.durakPaleti });
  }
  return sonuc;
};
for (const o of YUK_ORNEKLERI) test(`4935 araç yükü: ${o.ad}`, () => { assert.deepEqual(aracYuku(seferler(o)), o.beklenen); });

test('4935: bilinmeyen alım yalnız alındıktan sonraki toplamı "en az" yapar; bırakılınca bilinmeyen teslimat araçtan düşer', () => {
  const u = (tur: 'teslimat' | 'alim', noktaId: number, kilogram: number | null): YukUgramasi => ({ tur, alis: tur === 'alim', noktaId, kilogram, palet: 0 });
  const { cikista, sonra } = seferYuku([u('teslimat', 1, 100), u('alim', 2, null)]);
  assert.deepEqual([cikista, ...sonra].map((x) => [x.kilogram, x.bilinmeyenKilogram]), [[100, 0], [0, 0], [0, 1]]);
  const t = seferYuku([u('teslimat', 1, null), u('teslimat', 2, 100)]);
  assert.deepEqual([t.cikista, ...t.sonra].map((x) => [x.kilogram, x.bilinmeyenKilogram]), [[100, 1], [100, 0], [0, 0]]);
});

test('4935: iki ayrı girişin kalemleri aynı durakta yan yana gelirse ikisi de geçerlidir', () => {
  const g = (grup: string, toplam: number) => ({ palet: null, durakPaleti: { grup, toplam, kalem: 2 } });
  assert.deepEqual(durakPaletleri([g('a', 2), g('b', 3), g('a', 2), g('b', 3)]), [2, 3, 0, 0]);
  assert.deepEqual(durakPaletleri([g('a', 2), g('b', 3), g('b', 3)]), [null, 3, 0]);
});

test('4935: durak paleti yön değişince geçmez; ters dizilmiş al-bırakın bilinmeyen sayısı eksiye inip sonraki bilinmeyeni gizlemez', () => {
  const g = { kilogram: 1, palet: null, noktaId: 1, durakPaleti: { grup: 'a', toplam: 2, kalem: 2 } };
  assert.deepEqual(ugramaPaletleri([{ ...g, tur: 'teslimat', alis: false }, { ...g, tur: 'alim', alis: true }]), [null, null]);
  const bos = { kilogram: null, palet: null }, { sonra } = seferYuku([{ ...bos, tur: 'aktarma', alis: false, noktaId: 1 }, { ...bos, tur: 'alim', alis: true, noktaId: 2 }]);
  assert.deepEqual(sonra.map((x) => [x.bilinmeyenKilogram, x.bilinmeyenPalet]), [[0, 0], [1, 1]]);
});
