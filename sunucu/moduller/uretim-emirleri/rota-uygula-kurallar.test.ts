import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bekleyenMalzemeleri, kolParcasiAradaKalir, malzemeFarkiMetni, sonAdimDegisimi, statuRevizyonlari, type AdimMalzemesi } from './kurallar.ts';

describe('5540: rota açık emre uygulanınca', () => {
  test('parçası girilmiş adım ilk yazılan revizyonu taşır; girilmemiş adım yeni rotadan okunur; rotada yeri olmayan başlamış adım eskide kalır', () => {
    const a = (id: number, ek: Partial<{ baslamis: boolean; rotadaVar: boolean; girilen: number; statuRevizyonId: number | null }>) =>
      ({ id, baslamis: false, rotadaVar: true, girilen: 0, statuRevizyonId: null, ...ek });
    assert.deepEqual(statuRevizyonlari([
      a(1, { baslamis: true, girilen: 9 }), a(2, { baslamis: true, girilen: 9, statuRevizyonId: 5 }), a(3, { baslamis: true }), a(4, { baslamis: true, statuRevizyonId: 5 }),
      a(5, { baslamis: true, rotadaVar: false }), a(6, { rotadaVar: false }), a(7, {}),
    ], 7).map((x) => x.revizyonId), [7, 5, null, null, 7, null, null]);
  });

  test('parçası girilmiş adımın son adım oluşu değişirse ileti; girilmemişte ve değişmeyende boş', () => {
    const a = (opNo: number, girilen: number, sondu: boolean, son: boolean) => ({ opNo, girilen, sondu, son });
    assert.equal(sonAdimDegisimi([a(20, 9, false, false), a(30, 3, true, true)], []), null);
    assert.equal(sonAdimDegisimi([a(30, 0, true, false)], []), null);
    assert.match(sonAdimDegisimi([a(20, 9, false, false), a(30, 3, true, false)], [])!, /^OP 30: 3 parça ürün olarak girdi/);
    assert.match(sonAdimDegisimi([a(20, 3, false, true)], [30, 40])!, /^OP 20: 3 parça sonraki adımı bekliyor, OP 30, OP 40 bu emirden/);
  });

  test('katılmış kolun parçası bekleyen adımın ardı değişir ya da adım çıkarsa ileti; parça yoksa ve ardı aynıysa boş', () => {
    const a = (koldan: number, once: number[], sonra: number[] | null) => kolParcasiAradaKalir([{ opNo: 10, koldan: 0, once: [20], sonra: [] }, { opNo: 20, koldan, once, sonra }]);
    assert.equal(a(3, [30], [30]), null);
    assert.equal(a(3, [30, 40], [40, 30]), null);
    assert.equal(a(0, [30], [40]), null);
    for (const sonra of [[40], [], [30, 40], null]) assert.match(a(3, [30], sonra)!, /^OP 20: katılmış kolun 3 parçası sonraki adımı \(OP 30\) bekliyor/);
  });

  const m = (malzemeNo: number, miktar: string): AdimMalzemesi => ({ malzemeNo, miktar });
  const k = (opNo: number, emirde: AdimMalzemesi[], rotada: AdimMalzemesi[]) => ({ opNo, emirde, rotada });
  const sonuc = (...g: Parameters<typeof bekleyenMalzemeleri>) => {
    const s = bekleyenMalzemeleri(...g);
    return { m: Object.fromEntries([...s.malzemeler].map(([op, l]) => [op, l.map((x) => [x.malzemeNo, x.miktar])])), f: s.farklar.map((f) => [f.opNo, f.malzemeNo, f.korunanOpNolari, f.rotadaki, f.istenen]) };
  };
  test('fazla, bekleyen adımların miktarından rota sırasıyla düşer; sıfırlanan satır kalkar, başka malzemeye dokunulmaz', () => {
    assert.deepEqual(sonuc([k(10, [m(1, '5')], [])], [k(20, [], [m(1, '3'), m(2, '1')]), k(30, [], [m(1, '4')])], []),
      { m: { 20: [[2, '1']], 30: [[1, '2']] }, f: [[20, 1, [10], 3, 0], [30, 1, [10], 4, 2]] });
  });
  test('toplam işaretlidir: korunan bir adımdaki fazla, ötekindeki eksiği kapatır; ondalık kayma satır bırakmaz', () => {
    assert.deepEqual(sonuc([k(10, [m(1, '5')], []), k(20, [], [m(1, '5')])], [k(30, [], [m(1, '3')])], []), { m: { 30: [[1, '3']] }, f: [] });
    assert.deepEqual(sonuc([k(10, [m(1, '0.1')], []), k(20, [m(1, '0.2')], [])], [k(30, [], [m(1, '0.3')])], []).m, { 30: [] });
  });
  test('bekleyen adımdan korunana taşınan malzeme bekleyen adımda kalır; durduğu adım kalktıysa ilk bekleyene geçer', () => {
    assert.deepEqual(sonuc([k(10, [], [m(1, '5')])], [k(20, [], []), k(30, [m(1, '5')], [])], []), { m: { 20: [], 30: [[1, '5']] }, f: [[30, 1, [10], 0, 5]] });
    assert.deepEqual(sonuc([k(10, [], [m(1, '5')])], [k(20, [], [m(2, '1')]), k(30, [], [])], [m(1, '5')]).m, { 20: [[2, '1'], [1, '5']], 30: [] });
  });
  test('yalnız miktarı artan korunan adım ve rotaya yeni gelen malzeme bekleyenlere yazılmaz', () => {
    assert.deepEqual(sonuc([k(10, [m(1, '5')], [m(1, '7'), m(3, '2')])], [k(20, [], [m(2, '1')])], []), { m: { 20: [[2, '1']] }, f: [] });
  });
  test('sonuç satırı', () => {
    const f = { opNo: 20, malzemeNo: 1, korunanOpNolari: [10, 15] };
    assert.equal(malzemeFarkiMetni({ ...f, rotadaki: 7, istenen: 2.5 }, 'ORN-1'), 'OP 20: ORN-1 OP 10, OP 15 adımında girdi, 7 yerine 2,5 istenir');
    assert.equal(malzemeFarkiMetni({ ...f, rotadaki: 0, istenen: 5 }, 'ORN-1'), 'OP 20: ORN-1 bu adımda istenir (5), rotada OP 10, OP 15 adımında ama o adım başlamıştı');
  });
});
