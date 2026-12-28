import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BirakmaPayi, RedPayi } from '../stok/disari.ts';
import {
  adetSorusu, baskasindanBirakilabilen, birakmaAciklamasi, birakmaDagilimi, enCokBirakilir, hazirAdet, kapanisUyarilari, type KapanisLotu, lotNotlari, sorulacakLotlar, type UygunsuzlukAdi, yoldaKalan,
} from './karantina-kurallar.ts';

// KM-K90, KM-K91 (5383, T19): kapanışın soracağı, bırakacağı ve söyleyeceği (saf). Miktarlar binde tam sayıdır.
const YER = 10, KARANTINA = 11;
const adet = (n: number): bigint => BigInt(Math.round(n * 1000));
const red = (n: number, o: Partial<RedPayi> = {}): RedPayi => ({
  tur: 'uygunsuzluk', sahip: 'a', onceki: 'serbest', uretimEmriId: null, neden: null, konumId: YER, statuId: null, miktar: adet(n), ...o,
});
const pay = (hal: BirakmaPayi['hal'], n: number, o: Partial<BirakmaPayi> = {}): BirakmaPayi => ({
  ...red(n, { onceki: hal === 'serbest' || hal === 'sartli' ? hal : 'karar_bekliyor' }), partiId: 1, malzemeId: 7, karantinada: o.konumId === KARANTINA, hal, fason: false, karar: null, is: null,
  kararVerilemez: false, ...o,
});
const sayimda = (n: number): BirakmaPayi => pay('serbest', n, { tur: 'sayim', sahip: null, onceki: null });
// Satırlar paylardan kurulur; ayrilan: yoldaki teslime ayrılmış, yer başına.
const lot = (birakilan: BirakmaPayi[], o: Partial<KapanisLotu> & { ayrilan?: Partial<Record<number, number>> } = {}): KapanisLotu => {
  const { ayrilan = {}, ...oteki } = o;
  const paylar = [...birakilan, ...(o.kalan ?? [])];
  const satirlar = [...new Set(paylar.map((p) => p.konumId))].map((konumId) => {
    const giden = adet(ayrilan[konumId] ?? 0);
    return { konumId, statuId: null, karantina: konumId === KARANTINA, ayrilan: giden, kullanilabilir: paylar.filter((p) => p.konumId === konumId).reduce((t, p) => t + p.miktar, -giden) };
  });
  return { partiId: 1, lotNo: 'ORN-L1', birim: 'adet', paylar, belirsiz: 0n, satirlar, birakilan, kalan: [], kontrolHatali: false, ...oteki };
};
const adi: UygunsuzlukAdi = (kimlik) => ({ a: { no: 'NCR-A', mrb: 'Tamir' }, h: { no: 'NCR-H', mrb: 'Hurda' } })[kimlik] ?? null;
const sayi = (m: bigint): number => Number(m) / 1000;
const dagilim = (l: KapanisLotu, n: number, kapanan = 'a') => birakmaDagilimi(l, adet(n), kapanan).map(({ pay: p, miktar }) => [p.tur === 'sayim' ? 'sayim' : p.hal, sayi(miktar)]);

