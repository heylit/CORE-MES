import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { birimPaylari, ellePaylariBol, ellePayiKullanildi, emreVerilenler, partilerdeKalan, payToplami, siraylaAl, type Parti, type EllePayi } from './elle-payi-kurallar.ts';

const topla = (l: readonly bigint[]): bigint => l.reduce((t, x) => t + x, 0n);
const satir = (kaynakEmirId: number, hedefEmirId: number, miktar: bigint, ek: Partial<EllePayi> = {}): EllePayi =>
  ({ kaynakEmirId, hedefEmirId, malzemeId: 1, statuId: null, geri: false, miktar, ...ek });

describe('5010 elle verilen malzemenin payı (saf kurallar)', () => {
  const durumlar: { ad: string; ihtiyaclar: bigint[]; agirliklar: number[]; elle: bigint; ayrica?: bigint; tamSayi?: boolean; stok: bigint[] }[] = [
    { ad: 'iki parti, yarısı elle', ihtiyaclar: [30000n, 20000n], agirliklar: [6, 4], elle: 25000n, stok: [15000n, 10000n] },
    { ad: 'üç eşit parti, bölünmeyen kg: artan sondan başa', ihtiyaclar: [10000n, 10000n, 10000n], agirliklar: [1, 1, 1], elle: 20000n, stok: [3333n, 3333n, 3334n] },
    { ad: 'yedi parti, adet: yalnız tam sayı', ihtiyaclar: Array.from({ length: 7 }, () => 2000n), agirliklar: [1, 1, 1, 1, 1, 1, 1], elle: 4000n, tamSayi: true, stok: [1000n, 1000n, 1000n, 1000n, 2000n, 2000n, 2000n] },
    { ad: 'elle verilen yok: hepsi stoktan', ihtiyaclar: [30000n, 20000n], agirliklar: [6, 4], elle: 0n, stok: [30000n, 20000n] },
    { ad: 'hepsi elle', ihtiyaclar: [30000n, 20000n], agirliklar: [6, 4], elle: 50000n, stok: [0n, 0n] },
    { ad: 'fazlası elle: pay ihtiyacı aşmaz', ihtiyaclar: [30000n, 20000n], agirliklar: [6, 4], elle: 70000n, stok: [0n, 0n] },
    { ad: 'kol: stoktaki önce kola', ihtiyaclar: [20000n], agirliklar: [4], elle: 25000n, ayrica: 30000n, stok: [20000n] },
    { ad: 'kol: stok kola yetmiyor', ihtiyaclar: [20000n], agirliklar: [4], elle: 40000n, ayrica: 30000n, stok: [10000n] },
    { ad: 'geri alınmışı fazla (eksi elle): hepsi stoktan', ihtiyaclar: [5000n], agirliklar: [1], elle: -1000n, stok: [5000n] },
  ];
  for (const d of durumlar) {
    test(`bölme: ${d.ad}`, () => {
      const s = ellePaylariBol({ ihtiyaclar: d.ihtiyaclar, agirliklar: d.agirliklar, elle: d.elle, ayrica: d.ayrica ?? 0n, tamSayi: d.tamSayi ?? false });
      assert.deepEqual(s.map((x) => x.stok), d.stok);
      assert.deepEqual(s.map((x) => x.elle + x.stok), d.ihtiyaclar, 'iki pay partinin ihtiyacını tam tamamlar');
    });
  }

  test('bölme: 2, 3 ve 7 partide her elle miktarında toplam tam, hiçbir pay eksi ya da ihtiyaçtan fazla değil', () => {
    for (const adetler of [[7, 3], [1, 1, 1], [5, 3, 2, 7, 1, 11, 4]]) {
      for (const birim of [333n, 1000n, 5555n]) {
        const ihtiyaclar = adetler.map((a) => BigInt(a) * birim);
        const toplam = topla(ihtiyaclar);
        for (let elle = 0n; elle <= toplam + birim; elle += birim / 7n + 1n) {
          const s = ellePaylariBol({ ihtiyaclar, agirliklar: adetler, elle, ayrica: 0n, tamSayi: false });
          assert.equal(topla(s.map((x) => x.elle)), elle < toplam ? elle : toplam);
          assert.ok(s.every((x, i) => x.elle >= 0n && x.stok >= 0n && x.elle + x.stok === ihtiyaclar[i]));
        }
      }
    }
  });

  test('birimin payı: gelen ve giden hâl başına net; birimin içindeki satır sayılmaz, geri satırı düşer', () => {
    const p = birimPaylari([2, 3], [
      satir(1, 2, 10n), satir(2, 1, 4n, { geri: true }), satir(1, 3, 5n, { statuId: 7 }), satir(2, 3, 100n), satir(2, 9, 3n), satir(8, 9, 50n),
    ]);
    assert.deepEqual([...p.gelen], [[null, 6n], [7, 5n]]);
    assert.deepEqual([...p.giden], [[null, 3n]]);
    assert.equal(payToplami(p.gelen), 11n);
  });

  test('planlamanın verileni: pay bölünende artı, bölündüğü işte eksi; toplam sarfla aynı', () => {
    assert.deepEqual(
      emreVerilenler([{ emirId: 1, malzemeId: 5, miktar: '50.000' }], [
        { emirId: 1, malzemeId: 5, miktar: '-20.500' }, { emirId: 2, malzemeId: 5, miktar: '20.500' },
      ]).map((x) => [x.emirId, x.malzemeId, Number(x.miktar)]),
      [[1, 5, 29.5], [2, 5, 20.5]],
    );
  });

  test('sırayla alma: her kaynaktan en çok olanı kadar; yetmeyen ve eksi kaynak uydurulmaz', () => {
    const kaynaklar = [{ emirId: 1, olan: 3n }, { emirId: 2, olan: -4n }, { emirId: 3, olan: 5n }];
    assert.deepEqual(siraylaAl(6n, kaynaklar), [{ emirId: 1, miktar: 3n }, { emirId: 3, miktar: 3n }]);
    assert.deepEqual(siraylaAl(20n, kaynaklar), [{ emirId: 1, miktar: 3n }, { emirId: 3, miktar: 5n }]);
    assert.deepEqual(siraylaAl(0n, kaynaklar), []);
  });

  test('5070: dağıtılmış işin kullandığından partilere kalan; parti yalnız kendi payını karşılar', () => {
    const parti = (adet: number, artan = 0n, altlar: Parti[] = [], iptal = false): Parti => ({ adet: BigInt(adet) * 1000n, artan, altlar, iptal });
    const hesap = (kullanilan: bigint, partiler: Parti[], kayip = 0, tamSayi = false) => partilerdeKalan({ kullanilan, kayip: BigInt(kayip) * 1000n, partiler, tamSayi });
    assert.deepEqual(hesap(45_000n, [parti(5), parti(4)]), { kalan: 45_000n, partilerde: 0n });
    assert.deepEqual(hesap(45_000n, [parti(5, 45_000n), parti(4)]), { kalan: 45_000n, partilerde: 25_000n });
    assert.deepEqual(hesap(45_000n, [parti(5), parti(4, 0n, [], true)]), { kalan: 25_000n, partilerde: 0n });
    assert.deepEqual(hesap(45_000n, [parti(4, 0n, [], true), parti(3, 0n, [], true)], 2), { kalan: 10_000n, partilerde: 0n });
    // Yeniden bölünmüş partiye verilen, alt partilerinin payını bir kez karşılar.
    assert.deepEqual(hesap(45_000n, [parti(0, 25_000n, [parti(3, 15_000n), parti(2)]), parti(4)]), { kalan: 45_000n, partilerde: 25_000n });
    assert.deepEqual(hesap(45_000n, [parti(0, 25_000n, [parti(3), parti(2, 0n, [], true)]), parti(4)]), { kalan: 35_000n, partilerde: 15_000n });
    // 10 kg'ın 3 + 2 + 2'ye küsuratlı payları toplamı tutar; adet sayılan malzemede pay tam sayıdır.
    const uc = hesap(10_000n, [parti(3, 4_286n), parti(2, 2_857n), parti(2, 2_857n)]);
    assert.deepEqual(uc, { kalan: 10_000n, partilerde: 10_000n });
    assert.deepEqual(hesap(10_000n, [parti(5, 6_000n), parti(4, 4_000n)], 0, true), { kalan: 10_000n, partilerde: 10_000n });
  });

  test('ret metni hangi işin ne kadar kullandığını ve ne yapılacağını söyler', () => {
    const m = ellePayiKullanildi({ kullananlar: [{ emirNo: 'ORN-1/1', miktar: '4 kg' }, { emirNo: 'ORN-1/2', miktar: '2 kg' }], enCok: 1_500n, birim: 'kg', tamSayi: false });
    assert.match(m, /ORN-1\/1: 4 kg, ORN-1\/2: 2 kg\); en çok 1\.5 kg geri alınabilir\./);
    assert.match(m, /sayımını azaltın/);
  });
});
