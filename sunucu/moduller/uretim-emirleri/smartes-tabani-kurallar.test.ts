import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { devirsizGosterimi, fasonOnuFarki, tabanlariTuret, type SmartesTabani, type TabanAdimi } from './smartes-tabani-kurallar.ts';

// 4679: fason önünde bekleyen parça. m: SmartES'te sayılan adım, f: fason, k: dış kontrol adımı, g: fasonun ardındaki otomatik GKK.
type Tur = 'm' | 'f' | 'k' | 'g';
const rota = (...turler: Tur[]): TabanAdimi[] => turler.map((t, i) => ({
  id: i + 1, opNo: (i + 1) * 10, istasyonId: t === 'm' ? 7 : null, fasonFirmaId: t === 'f' ? 3 : null, fasonFirmasiz: false, kontrolDisi: t === 'k', tur: 'rota', ekAciklama: null,
}));
const taban = (isEmriId: number, adet: number, yaz = true): SmartesTabani => ({ isEmriId, taban: adet, yaz, bitmis: false, baslama: '', bitis: '' });
// SmartES satırı olmayan adım: fason ve kontrol. gecmis: tabanı önceki çağrıda yazılmış.
const bagsiz = (adimlar: readonly TabanAdimi[], tabanlar: readonly SmartesTabani[], gecmis = false) =>
  new Map(adimlar.filter((a) => a.istasyonId === null && !tabanlar.some((t) => t.isEmriId === a.id)).map((a) => [a.id, gecmis]));
const farklar = (adimlar: TabanAdimi[], tabanlar: SmartesTabani[], gecmis = false) => {
  const t = tabanlariTuret(adimlar, tabanlar, bagsiz(adimlar, tabanlar, gecmis));
  return adimlar.flatMap((a, i) => { const f = fasonOnuFarki(adimlar, i, t); return f === null ? [] : [[a.opNo, f.oncul.opNo, f.fark, f.yaziliyor]]; });
};

describe('SmartES tabanı kuralları (4679)', () => {
  test('fark öncülün tabanı eksi fason sonrasının en büyük tabanı; fason olmayan adımda yok', () => {
    assert.deepEqual(farklar(rota('m', 'm', 'f', 'm', 'm'), [taban(1, 399), taban(2, 399), taban(4, 93), taban(5, 13)]), [[30, 20, 306, true]]);
    assert.deepEqual(farklar(rota('m', 'm', 'f', 'm', 'm'), [taban(1, 90), taban(2, 90), taban(4, 0), taban(5, 25)]), [[30, 20, 65, true]]);
    assert.deepEqual(farklar(rota('m', 'm', 'm'), [taban(1, 10), taban(2, 6), taban(3, 2)]), []);
  });

  test('fark sıfır ve eksi olduğu gibi döner; yazıp yazmama çağırandadır', () => {
    assert.deepEqual(farklar(rota('m', 'f', 'm'), [taban(1, 40), taban(3, 40)]), [[20, 10, 0, true]]);
    assert.deepEqual(farklar(rota('m', 'f', 'm'), [taban(1, 30), taban(3, 45)]), [[20, 10, -15, true]]);
  });

  test('ardışık iki fason: parça ilk fasonun önündedir, ikincisinde fark yok; ilk adımı fason olan rotada öncül yok', () => {
    assert.deepEqual(farklar(rota('m', 'f', 'f', 'm'), [taban(1, 50), taban(4, 20)]), [[20, 10, 30, true], [30, 20, 0, true]]);
    assert.deepEqual(farklar(rota('f', 'm'), [taban(2, 20)]), []);
  });

  test('fasonun ardındaki dış kontrol adımı farkı değiştirmez ve kendi farkı yoktur (D2)', () => {
    assert.deepEqual(farklar(rota('m', 'f', 'k', 'm'), [taban(1, 50), taban(4, 20)]), [[20, 10, 30, true]]);
  });

  test('fason sonrasında SmartES adımı yoksa parça fason önündedir: fark öncülün tabanıdır', () => {
    assert.deepEqual(farklar(rota('m', 'f'), [taban(1, 12)]), [[20, 10, 12, true]]);
  });

  test('taban önceden yazılmışsa yeniden yazılmaz; öncülün ya da sonrasının tabanı bilinmiyorsa fark yok', () => {
    assert.deepEqual(farklar(rota('m', 'f', 'm'), [taban(1, 50, false), taban(3, 20, false)], true), [[20, 10, 30, false]]);
    assert.deepEqual(farklar(rota('m', 'f', 'm'), [taban(3, 20)]), [[20, 10, null, true]], 'öncül bilinmiyor, sonrası şimdi yazılıyor');
    assert.deepEqual(farklar(rota('m', 'f', 'm'), [taban(3, 20, false)], true), [[20, 10, null, false]]);
    assert.deepEqual(farklar(rota('m', 'f', 'm'), [taban(1, 50)]), [[20, 10, null, true]], 'sonrası bilinmiyor');
  });

  test('kurulamayan devrin eksiği yazılan bağlı adımda görünür: önce ardıl, yoksa öncül', () => {
    const r = rota('m', 'm', 'f', 'm');
    assert.equal(devirsizGosterimi(r, 2, [taban(1, 5), taban(2, 5), taban(4, 1)]), 4);
    assert.equal(devirsizGosterimi(r, 2, [taban(1, 5), taban(2, 5), taban(4, 1, false)]), 2);
    assert.equal(devirsizGosterimi(r, 2, [taban(1, 5, false)]), null);
  });
});
