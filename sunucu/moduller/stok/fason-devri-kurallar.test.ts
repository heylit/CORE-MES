import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { acikMiktarlar, basilacakEtiket, devirlereDagit, devirNedeni, goturuleneUzanirMi, sigdir, type IzlenenDevir, type IzlenenOlay, type SatirIslemi } from './fason-devri-kurallar.ts';

// Tek satırda sırayla yazılan işlemler: bırakma, alma (stok da çıkar), geri çekme ve sayım. Kural aynı kayıtlardan, geriye doğru okur.
type Is = ['birak' | 'al' | 'cek' | 'stok', number];
const SATIR = '1:2:0:3';
function yaz(basta: number, isler: readonly Is[]) {
  const devirler: IzlenenDevir[] = [];
  const olaylar: IzlenenOlay[] = [];
  const islemler: SatirIslemi[] = [];
  let hareket = 10;
  let bakiye = basta;
  isler.forEach(([tur, n], i) => {
    const islem = `i${String(i)}`;
    if (tur === 'birak') devirler.push({ id: devirler.length + 1, uretimEmriId: 1, isinPayi: BigInt(bakiye), satir: SATIR, miktar: BigInt(n), hareketSirasi: hareket, islem, an: i });
    if (tur === 'al' || tur === 'cek') olaylar.push({ id: olaylar.length + 1, devirId: 1, miktar: BigInt(n), hareketSirasi: hareket, islem, an: i });
    if (tur === 'al' || tur === 'stok') {
      const net = tur === 'al' ? -n : n;
      hareket += 1;
      bakiye += net;
      if (devirler.length > 0) islemler.push({ satir: SATIR, islem, sira: hareket, net: BigInt(net), uretimEmriId: 1 });
    }
  });
  const acik = acikMiktarlar(devirler, olaylar, islemler, new Map([[SATIR, BigInt(bakiye)]]));
  return { acik: devirler.map((d) => Number(acik.get(d.id))), bakiye };
}

