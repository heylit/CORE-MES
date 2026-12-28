import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RedPayi, UygunsuzlukAdayi } from '../stok/disari.ts';
import { etkilenenAdaylar, etkilenenSecimi, etkilenenSorusu, kaydaSayilir, kendiUretimLotlari, KIRMIZI_SAYILAN_ALANI, sayilanaEkle, sayilaniYaz, sayilanKirmizilar, siraylaSecim, type EtkilenenAday, type SayilanKirmizi, urununParcalari } from './etkilenen-parca-kurallar.ts';

// 5385: uygunsuzlukta hangi parçanın etkilendiği (saf). G ve T numaraları planın kabul tablosudur. Miktarlar binde tam sayıdır.
const adet = (n: number): bigint => BigInt(Math.round(n * 1000));
const NCR = 'orn-bu';
type Satir = Partial<Omit<UygunsuzlukAdayi, 'miktar' | 'yolda'>> & { miktar: number; yolda?: number };
const satir = ({ miktar, yolda = 0, ...o }: Satir): UygunsuzlukAdayi =>
  ({ partiId: 1, malzemeId: 1, konumId: 10, statuId: null, statuAdi: null, konum: 'RAF-1', kalite: 'serbest', hatali: false, ...o, miktar: adet(miktar), yolda: adet(yolda) });
const OP10 = { statuId: 110, statuAdi: 'OP 10 Torna' }, OP20 = { statuId: 120, statuAdi: 'OP 20 Freze' };
type Red = Partial<Omit<RedPayi, 'miktar'>> & { miktar: number };
const red = ({ miktar, ...o }: Red): RedPayi => ({ tur: 'baska', sahip: null, onceki: null, uretimEmriId: null, neden: 'ilk_parca', konumId: 10, statuId: null, ...o, miktar: adet(miktar) });
const redler = (l: RedPayi[], partiId = 1): Map<number, { paylar: RedPayi[] }> => new Map([[partiId, { paylar: l }]]);
const adaylar = (satirlar: (UygunsuzlukAdayi & { uretimEmriId?: number })[], r: Map<number, { paylar: RedPayi[] }> = new Map(), sayilan: SayilanKirmizi[] = []): EtkilenenAday[] => etkilenenAdaylar(satirlar, r, sayilan, NCR);
const oz = (l: readonly { aday: EtkilenenAday; miktar: bigint }[]): [string, number][] => l.map(({ aday, miktar }) => [aday.kirmizi === null ? aday.parca ?? 'ham' : `kırmızı ${String(aday.kirmizi.neden ?? aday.kirmizi.sahip)}`, Number(miktar) / 1000]);
const secilen = (a: EtkilenenAday[], istenen: number | null, cevap?: { anahtar: string; miktar: string }[]): [string, number][] | string => {
  const s = etkilenenSecimi(a, istenen === null ? null : adet(istenen), cevap);
  return 'soru' in s ? s.soru : oz(s.secilen);
};
const LOTLAR = new Map([[1, { lotNo: 'LT-000001', birim: 'adet', kod: 'ORN-HM-1' }], [2, { lotNo: 'LT-000002', birim: 'adet', kod: 'ORN-HM-1' }]]);
const soru = (a: EtkilenenAday[], istenen = 5, onceki = 0) => etkilenenSorusu(a, adet(istenen), adet(onceki), LOTLAR, (k) => (k === 'orn-a' ? 'NCR-A' : null), (e) => `ORN-IE-${e}`).etkilenenParcalar;
const anahtar = (a: EtkilenenAday[], n: number): string => soru(a).satirlar[n]!.anahtar;