describe('Uygunsuzluk kapanışının adedi (saf)', () => {
  test('en çok bırakılabilir: reddedilmiş ve yoldaki teslime ayrılmış parça sayılmaz; her satır kendi parçasıyla sınırlıdır', () => {
    const l = lot([pay('serbest', 5), pay('reddedilmis', 2), pay('serbest', 3, { konumId: KARANTINA })], { ayrilan: { [YER]: 3 } });
    assert.deepEqual([sayi(enCokBirakilir(l)), sayi(yoldaKalan(l))], [7, 1], 'yerindeki 7 kırmızının 4 tanesi eldedir');
    assert.equal(sayi(enCokBirakilir(lot([pay('reddedilmis', 2)]))), 0);
    assert.equal(sayi(enCokBirakilir(lot([pay('serbest', 5)], { ayrilan: { [YER]: 5 } }))), 0);
  });

  test('hazır adet, çıkışı ayırt edilemeyen kırmızıyı ve hatalı çıkmış lotun kontrol görmemiş parçasını düşer', () => {
    const l = lot([pay('serbest', 5), pay('kontrolsuz', 3)]);
    assert.deepEqual([{}, { belirsiz: adet(2) }, { kontrolHatali: true }, { belirsiz: adet(2), kontrolHatali: true }, { belirsiz: adet(7), kontrolHatali: true }]
      .map((o) => sayi(hazirAdet({ ...l, ...o }))), [8, 6, 5, 3, 0]);
  });

  test('istenen adet sırayla serbest, şartlı, karar bekleyen, giriş kontrolü bekleyen, kontrolsüz ve sayımda bulunandan düşer', () => {
    const l = lot([sayimda(1), pay('kontrolsuz', 1), pay('giris_kontrolu', 1), pay('karar_bekliyor', 2), pay('sartli', 3), pay('reddedilmis', 9), pay('serbest', 4)]);
    const hepsi = [['serbest', 4], ['sartli', 3], ['karar_bekliyor', 2], ['giris_kontrolu', 1], ['kontrolsuz', 1], ['sayim', 1]];
    assert.deepEqual([12, 13].map((n) => dagilim(l, n)), [hepsi, hepsi], 'tam ve bir fazla');
    assert.deepEqual(dagilim(l, 11), hepsi.slice(0, 5), 'bir eksik');
    assert.deepEqual([dagilim(l, 5.5), dagilim(l, 0)], [[['serbest', 4], ['sartli', 1.5]], []]);
  });

  test('aynı hâlde önce kapanan uygunsuzluğun kendi parçası, sonra karantinadaki, sonra fasondan dönen; yoldakine dokunulmaz', () => {
    const oteki = pay('serbest', 2, { sahip: 'b' }), kendi = pay('serbest', 2), karantinada = pay('serbest', 2, { konumId: KARANTINA }), fason = pay('serbest', 2, { konumId: KARANTINA, fason: true });
    const sirali = (l: KapanisLotu, n: number) => birakmaDagilimi(l, adet(n), 'a').map(({ pay: p, miktar }) => [[oteki, kendi, karantinada, fason].indexOf(p), sayi(miktar)]);
    assert.deepEqual(sirali(lot([oteki, kendi, karantinada, fason]), 7), [[3, 2], [2, 2], [1, 2], [0, 1]]);
    assert.deepEqual(sirali(lot([oteki, kendi, karantinada], { ayrilan: { [YER]: 3 } }), 6), [[2, 2], [1, 1]], 'yerindeki 4 parçanın 3 tanesi yolda');
  });

  test('kapanış, bırakılabilecek her lotun adedi bildirildiyse yazılır; sıfır adettir, fazlası ve listede olmayan lot yeniden sorulur', () => {
    const lotlar = [lot([pay('serbest', 3)]), lot([pay('reddedilmis', 2)], { partiId: 2 }), lot([pay('serbest', 0.5)], { partiId: 3 })];
    const soru = (...istenen: [number, number][]) => adetSorusu(lotlar, new Map(istenen.map(([p, n]) => [p, adet(n)])));
    assert.equal(soru(), 'serbestMiktarGerekli');
    assert.deepEqual([soru([1, 3], [3, 0.5]), soru([1, 0], [3, 0]), soru([1, 3], [3, 0.5], [2, 0])], [null, null, null]);
    for (const eksik of [soru([1, 3]), soru([1, 3.001], [3, 0.5]), soru([1, 3], [3, 0.5], [2, 1]), soru([1, 3], [3, 0.5], [9, 1])]) assert.equal(eksik, 'serbestMiktarDegisti');
    assert.equal(adetSorusu([lotlar[1]!], new Map()), null, 'bırakılacak parça yoksa sorulmaz');
  });

  test('sorulan lot: en çok, farklıysa hazır yazacak adet, sayımda bulunan ve notlar; bırakılacak parçası olmayan lot listede yoktur', () => {
    assert.deepEqual(sorulacakLotlar([lot([pay('serbest', 5)]), lot([pay('reddedilmis', 2)], { partiId: 2 })], adi), [{ partiId: 1, lotNo: 'ORN-L1', redMiktar: '5', sayimdaBulunan: null }]);
    const l = lot([pay('serbest', 4), sayimda(1)], { belirsiz: adet(2), kalan: [red(2, { tur: 'baska', sahip: null, neden: 'ilk_parca' })] });
    assert.deepEqual(sorulacakLotlar([l], adi), [{
      partiId: 1, lotNo: 'ORN-L1', redMiktar: '5', sayimdaBulunan: '1', onerilen: '3',
      notlar: ['2 adet ilk parçada reddedildi, kırmızı kalır.', 'Lottan çıkan 2 adet kırmızının hangi karardan olduğu bilinmiyor; hazır yazan adet onu düşer.'],
    }]);
  });
});