describe('fason devri: açık adet (5415)', () => {
  it('alınan ve geri çekilen düşer, yeni üretilen parça eski bırakmaya eklenmez', () => {
    assert.deepEqual(yaz(7, [['birak', 7]]).acik, [7]);
    assert.deepEqual(yaz(7, [['birak', 7], ['al', 6]]).acik, [1]);
    assert.deepEqual(yaz(7, [['birak', 7], ['al', 6], ['cek', 1]]).acik, [0]);
    assert.deepEqual(yaz(7, [['birak', 4], ['stok', 5]]).acik, [4]);
  });
  it('sayımda düşen parça sonradan sayılanla geri canlanmaz', () => {
    assert.deepEqual(yaz(7, [['birak', 7], ['stok', -2], ['stok', 2]]).acik, [5]);
    // 7 bırakıldı, 5'e indi, 4 yeni parça sayıldı, depo 5 aldı: kalan 4 parça bırakılmamıştır.
    assert.deepEqual(yaz(7, [['birak', 7], ['stok', -2], ['stok', 4], ['al', 5]]), { acik: [0], bakiye: 4 });
  });
  it('azalan parça en yeni bırakmadan düşer', () => {
    assert.deepEqual(yaz(7, [['birak', 4], ['birak', 3], ['stok', -2]]).acik, [4, 1]);
    assert.deepEqual(yaz(7, [['birak', 4], ['birak', 3], ['stok', -5]]).acik, [2, 0]);
  });
  it('geri alıp yeniden yazan tek işlemde ara değer sayılmaz', () => {
    const devir = { id: 1, uretimEmriId: 1, isinPayi: 7n, satir: SATIR, miktar: 7n, hareketSirasi: 10, islem: 'a', an: 0 };
    const tek = [{ satir: SATIR, islem: 'b', sira: 12, net: -7n, uretimEmriId: 1 }, { satir: SATIR, islem: 'b', sira: 13, net: 6n, uretimEmriId: 1 }];
    const iki = [tek[0]!, { ...tek[1]!, islem: 'c' }];
    const bakiye = new Map([[SATIR, 6n]]);
    assert.equal(acikMiktarlar([devir], [], tek, bakiye).get(1), 6n);
    assert.equal(acikMiktarlar([devir], [], iki, bakiye).get(1), 0n);
  });
  it('ortak satırda iki iş: gönderilen işin kendi bırakması düşer, öteki işin parçası onu ayakta tutmaz', () => {
    const devir = (id: number, uretimEmriId: number, isinPayi = 5n): IzlenenDevir => ({ id, uretimEmriId, isinPayi, satir: SATIR, miktar: 5n, hareketSirasi: 10, islem: `d${String(id)}`, an: id });
    const net = (uretimEmriId: number | null, n: bigint, i: number): SatirIslemi => ({ satir: SATIR, islem: `x${String(i)}`, sira: 12 + i, net: n, uretimEmriId });
    const kalan = (devirler: IzlenenDevir[], basta: bigint, isler: [number | null, bigint][]): bigint[] => {
      const acik = acikMiktarlar(devirler, [], isler.map(([e, n], i) => net(e, n, i)), new Map([[SATIR, basta + isler.reduce((t, [, n]) => t + n, 0n)]]));
      return devirler.map((d) => acik.get(d.id)!);
    };
    const iki = [devir(1, 101), devir(2, 102)];
    assert.deepEqual([kalan(iki, 10n, [[101, -5n]]), kalan(iki, 10n, [[102, -5n]])], [[0n, 5n], [5n, 0n]]);
    // Kimin olduğu yazılmamış azalma ve başka işin çıkışı: en yeni kayıt düşer.
    assert.deepEqual([kalan(iki, 10n, [[null, -3n]]), kalan(iki, 10n, [[999, -3n]])], [[5n, 2n], [5n, 2n]]);
    // Komşu işin bırakılmamış 5'i dururken gönderilip yeniden üretilen parça eski bırakmaya eklenmez.
    assert.deepEqual(kalan([devir(1, 101)], 10n, [[101, -5n], [101, 3n]]), [0n]);
    // İki işin de bırakılmamış 3'ü var: birinin hepsi, ötekinin bırakılmamışı gider.
    assert.deepEqual(kalan([devir(1, 101, 8n), devir(2, 102, 8n)], 16n, [[101, -8n], [102, -3n]]), [0n, 5n]);
    // Emri yazılmadan giren parça kimin olduğu bilinmediğinden açık adedi düşürmez.
    assert.deepEqual(kalan([devir(1, 101)], 5n, [[null, 3n], [101, -3n]]), [5n]);
  });
  it('bakiyesi kalmayan ya da eksiye düşen satırda açık adet sıfırdır', () => {
    assert.deepEqual(yaz(7, [['birak', 7], ['stok', -7]]).acik, [0]);
    assert.deepEqual(yaz(7, [['birak', 7], ['stok', -9], ['stok', 9]]).acik, [0]);
  });
  it('rastgele sırada, sıradan izlemeyle aynı sonucu verir', () => {
    let tohum = 5415;
    const r = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor((tohum / 2147483648) * n); };
    for (let k = 0; k < 4000; k += 1) {
      const basta = 3 + r(7);
      let bakiye = basta;
      const ilk = 1 + r(basta);
      const isler: Is[] = [['birak', ilk]];
      const beklenen = [ilk];
      const kirp = (): void => { let yer = bakiye; for (const [i, a] of beklenen.entries()) { beklenen[i] = Math.min(a, yer); yer -= beklenen[i]!; } };
      for (let j = 0; j < 6; j += 1) {
        const tur = (['stok', 'stok', 'al', 'cek', 'birak'] as const)[r(5)]!;
        const bos = bakiye - beklenen.reduce((t, a) => t + a, 0);
        const n = tur === 'stok' ? r(8) - Math.min(3, bakiye) : tur === 'birak' ? r(bos + 1) : r(beklenen[0]! + 1);
        if (n === 0) continue;
        isler.push([tur, n]);
        if (tur === 'stok') bakiye += n;
        if (tur === 'al') bakiye -= n;
        if (tur === 'al' || tur === 'cek') beklenen[0]! -= n;
        if (tur === 'birak') beklenen.push(n);
        kirp();
      }
      assert.deepEqual(yaz(basta, isler), { acik: beklenen, bakiye }, JSON.stringify([basta, isler]));
    }
  });
  it('uygun adede sığmayan kısım en yeni kayıttan düşer', () => {
    const m = new Map([[1, 4n], [2, 3n]]);
    sigdir(m, [1, 2], 5n);
    assert.deepEqual([...m.values()], [4n, 1n]);
  });
  it('alınan adet en eski bırakmadan başlayarak dağılır', () => {
    assert.deepEqual(devirlereDagit([{ id: 2, acik: 3n }, { id: 1, acik: 4n }, { id: 3, acik: 0n }], 5n).map((x) => [x.devir.id, x.miktar]), [[1, 4n], [2, 1n]]);
  });
  it('etiketi olan kısma ikinci etiket basılmaz', () => {
    assert.equal(basilacakEtiket({ birakilan: 7n, bekleyen: 0n, acikEtiket: 0n }), 7n);
    assert.equal(basilacakEtiket({ birakilan: 7n, bekleyen: 0n, acikEtiket: 3n }), 4n);
    assert.equal(basilacakEtiket({ birakilan: 3n, bekleyen: 4n, acikEtiket: 4n }), 3n);
    assert.equal(basilacakEtiket({ birakilan: 3n, bekleyen: 0n, acikEtiket: 7n }), 0n);
  });
});

describe('götürülen parçaya uzanan işlem', () => {
  it('işlem ancak satırı götürülen miktarın altına indirirse sorar', () => {
    const sorar = (bakiye: bigint, azalan: bigint, goturulen: bigint): boolean => goturuleneUzanirMi({ bakiye, azalan, goturulen });
    assert.deepEqual([sorar(7n, 3n, 4n), sorar(7n, 4n, 4n), sorar(7n, 0n, 4n), sorar(3n, -1n, 4n), sorar(7n, 7n, 0n)], [false, true, false, false, false]);
  });
});

describe('üretim akışındaki devir nedeni', () => {
  const yaz = (durum: string, eksikAdet: number, neden: string | null): string | null => devirNedeni({ durum, eksikAdet, neden });
  it('eksik alınan ve okutulmadan alınan yazar; tam alınan boş kalır', () => {
    assert.deepEqual([
      yaz('alindi', 0, null), yaz('alindi', 1, 'Yerinde eksik'), yaz('alindi_elle', 7, 'Yerinde yok'), yaz('alindi_elle', 0, null), yaz('geri_cekildi', 0, null), yaz('kapandi', 0, 'geçmiş kayıtla gitti'),
    ], [null, '1 adet eksik: Yerinde eksik', 'Etiketi okutulmadı · 7 adet eksik: Yerinde yok', 'Etiketi okutulmadı', null, 'geçmiş kayıtla gitti']);
  });
});