describe('sorulur mu', () => {
  test('G1, G2: kırmızı 2, serbest 5, miktar 2: hangisi olduğu belli değildir', () => {
    assert.equal(secilen(adaylar([satir({ miktar: 5 }), satir({ miktar: 2, kalite: 'red' })], redler([red({ miktar: 2 })])), 2), 'etkilenenGerekli');
  });
  test('G3: miktar lottakinin tam kendisiyse ya da fazlasıysa hepsi etkilenmiştir; bir eksiği sorulur', () => {
    const a = adaylar([satir({ miktar: 5 }), satir({ miktar: 2, kalite: 'red' })], redler([red({ miktar: 2 })]));
    for (const m of [7, 8]) assert.deepEqual(secilen(a, m), [['ham', 5], ['kırmızı ilk_parca', 2]], String(m));
    assert.equal(secilen(a, 6), 'etkilenenGerekli');
  });
  test('G4: tek satır varsa hangisi olduğu fark etmez; yalnız kırmızıysa sayılır', () => {
    assert.deepEqual(secilen(adaylar([satir({ miktar: 40 })]), 5), [['ham', 5]]);
    assert.deepEqual(secilen(adaylar([satir({ miktar: 4, kalite: 'red' })], redler([red({ miktar: 4 })])), 3), [['kırmızı ilk_parca', 3]]);
  });
  test('G14, U1: miktar boşsa sorulmaz; kırmızı olmayanın hepsi ayrılır, o anki kırmızı sayılır', () => {
    const a = adaylar([satir({ miktar: 20 }), satir({ miktar: 20, ...OP10 }), satir({ miktar: 3, kalite: 'red' })], redler([red({ miktar: 3 })]));
    assert.deepEqual(secilen(a, null), [['ham', 20], ['OP 10 Torna', 20], ['kırmızı ilk_parca', 3]]);
  });
  test('yoldaki parça toplama girer, seçilemez: miktar yoldakini de kapsıyorsa sorulmaz, kapsamıyorsa sorulur', () => {
    const a = adaylar([satir({ miktar: 28, yolda: 8 })]);
    assert.deepEqual(secilen(a, 28), [['ham', 20]]);
    assert.equal(secilen(a, 27), 'etkilenenGerekli');
    assert.deepEqual(secilen(a, null), [['ham', 20]]);
  });
  test('ayrılmış hatalı parça toplama girer, seçilemez; yalnız o varsa ya da miktar boşsa dokunulmaz', () => {
    const hatali = satir({ miktar: 1, partiId: 2, kalite: 'karar_bekliyor', hatali: true }), a = adaylar([satir({ miktar: 9 }), hatali]);
    assert.equal(secilen(a, 1), 'etkilenenGerekli', 'kastedilen o olabilir: sağlam parça kendiliğinden ayrılmaz');
    assert.deepEqual(soru(a, 1).satirlar.map((s) => s.hal), ['serbest', 'hatali']);
    assert.equal(secilen(a, 1, [{ anahtar: anahtar(a, 1), miktar: '1' }]), 'etkilenenDegisti');
    assert.deepEqual([secilen(a, 10), secilen(a, null), secilen(adaylar([hatali]), 1)], [[['ham', 9]], [['ham', 9]], []]);
    assert.deepEqual(oz(siraylaSecim(adaylar([hatali, satir({ miktar: 9 })]), adet(2))), [['ham', 2]]);
  });
  test('T7: bütün satırlar yoldaysa pencere açılmaz, hiçbir şey ayrılmaz', () => { assert.deepEqual(secilen(adaylar([satir({ miktar: 20, yolda: 20 })]), 5), []); });
  test('ayrılacak bir şey kalmadıysa ya da lotta parça yoksa sorulmaz', () => {
    assert.deepEqual(secilen(adaylar([satir({ miktar: 5 }), satir({ miktar: 5, ...OP10 })]), 0), []);
    assert.deepEqual(secilen([], 5), []);
  });
  test('T1: kaydın kendi ayırdığı kırmızı toplama girmez ve seçilemez', () => {
    const a = adaylar([satir({ miktar: 35 }), satir({ miktar: 5, kalite: 'red' })], redler([red({ miktar: 5, tur: 'uygunsuzluk', sahip: NCR, neden: null })]));
    assert.deepEqual(secilen(a, 3), [['ham', 3]]);
    assert.equal(secilen(a, 3, [{ anahtar: anahtar(a, 1), miktar: '3' }]), 'etkilenenDegisti');
  });
});