describe('Uygunsuzluk kapanışının söyledikleri (saf)', () => {
  const uyarilar = (l: KapanisLotu, n: number) => kapanisUyarilari(l, adi, birakmaDagilimi(l, adet(n), 'a'));

  test('kırmızı kalanın nedeni adıyla yazar, aynı nedenler toplanır; pencerede "kalır", kapanışta "kaldı" der', () => {
    const baska = (neden: RedPayi['neden'], n = 1): RedPayi => red(n, { tur: 'baska', sahip: null, neden });
    const l = lot([pay('reddedilmis', 2)], {
      kalan: [baska('ilk_parca'), baska('ilk_parca', 2), baska('olcum'), baska('lot_reddi'), baska('numune'), baska('giris_kontrolu'), baska('diger'), red(4, { sahip: 'h' }), red(1, { sahip: 'silinen' }), sayimda(3)],
    });
    const kirmizi = (son: string): string[] => [
      `3 adet ilk parçada reddedildi, ${son}.`, `1 adet ölçümle ayrılıp reddedildi, ${son}.`, `1 adet lot reddiyle ayrıldı, ${son}.`, `1 adet numunede reddedildi, ${son}.`,
      `1 adet giriş kontrolünde hatalı çıktı, ${son}.`, `1 adet başka bir kararla ayrılmış, ${son}.`, `4 adet NCR-H (Hurda) ile ayrılmış, ${son}.`, `1 adet silinmiş bir uygunsuzluktan, ${son}.`,
      `2 adet reddedilmişti, ${son}.`,
    ];
    assert.deepEqual(lotNotlari(l, adi), kirmizi('kırmızı kalır'));
    assert.deepEqual(uyarilar(l, 0), kirmizi('kırmızı kaldı').map((c) => `Lot ORN-L1: ${c}`));
  });

  test('önceki hâline dönenin neyi bekleyeceği yazar; birim lotundur', () => {
    const birakilan = [
      pay('serbest', 5), pay('karar_bekliyor', 2, { karar: 'ilk_parca' }), pay('karar_bekliyor', 1, { karar: 'olcum' }), pay('karar_bekliyor', 1, { karar: 'kalite' }), pay('giris_kontrolu', 3),
      pay('kontrolsuz', 1.5), pay('serbest', 1, { onceki: 'karar_bekliyor', kararVerilemez: true }),
    ];
    const l = lot(birakilan, { birim: 'kg' });
    assert.deepEqual(lotNotlari(l, adi), [
      '2 kg ilk parça kararını bekliyordu, yeniden bekler.', '1 kg ölçüm kararını bekliyordu, yeniden bekler.', '1 kg kalite kararını bekliyordu, yeniden bekler.', '3 kg giriş kontrolünü bekler.',
      '1.5 kg giriş kontrolü görmedi.', '1 kg kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest kalır.',
    ]);
    assert.ok(lotNotlari({ ...l, kontrolHatali: true }, adi).includes('1.5 kg giriş kontrolü görmedi; lotun kontrolünde hatalı parça çıkmıştı.'));
    assert.deepEqual(uyarilar({ ...l, lotNo: null }, 14.5), [
      '2 kg ilk parça kararını yeniden bekliyor.', '1 kg ölçüm kararını yeniden bekliyor.', '1 kg kalite kararını yeniden bekliyor.', '3 kg giriş kontrolünü bekliyor.',
      '1.5 kg giriş kontrolü görmeden serbest bırakıldı.', '1 kg kararını bekliyordu; iş emri kapandığı için karar verilemez, serbest bırakıldı.',
    ].map((c) => `Lot 1: ${c}`));
    assert.deepEqual(uyarilar(l, 5), ['Lot ORN-L1: 9.5 kg bırakılmadı, kırmızı kaldı.'], 'yalnız serbest parça bırakıldıysa ötekilerin neyi beklediği söylenmez, kaldığı söylenir');
  });

  test('sıfır yazılınca ve yoldaki parça kırmızı kalınca söyler', () => {
    assert.deepEqual(uyarilar(lot([pay('serbest', 5)]), 0), ['Lot ORN-L1: 5 adet bırakılmadı, kırmızı kaldı.']);
    assert.deepEqual(uyarilar(lot([pay('serbest', 5)], { ayrilan: { [YER]: 2 } }), 3), ['Lot ORN-L1: yoldaki teslime ayrılmış 2 red parça bırakılamadı, red kaldı.']);
  });

  test('5385: bırakmayan kararla kapanmış kaydın saydığı kırmızı kalır ve söylenir; "Yeniden işle" ile sayılan bırakılabilir, kontrolü sorulur', () => {
    const l = lot([pay('serbest', 5)], { kalan: [{ ...red(3), sayan: 'h' }, { ...red(1, { tur: 'sayim', sahip: null }), sayan: 'h' }], yenidenIslenen: [{ sayan: 'y', miktar: adet(2) }], belirsiz: adet(1) });
    assert.deepEqual([sayi(enCokBirakilir(l)), sayi(hazirAdet(l))], [5, 4]);
    assert.deepEqual(lotNotlari(l, adi).slice(0, 2), ['4 adet NCR-H (Hurda) kaydında da sayılı, kırmızı kalır.', '2 adet y kaydında da sayılı; kontrolü geçtiyse yazın.']);
    assert.deepEqual(uyarilar(l, 5), ['Lot ORN-L1: 4 adet NCR-H (Hurda) kaydında da sayılı, kırmızı kaldı.']);
  });

  test('stok hareketi, parçanın sonradan sorulacak hâlini yazar', () => {
    const yazi = (l: KapanisLotu, n: number) => { const b = birakmaDagilimi(l, adet(n), 'a'); return b.map((x) => birakmaAciklamasi('Karar', l, b, x)); };
    assert.deepEqual(yazi(lot([pay('serbest', 5), pay('kontrolsuz', 2), sayimda(1)]), 8), ['Karar', 'Karar · giriş kontrolsüz 2', 'Karar (1 parça sayımda bulundu)']);
    const l = lot([pay('serbest', 5)], { belirsiz: adet(2) });
    assert.deepEqual([3, 4, 5].map((n) => yazi(l, n)), [['Karar'], ['Karar · çıkışı ayırt edilemeyen 1 adet dahil'], ['Karar · çıkışı ayırt edilemeyen 2 adet dahil']]);
    assert.deepEqual(yazi({ ...l, belirsiz: adet(9) }, 3), ['Karar · çıkışı ayırt edilemeyen 3 adet dahil'], 'bırakılandan çok olmaz');
  });

  test('serbest bırakmayan kararla kapanışta, tamir kararıyla kapanmış başka uygunsuzluğun bırakılmamış parçası söylenir', () => {
    const l = { partiId: 1, lotNo: null, birim: 'adet', paylar: [red(2), red(1, { onceki: 'sartli' }), red(4, { sahip: 'h' }), red(1, { sahip: 'silinen' }), red(3, { tur: 'baska', sahip: null, neden: 'olcum' })] };
    assert.deepEqual(baskasindanBirakilabilen(l, adi, (kimlik) => kimlik !== 'h'), ['Lot 1: 3 adet NCR-A (Tamir) ile serbest bırakılabilir, kırmızı kaldı.']);
    assert.deepEqual(baskasindanBirakilabilen(l, adi, () => false), []);
  });
});
