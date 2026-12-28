import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RedPayi } from '../stok/disari.ts';
import type { SayilanKirmizi } from './etkilenen-parca-kurallar.ts';
import { sayanEngeli, sayanKayitlar, type SayanKayit, type SayaninKapsami, sayilaniAyir, tasinanSayilan } from './sayilan-kirmizi-kurallar.ts';

// 5385, Ş1 (saf). A ayıran, B ve C sayan kayıttır. Miktarlar binde tam sayıdır.
const adet = (n: number): bigint => BigInt(n) * 1000n;
const pay = (miktar: number, o: Partial<RedPayi> = {}): RedPayi => ({ tur: 'uygunsuzluk', sahip: 'A', onceki: 'serbest', uretimEmriId: null, neden: null, konumId: 10, statuId: null, ...o, miktar: adet(miktar) });
const say = (miktar: number, o: Partial<SayilanKirmizi> = {}): SayilanKirmizi => ({ partiId: 1, konumId: 10, statuId: null, tur: 'uygunsuzluk', sahip: 'A', neden: null, sayildi: 100, ...o, miktar: adet(miktar) });
const B = (sayilanlar: SayilanKirmizi[], o: Partial<SayanKayit> = {}): SayanKayit => ({ kimlik: 'B', kapandi: 200, yenidenIsle: false, sayilanlar, ...o });
const cikti = (hareketId: number, miktar: number, o: Partial<RedPayi> = {}): [number, RedPayi[]] => [hareketId, [pay(miktar, o)]];
const sayi = (m: bigint): number => Number(m) / 1000;
const oz = (paylar: RedPayi[], kayitlar: SayanKayit[], cikislar: ReturnType<typeof cikti>[] = []) => {
  const r = sayilaniAyir(1, paylar, kayitlar, new Map(cikislar));
  const toplam = (l: readonly { miktar: bigint }[]): number => sayi(l.reduce((t, x) => t + x.miktar, 0n));
  assert.equal(toplam(r.paylar), toplam(paylar), 'lotun kırmızısı değişmez');
  return { tutulan: r.paylar.filter((p) => p.sayan !== undefined).map((p) => [p.sayan, sayi(p.miktar)]), serbest: toplam(r.paylar.filter((p) => p.sayan === undefined)), supheli: sayi(r.supheli) };
};