describe('cevap', () => {
  const a = adaylar([satir({ miktar: 20 }), satir({ miktar: 20, ...OP10 }), satir({ miktar: 9, yolda: 9, konumId: 11 }), satir({ miktar: 7, kalite: 'red' })],
    redler([red({ miktar: 2 }), red({ miktar: 5, tur: 'uygunsuzluk', sahip: 'orn-a', neden: null })]));
  const [op10, ham, ilkParca, ncrA, yolda] = [0, 1, 2, 3, 4].map((n) => anahtar(a, n)) as [string, string, string, string, string];
  const cevapla = (...l: [string, string][]) => secilen(a, 5, l.map(([x, miktar]) => ({ anahtar: x, miktar })));
  test('seçilen ayrılır; az olabilir, 0 yazılan satır stoğa gitmez, ondalık kalır', () => {
    assert.deepEqual(cevapla([op10, '5']), [['OP 10 Torna', 5]]);
    assert.deepEqual(cevapla([op10, '1'], [ncrA, '2.125'], [ham, '0']), [['OP 10 Torna', 1], ['kırmızı orn-a', 2.125]]);
    assert.deepEqual(cevapla([ham, '0']), []);
  });
  test('T6: aynı yerde iki nedenle kırmızı duran parça iki satırdır', () => { assert.deepEqual(cevapla([ilkParca, '2'], [ncrA, '3']), [['kırmızı ilk_parca', 2], ['kırmızı orn-a', 3]]); });
  test('G8: toplam fazlaysa kabul edilmez', () => { assert.equal(cevapla([op10, '3'], [ham, '2.001']), 'etkilenenFazla'); });
  test('G9: satırda o kadar parça kalmadıysa, satır yoksa ya da yoldaysa yeniden sorulur', () => {
    for (const l of [[ilkParca, '3'], ['1|99||serbest||||', '1'], [yolda, '1']] as [string, string][]) assert.equal(cevapla(l), 'etkilenenDegisti', l[0]);
  });
  test('artık sorulması gerekmeyen kayıtta da verilen cevap geçerlidir', () => {
    const tek = adaylar([satir({ miktar: 40 })]);
    assert.deepEqual(secilen(tek, 5, [{ anahtar: anahtar(tek, 0), miktar: '3' }]), [['ham', 3]]);
  });
});

describe('soru', () => {
  test('sıra: adımdan geçmiş kullanılabilir (en ileri başta), bekleyen, işlenmemiş, zaten kırmızı, yolda, bu kaydın ayırdığı', () => {
    const a = adaylar([
      satir({ miktar: 3, kalite: 'red' }), satir({ miktar: 20, yolda: 8 }), satir({ miktar: 4, ...OP10, kalite: 'karar_bekliyor' }), satir({ miktar: 5, ...OP10 }), satir({ miktar: 6, ...OP20, kalite: 'sartli', konum: 'IST-2', konumId: 12 }),
    ], redler([red({ miktar: 1, tur: 'uygunsuzluk', sahip: NCR, neden: null }), red({ miktar: 2, tur: 'uygunsuzluk', sahip: 'orn-a', neden: null })]));
    const s = soru(a, 5, 1);
    assert.deepEqual(s.satirlar.map((x) => [x.parca, x.hal, x.aciklama, x.enCok]), [
      ['OP 20 Freze bitmiş', 'sartli', 'IST-2', '6'], ['OP 10 Torna bitmiş', 'serbest', 'RAF-1', '5'], ['OP 10 Torna bitmiş', 'karar_bekliyor', 'RAF-1', '4'],
      ['İşlenmemiş malzeme', 'serbest', 'RAF-1', '12'], ['İşlenmemiş malzeme', 'kirmizi', 'RAF-1, NCR-A ile ayrıldı', '2'],
      ['İşlenmemiş malzeme', 'yolda', 'RAF-1', '8'], ['İşlenmemiş malzeme', 'kendi', 'RAF-1', '1'],
    ]);
    assert.deepEqual([s.lotlar, s.miktar, s.onceki, s.birim], [['LT-000001'], '5', '1', 'adet']);
    assert.equal(new Set(s.satirlar.map((x) => x.anahtar)).size, 7);
  });
  test('birden çok lotta satır lotla başlar; adımdan geçmiş parçası olmayan lotta malzemenin kodu yazar', () => {
    const s = soru(adaylar([satir({ miktar: 5 }), satir({ miktar: 6, partiId: 2, kalite: 'red' })], redler([red({ miktar: 4, neden: null }), red({ miktar: 2, tur: 'uygunsuzluk', sahip: 'orn-silinmis' })], 2)));
    assert.deepEqual(s.satirlar.map((x) => [x.parca, x.aciklama]), [
      ['ORN-HM-1', 'LT-000001, RAF-1'], ['ORN-HM-1', 'LT-000002, RAF-1, başka bir kararla ayrılmış'], ['ORN-HM-1', 'LT-000002, RAF-1, silinmiş bir uygunsuzluktan'],
    ]);
    assert.equal(s.onceki, null);
  });
});

