import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimGecmisleri, farkGeriAlmaDenetimi, type GecmisNeti, onFarklari, sonSayilanAdim } from './devreye-alma-kurallar.ts';
import type { TabanAdimi } from './smartes-tabani-kurallar.ts';

// 4760: SmartES'te ilerlemiş emrin stoğa yansımamış geçmişi. m: sayılan adım, f: fason, k: dış kontrol adımı.
const rota = (...turler: ('m' | 'f' | 'k')[]): TabanAdimi[] => turler.map((t, i) => ({
  id: i + 1, opNo: (i + 1) * 10, istasyonId: t === 'm' ? 7 : null, fasonFirmaId: t === 'f' ? 3 : null, fasonFirmasiz: false, kontrolDisi: t === 'k', tur: 'rota', ekAciklama: null,
}));
const netler = (...l: [id: number, saglam: number, hurda?: number][]): Map<number, GecmisNeti> => new Map(l.map(([id, saglam, hurda = 0]) => [id, { saglam, hurda }]));
const farklar = (r: TabanAdimi[], n: Map<number, GecmisNeti>) => onFarklari(r, adimGecmisleri(r, n)).map((x) => [x.adim.opNo, x.oncul.opNo, x.fark]);

describe('devreye alma: adım geçmişi ve önünde bekleyen (4760)', () => {
  test('önünde bekleyen: öncülün sağlamı eksi adımın sağlam ve hurdası; ilk adımın önü yoktur', () => {
    assert.deepEqual(farklar(rota('m', 'm', 'm'), netler([1, 100], [2, 60], [3, 20])), [[20, 10, 40], [30, 20, 40]]);
    assert.deepEqual(farklar(rota('m', 'm'), netler([1, 100, 5], [2, 60, 3])), [[20, 10, 37]], 'öncülün hurdası ilerlemez, adımın hurdası tüketir');
  });
  test('öncülünden çok sayılmış adımın önü eksidir; canlı sayılan adım haritada yoksa 0 sayılır', () => {
    assert.deepEqual(farklar(rota('m', 'm', 'm'), netler([2, 25])), [[20, 10, -25], [30, 20, 25]]);
  });
  test('fasondan geçen, sonrasında sayılanın en büyüğüdür; ardışık fasonda parça ilkinin önündedir; sonrası yoksa geçen 0', () => {
    assert.deepEqual(farklar(rota('m', 'm', 'f', 'm', 'm'), netler([1, 399], [2, 399], [4, 93], [5, 13])), [[20, 10, 0], [30, 20, 306], [40, 30, 0], [50, 40, 80]]);
    assert.deepEqual(farklar(rota('m', 'f', 'm', 'm'), netler([1, 90], [4, 25])), [[20, 10, 65], [30, 20, 25], [40, 30, -25]]);
    assert.deepEqual(farklar(rota('m', 'f', 'f', 'm'), netler([1, 50], [4, 20])), [[20, 10, 30], [30, 20, 0], [40, 30, 0]]);
    assert.deepEqual(farklar(rota('m', 'f'), netler([1, 40])), [[20, 10, 40]]);
  });
  test('dış kontrol adımının önü yoktur, ardındakinin öncülü ondan öncekidir; son sayılan adım kontrolü atlar', () => {
    const r = rota('m', 'k', 'm', 'k');
    assert.deepEqual(farklar(r, netler([1, 50], [3, 20])), [[30, 10, 30]]);
    assert.equal(sonSayilanAdim(r)?.opNo, 30);
    assert.equal(sonSayilanAdim([]), undefined);
  });
  test('farkın geri alınması: adımın bugünkü adedinden çoksa durur (bitmiş adımda kapanış adedi de sınırdır); sınırda ve önü eksiye düşende durmaz, çelişkiyi yazar', () => {
    const hal = (...l: [saglam: number, kapanis: number | null, islenen: number][]) => rota(...l.map(() => 'm' as const)).map((a, i) => ({ ...a, saglam: l[i]![0], kapanis: l[i]![1], islenen: l[i]![2] }));
    const bak = (l: [number, number | null, number][], ...f: [number, number][]) => farkGeriAlmaDenetimi(hal(...l), new Map(f));
    assert.deepEqual(bak([[25, null, 0]], [1, 25]), { engeller: [], uyarilar: [] });
    assert.deepEqual(bak([[24, null, 0]], [1, 25]).engeller, ['OP 10 adedi 24; devreye almanın eklediği 25 geri alınamaz. Adet arada düzeltilmiş.']);
    assert.match(bak([[125, 20, 0]], [1, 25]).engeller[0]!, /OP 10 adedi 20/);
    assert.deepEqual(bak([[125, null, 0], [110, null, 110]], [1, 25]), { engeller: [], uyarilar: ['OP 10 adedi 100 olur; OP 20 ise 110 parça almış görünür.'] });
    // Farkı iki adım da geri veriyorsa ikisi de iner; öncülüne dokunulmayan adım uyarı vermez.
    assert.deepEqual(bak([[125, null, 0], [125, null, 125]], [1, 25], [2, 25]).uyarilar, []);
    assert.deepEqual(bak([[50, null, 0], [60, null, 60]], [2, 5]).uyarilar, []);
  });
});