describe('Bırakmayan kararla kapanmış kaydın saydığı kırmızı (saf)', () => {
  test('sayılan kadarı tutulur, fazlası bırakılabilir; başka lotun ve başka nedenle kırmızı olanın sayımı bu paya dokunmaz', () => {
    assert.deepEqual(oz([pay(8)], [B([say(5)])]), { tutulan: [['B', 5]], serbest: 3, supheli: 0 });
    assert.deepEqual(oz([pay(3)], [B([say(5)])]), { tutulan: [['B', 3]], serbest: 0, supheli: 0 });
    for (const x of [say(5, { partiId: 2 }), say(5, { sahip: 'D' }), say(5, { tur: 'baska', sahip: null, neden: 'olcum' })]) assert.deepEqual(oz([pay(8)], [B([x])]), { tutulan: [], serbest: 8, supheli: 0 });
  });

  test('yer değiştirmiş parça da tutulur; önce sayıldığı yerdeki, orada önce sağlamken alınmış olan', () => {
    const uzakta = pay(4, { konumId: 20 }), bekleyen = pay(4, { onceki: 'karar_bekliyor' }), saglam = pay(4);
    const { paylar } = sayilaniAyir(1, [uzakta, bekleyen, saglam], [B([say(9)])], new Map());
    assert.deepEqual(paylar.filter((p) => p.sayan === 'B').map((p) => [p.konumId, p.onceki, sayi(p.miktar)]), [[10, 'serbest', 4], [10, 'karar_bekliyor', 4], [20, 'serbest', 1]]);
  });

  test('kapanıştan sonra çıkan kırmızı sayılandır; kapanıştan önce çıkan şüphelidir; sayılmadan önce çıkan ikisi de değildir', () => {
    assert.deepEqual(oz([pay(5)], [B([say(5)])], [cikti(201, 5)]), { tutulan: [], serbest: 5, supheli: 0 });
    assert.deepEqual(oz([pay(7)], [B([say(5)])], [cikti(201, 3)]), { tutulan: [['B', 2]], serbest: 5, supheli: 0 });
    assert.deepEqual(oz([pay(5)], [B([say(5)])], [cikti(150, 5)]), { tutulan: [], serbest: 5, supheli: 5 });
    assert.deepEqual(oz([pay(8)], [B([say(5)])], [cikti(150, 2), cikti(201, 1)]), { tutulan: [['B', 2]], serbest: 6, supheli: 2 });
    assert.deepEqual(oz([pay(8)], [B([say(5)])], [cikti(201, 3, { tur: 'baska', sahip: null, neden: 'olcum' })]), { tutulan: [['B', 5]], serbest: 3, supheli: 0 }, 'başka paydan çıkan sayılan değildir');
    assert.deepEqual(oz([pay(5)], [B([say(5)])], [cikti(100, 5)]), { tutulan: [['B', 5]], serbest: 0, supheli: 0 });
    assert.deepEqual(oz([pay(5)], [B([say(5)])], [cikti(200, 5)]), { tutulan: [], serbest: 5, supheli: 5 }, 'kapanış anındaki son hareket kapanıştan öncedir');
  });

  test('iki kayıt saydıysa ikisi de tutar; bir çıkış yalnız birine sayılır', () => {
    const C = B([say(4)], { kimlik: 'C', kapandi: 300 });
    assert.deepEqual(oz([pay(10)], [B([say(5)]), C]), { tutulan: [['B', 5], ['C', 4]], serbest: 1, supheli: 0 });
    assert.deepEqual(oz([pay(8)], [B([say(5)]), B([say(5)], { kimlik: 'C', kapandi: 300 })]), { tutulan: [['B', 5], ['C', 3]], serbest: 0, supheli: 0 }, 'aynı parçayı saymış olabilirler; bilinmediği için toplanır');
    assert.deepEqual(oz([pay(4)], [B([say(5)]), C], [cikti(301, 6)]), { tutulan: [['C', 3]], serbest: 1, supheli: 0 });
  });

  test('"Yeniden işle" ile kapanmışın saydığı tutulmaz, söylenir', () => {
    const r = sayilaniAyir(1, [pay(8)], [B([say(5)], { yenidenIsle: true })], new Map());
    assert.deepEqual([r.yenidenIslenen, r.paylar.every((p) => p.sayan === undefined), r.paylar.length], [[{ sayan: 'B', miktar: adet(5) }], true, 1]);
  });

  test('yalnız bırakmayan kararla kapanmış kayıt tutar; sıra kapanışındır', () => {
    const kayit = (kimlik: string, durum: string, mrb: string, kapandi: number) => ({ kimlik, govde: { durum, mrb, kirmiziSayilan: [{ ...say(1), miktar: '1', kapandi }] } });
    const l = sayanKayitlar([
      kayit('iade', 'Kapalı', 'Tedarikçiye iade', 9), kayit('hurda', 'Kapalı', 'Hurda', 5), kayit('acik', 'Açık', 'Hurda', 1), kayit('tamir', 'Kapalı', 'Tamir (müşteri onaylı)', 1),
      kayit('kullan', 'Kapalı', 'Olduğu gibi kullan', 1), kayit('yeniden', 'Kapalı', 'Yeniden işle', 7),
    ]);
    assert.deepEqual(l.map((k) => [k.kimlik, k.kapandi, k.yenidenIsle]), [['hurda', 5, false], ['yeniden', 7, true], ['iade', 9, false]]);
  });

  const kapsam = (acik: boolean, kimlik = 'B', yenidenIsle = false): SayaninKapsami => ({ kimlik, acik, yenidenIsle, miktar: adet(3), sahipler: new Set(['A']), lotlar: [2] });
  const URUN = pay(5, { sahip: 'D', turetilen: ['D', 'A'].map((sahip) => ({ sahip, partiId: 1, statuId: null, zaman: 0n })) });
  test('sayılan parçadan yapılan ya da başka lota geçen: sayan açıksa o kapanırken, bırakmayan kararla kapandıysa lotun kendi uygunsuzluğunda sorulur', () => {
    for (const p of [pay(5), URUN]) {
      assert.deepEqual([true, false].map((kendi) => sayanEngeli(p, 2, kendi, [kapsam(false), kapsam(true, 'C')])), [{ sahip: 'C', neden: 'acik' }, { sahip: 'C', neden: 'acik' }]);
      assert.deepEqual([true, false].map((kendi) => sayanEngeli(p, 2, kendi, [kapsam(false)])), [null, { sahip: 'B', neden: 'sayan' }]);
      assert.equal(sayanEngeli(p, 3, false, [kapsam(true)]), null, 'saydığı parça bu lota gelmemiş');
    }
    assert.equal(sayanEngeli(pay(5, { sahip: 'D' }), 2, false, [kapsam(true)]), null, 'saydığı parçayı başkası ayırmış');
    assert.equal(sayanEngeli(pay(5), 2, false, [kapsam(false, 'B', true)]), null, '"Yeniden işle" tutmaz');
  });

  test('bırakılabilen parçayı saymış kapalı kayıt söylenir: başka lota geçende en çok saydığı kadar, üründe hepsi; açık olan, başka lotunki ve zaten söylenen söylenmez', () => {
    const l = (partiId: number, paylar: RedPayi[], sayanlar: SayaninKapsami[], soylenen: string[] = []) => tasinanSayilan(partiId, paylar, sayanlar, soylenen.map((sayan) => ({ sayan, miktar: adet(1) }))).map((x) => [x.sayan, sayi(x.miktar), x.urun === true]);
    assert.deepEqual(l(2, [pay(5), URUN, pay(7, { sahip: 'D' })], [kapsam(false), kapsam(false, 'C', true), kapsam(true, 'E')]), [['B', 3, false], ['B', 5, true], ['C', 3, false], ['C', 5, true]]);
    assert.deepEqual([l(3, [pay(5)], [kapsam(false)]), l(2, [], [kapsam(false)]), l(2, [pay(5)], [kapsam(false)], ['B'])], [[], [], []]);
  });
});