describe('üretimdeki parça (ikinci dilim)', () => {
  const payli = (uretimEmriId: number, miktar: number, o: Partial<Satir> = {}) => ({ ...satir({ miktar, ...OP10, ...o }), uretimEmriId });
  test('kırmızının önce emrin adına yazılmış olanı sonra adsızı emrin payıdır; ötekinin kırmızısı satır olmaz', () => {
    const r = redler([red({ miktar: 4, statuId: 110, neden: 'olcum', uretimEmriId: 8 }), red({ miktar: 3, statuId: 110 }), red({ miktar: 2, statuId: 110, tur: 'uygunsuzluk', sahip: 'orn-a', neden: null, uretimEmriId: 7 })]);
    const kirmizilar = (l: EtkilenenAday[]) => l.map((a) => [a.uretimEmriId, a.kirmizi?.neden ?? a.kirmizi?.sahip, Number(a.miktar) / 1000]);
    assert.deepEqual(kirmizilar(adaylar([payli(7, 4, { kalite: 'red' })], r)), [[7, 'orn-a', 2], [7, 'ilk_parca', 2]]);
    assert.deepEqual(kirmizilar(adaylar([payli(7, 4, { kalite: 'red' }), payli(8, 6, { kalite: 'red' })], r)), [[7, 'orn-a', 2], [7, 'ilk_parca', 2], [8, 'olcum', 4], [8, 'ilk_parca', 1]], 'aynı parça iki emre yazılmaz');
  });
  test('iki emrin parçası ayrı satırdır ve iş emriyle ayrılır; tek emirde numara yazmaz', () => {
    const iki = adaylar([payli(7, 6), payli(8, 5)]);
    assert.deepEqual(soru(iki).satirlar.map((x) => [x.parca, x.aciklama, x.enCok]), [['OP 10 Torna bitmiş', 'RAF-1, iş emri ORN-IE-7', '6'], ['OP 10 Torna bitmiş', 'RAF-1, iş emri ORN-IE-8', '5']]);
    assert.equal(new Set(soru(iki).satirlar.map((x) => x.anahtar)).size, 2);
    assert.deepEqual(soru(adaylar([payli(7, 6), payli(7, 1, { kalite: 'karar_bekliyor' })])).satirlar.map((x) => x.aciklama), ['RAF-1', 'RAF-1']);
  });
  test('sayılan kırmızı emriyle yazılır ve o emrin satırından düşer', () => {
    const r = redler([red({ miktar: 3, statuId: 110, uretimEmriId: 7 }), red({ miktar: 3, statuId: 110, uretimEmriId: 8 })]);
    const satirlar = [payli(7, 3, { kalite: 'red' }), payli(8, 3, { kalite: 'red' })], a = adaylar(satirlar, r);
    const sayilan = sayilanaEkle([], [{ aday: a.find((x) => x.uretimEmriId === 8)!, miktar: adet(2) }], 41);
    assert.deepEqual(sayilan.map((x) => [x.uretimEmriId, Number(x.miktar)]), [[8, 2000]]);
    assert.deepEqual(adaylar(satirlar, r, sayilan).map((x) => [x.uretimEmriId, Number(x.miktar)]), [[7, 3000], [8, 1000]]);
  });
  test('lottan bulunan lot ve yazılmayan lot süzülür; ayrılmış parçanın lotu parça çıksa da kaydındır', () => {
    const l = [payli(7, 5), payli(7, 5, { partiId: 2 }), payli(7, 5, { partiId: 3, malzemeId: 9 })];
    const lotlari = (g: { lotun?: number[]; lotlar?: number[] | null; malzemeNo?: number | null }): number[] => urununParcalari(l, { lotun: [], lotlar: null, malzemeNo: null, ...g }).map((x) => x.partiId);
    assert.deepEqual([lotlari({}), lotlari({ lotun: [1] }), lotlari({ lotlar: [2] }), lotlari({ malzemeNo: 9 })], [[1, 2, 3], [2, 3], [2], [3]]);
    const kendi = [{ partiId: 1, uretimEmriId: 7 }, { partiId: 2, uretimEmriId: 8 }, { partiId: 3, uretimEmriId: null }, { partiId: 4 }];
    assert.deepEqual(kendiUretimLotlari(kendi, { lotun: [], lotlar: null, emirler: [7] }), [1]);
    assert.deepEqual(kendiUretimLotlari(kendi, { lotun: [], lotlar: [2, 3], emirler: [7, 8] }), [2]);
    assert.deepEqual(kendiUretimLotlari(kendi, { lotun: [1], lotlar: null, emirler: [7] }), []);
  });
  test('üretimdeki lotta başka emrin parçası kaydın miktarına sayılmaz; emri yazılmamış olan ve kaydın kendi lotu sayılır', () => {
    const say = (uretimEmriId: number | null | undefined, g: { lotun?: number[]; emirler?: number[] } = {}): boolean => kaydaSayilir({ partiId: 1, uretimEmriId }, { lotun: [], emirler: [7, 71], ...g });
    assert.deepEqual([say(7), say(71), say(8), say(null), say(undefined)], [true, true, false, true, true]);
    assert.deepEqual([say(8, { lotun: [1] }), say(8, { emirler: [] })], [true, true]);
  });
});

describe('sayılan kırmızı', () => {
  const say = (miktar: number, o: Partial<SayilanKirmizi> = {}): SayilanKirmizi => ({ partiId: 1, konumId: 10, statuId: null, tur: 'baska', sahip: null, neden: 'ilk_parca', ...o, miktar: adet(miktar) });
  test('daha önce sayılan yeniden seçilemez; parça yer değiştirdiyse yeni yerinden düşer', () => {
    const satirlar = [satir({ miktar: 10 }), satir({ miktar: 3, kalite: 'red' }), satir({ miktar: 2, kalite: 'red', konumId: 20 })];
    const r = redler([red({ miktar: 3 }), red({ miktar: 2, konumId: 20 })]);
    const kalan = (s: SayilanKirmizi[]): number[] => soru(adaylar(satirlar, r, s)).satirlar.filter((x) => x.hal === 'kirmizi').map((x) => Number(x.enCok));
    assert.deepEqual(kalan([]), [3, 2]);
    assert.deepEqual(kalan([say(2)]), [1, 2]);
    assert.deepEqual(kalan([say(4)]), [1]);
    assert.deepEqual(kalan([say(1, { konumId: 99 }), say(3)]), [1]);
    assert.deepEqual(kalan([say(3, { neden: 'giris_kontrolu' })]), [3, 2], 'başka nedenle kırmızı olan başka parçadır');
  });
  test('seçilen kırmızı kayda eklenir, kırmızı olmayan eklenmez; aynı satır toplanır', () => {
    const a = adaylar([satir({ miktar: 10 }), satir({ miktar: 3, kalite: 'red' })], redler([red({ miktar: 3 })]));
    const s = sayilanaEkle([say(1)], a.map((aday) => ({ aday, miktar: adet(2) })), 41);
    assert.deepEqual(s, [say(3)]);
    assert.deepEqual(sayilanaEkle([], [{ aday: a.find((x) => x.kirmizi !== null)!, miktar: adet(2) }], 41), [say(2, { sayildi: 41 })], 'ne zaman sayıldığı yazılır');
  });
  const govde = { no: 'x', durum: 'Açık', lot: 'LT-000001' }, yazili = { ...govde, [KIRMIZI_SAYILAN_ALANI]: [{ ...say(2), miktar: '2' }] };
  test('G13, T3: istemcinin değeri sayılmaz; gelmese de eski gelse de kaydın değeri durur', () => {
    const uydurma = { ...govde, [KIRMIZI_SAYILAN_ALANI]: [{ ...say(9), miktar: '9' }] };
    assert.deepEqual(sayilaniYaz('ncr', null, uydurma, null), govde);
    for (const g of [govde, uydurma]) assert.deepEqual(sayilaniYaz('ncr', yazili, g, null), yazili);
    assert.deepEqual(sayilaniYaz('ncr', yazili, uydurma, [say(3)])[KIRMIZI_SAYILAN_ALANI], [{ ...say(3), miktar: '3' }]);
    assert.deepEqual(sayilaniYaz('ncr', yazili, govde, []), govde);
    assert.deepEqual(sayilanKirmizilar(yazili), [say(2)]);
    assert.equal(sayilaniYaz('dof', null, uydurma, null), uydurma, 'yalnız uygunsuzluğun alanıdır');
  });
  test('açık kaydın lotu ve iş emri silinince sayılan düşer; kapanışta silinse de durur', () => {
    assert.deepEqual(sayilaniYaz('ncr', yazili, { ...govde, lot: ' ' }, null), { ...govde, lot: ' ' });
    assert.ok(KIRMIZI_SAYILAN_ALANI in sayilaniYaz('ncr', yazili, { ...govde, lot: '', durum: 'Kapalı' }, null));
    assert.ok(KIRMIZI_SAYILAN_ALANI in sayilaniYaz('ncr', yazili, { ...govde, lot: '', emir: '2026-0012' }, null));
  });
});

test('soracak yeri olmayan yazmada kırmızı olmayan parça verilen sırayla ayrılır', () => {
  const a = adaylar([satir({ miktar: 4, ...OP10 }), satir({ miktar: 6, yolda: 1 }), satir({ miktar: 3, kalite: 'red' })], redler([red({ miktar: 3 })]));
  assert.deepEqual(oz(siraylaSecim(a, adet(7))), [['OP 10 Torna', 4], ['ham', 3]]);
  assert.deepEqual(oz(siraylaSecim(a, adet(50))), [['OP 10 Torna', 4], ['ham', 5]]);
  assert.deepEqual(oz(siraylaSecim(a, adet(4))), [['OP 10 Torna', 4]]);
});
