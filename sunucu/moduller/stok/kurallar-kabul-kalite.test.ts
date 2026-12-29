import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { elleDonusPaylari, firmayaDonduUyarisi, geriVerilecekler, giristenSonraCevrilen, kararliSatirEslemesi, kendiLotunaDonduMu, type DogruKabulSatiri, type DonenHal, type DonusYeri, type EskiKabulSatiri } from './kurallar/kabul-kalite.ts';

const eski = (ek: Partial<EskiKabulSatiri> = {}): EskiKabulSatiri => ({
  malzemeId: 1, malzemeAdi: 'ORN parça', birim: null, miktar: '10', konumId: 5, partiId: 100, lotNo: 'LT-ORN', tedarikciPartiNo: 'ORN-TP', dokumNo: null, sertifikaNo: null, kararAlan: 3000n, lotaGiren: 10_000n, kendiLotu: false, kendiligindenKontrole: true, ...ek,
});
const dogru = (miktar: string, ek: Partial<DogruKabulSatiri> = {}): DogruKabulSatiri => ({ malzemeId: 1, miktar, konumId: 5, partiId: null, parti: null, ...ek });
const sonuc = (e: EskiKabulSatiri[], d: DogruKabulSatiri[]) => { const r = kararliSatirEslemesi(e, d); return 'engel' in r ? r.engel.alan : [...r.esleme]; };

describe('kararı olan lotun kabul satırı', () => {
  test('aynı kartın satırları sırayla eşlenir, araya giren başka kart sırayı bozmaz; kararsız lot eşlenmez', () => {
    const kararsiz = eski({ partiId: 101, kararAlan: 0n });
    assert.deepEqual(sonuc([kararsiz, eski()], [dogru('10'), dogru('7')]), [[1, 1]]);
    assert.deepEqual(sonuc([eski({ malzemeId: 2, partiId: 102, kararAlan: 0n }), eski()], [dogru('7'), dogru('1', { malzemeId: 2 })]), [[0, 1]]);
    assert.deepEqual(sonuc([kararsiz], [dogru('1'), dogru('2')]), []);
  });
  test('sınır: karar alan adede kadar iner; aynı lotun iki satırı birlikte ölçülür', () => {
    assert.deepEqual(sonuc([eski()], [dogru('3')]), [[0, 0]]);
    assert.equal(sonuc([eski()], [dogru('2.999')]), 'satirlar.0.miktar');
    const iki = [eski({ miktar: '6' }), eski({ miktar: '4' })];
    assert.deepEqual(sonuc(iki, [dogru('0'), dogru('3')]), [[0, 0], [1, 1]]);
    assert.equal(sonuc(iki, [dogru('0'), dogru('2')]), 'satirlar.0.miktar');
  });
  test('kabulün tamamı kalkınca lot boşalır; lota başka kabul de girmişse karar alan orada durur', () => {
    for (const d of [[], [dogru('0')], [dogru('5', { malzemeId: 9 })]]) assert.deepEqual(kararliSatirEslemesi([eski()], d), { esleme: new Map(), bosalanlar: [100] });
    assert.deepEqual(kararliSatirEslemesi([eski({ lotaGiren: 14_000n })], []), { esleme: new Map(), bosalanlar: [] });
    const ileti = (e: EskiKabulSatiri, d: DogruKabulSatiri[]): string => { const r = kararliSatirEslemesi([e], d); return 'engel' in r ? r.engel.ileti : ''; };
    for (const d of [[], [dogru('0')]]) assert.match(ileti(eski({ lotaGiren: 12_000n }), d), /lotta 2 adet kalamaz\. Lota giren öbür kabulü önce düzeltin\.$/);
    assert.match(ileti(eski(), [dogru('2')]), /iptal edip doğrusuyla yeniden girin/);
  });
  test('satır sayısı, lot, yer ve lot bilgisi değişmez; 0 yazılan satırın yeri aranmaz', () => {
    assert.equal(sonuc([eski({ lotaGiren: 12_000n })], []), 'satirlar');
    assert.equal(sonuc([eski()], [dogru('5'), dogru('5')]), 'satirlar');
    assert.equal(sonuc([eski()], [dogru('5', { partiId: 7 })]), 'satirlar.0.partiId');
    assert.equal(sonuc([eski()], [dogru('5', { konumId: 6 })]), 'satirlar.0.konumId');
    assert.equal(sonuc([eski()], [dogru('5', { parti: { dokumNo: 'ORN-D' } })]), 'satirlar.0.parti');
    assert.deepEqual(sonuc([eski()], [dogru('5', { partiId: 100, parti: { tedarikciPartiNo: 'ORN-TP', dokumNo: '' } })]), [[0, 0]]);
    assert.deepEqual(sonuc([eski({ miktar: '4', lotaGiren: 14_000n })], [dogru('0', { konumId: 6 })]), [[0, 0]]);
  });
});
test('gönderimi kayıtlı olmayan dönüşün payları: hepsi serbestse null; bir bölümü en sıkıdan; fazlası serbest', () => {
  const firmada = [{ kaliteDurumu: 'serbest', miktar: '20' }, { kaliteDurumu: 'sartli', miktar: '4' }, { kaliteDurumu: 'red', miktar: '6' }] as const;
  const paylar = (m: bigint, s: Parameters<typeof elleDonusPaylari>[0] = firmada) => elleDonusPaylari(s, m)?.map((p) => `${p.kaliteDurumu} ${String(p.miktar)}`).sort();
  assert.equal(paylar(5000n, [firmada[0], { kaliteDurumu: 'red', miktar: '0' }]), undefined);
  assert.deepEqual(paylar(5000n), ['red 5000']);
  assert.deepEqual(paylar(30_000n), ['red 6000', 'sartli 4000', 'serbest 20000']);
  assert.deepEqual(paylar(35_000n), ['red 6000', 'sartli 4000', 'serbest 25000']);
  assert.deepEqual(paylar(5000n, [{ kaliteDurumu: 'serbest', miktar: '-2' }, { kaliteDurumu: 'red', miktar: '3' }]), ['red 3000', 'serbest 2000']);
});

describe('kendi lotuna dönen satırın kabulü kalkınca', () => {
  test('kararı olsa da lot boşalmış sayılmaz, azaltma karar alan miktarla sınırlanmaz', () => {
    const e = eski({ kendiLotu: true, kararAlan: 10_000n, lotaGiren: 0n });
    assert.deepEqual(kararliSatirEslemesi([e], []), { esleme: new Map(), bosalanlar: [] });
    assert.deepEqual(sonuc([e], [dogru('1')]), [[0, 0]]);
  });
  test('kendi lotu: aynı kart ve aynı lot; lotsuzda ikisi de lotsuz', () => {
    const s = { malzemeId: 1, partiId: 100, fasonCikisHareketId: 9, fasonMalzemeId: 1, fasonPartiId: 100 };
    assert.deepEqual([s, { ...s, partiId: null, fasonPartiId: null }, { ...s, fasonPartiId: 101 }, { ...s, fasonMalzemeId: 2 }, { ...s, fasonCikisHareketId: null }].map(kendiLotunaDonduMu), [true, true, false, false, false]);
  });
  const h = (id: number, kaynak: DonenHal | null, hedef: DonenHal | null, miktar = '1') => ({ id, miktar, kaynak, hedef });
  const cevrilen = (l: ReturnType<typeof h>[], giris = 10): [DonenHal, bigint][] => [...giristenSonraCevrilen(l, giris, 'serbest')].filter(([, m]) => m !== 0n);
  test('yalnız bu girişten sonra hâl değiştiren sayılır; eskisi, firmadan kararıyla giren ve stoktan çıkan sayılmaz', () => {
    assert.deepEqual(cevrilen([h(11, 'serbest', 'red', '2')]), [['red', 2000n]]);
    assert.deepEqual(cevrilen([h(9, 'serbest', 'red', '2')]), []);
    assert.deepEqual(cevrilen([h(11, null, 'red', '2')]), []);
    assert.deepEqual(cevrilen([h(11, 'serbest', 'red', '2'), h(12, 'red', null)]), [['red', 1000n]]);
    assert.deepEqual(cevrilen([h(11, 'serbest', 'karantinada', '2'), h(12, 'karantinada', 'red')]), [['karantinada', 1000n], ['red', 1000n]]);
    assert.deepEqual(cevrilen([h(11, 'serbest', 'karar_bekliyor'), h(12, 'karar_bekliyor', 'red'), h(13, 'red', 'serbest')]), []);
  });
  test('bırakılan ve çıkan önce eskiden sayılır; sıra kimliktendir', () => {
    assert.deepEqual(cevrilen([h(12, 'red', 'serbest'), h(9, 'serbest', 'red'), h(11, 'serbest', 'red')]), [['red', 1000n]]);
    assert.deepEqual(cevrilen([h(9, 'serbest', 'red'), h(11, 'serbest', 'red'), h(12, 'red', 'sartli')]), [['red', 1000n]]);
  });
  const y = (konumId: number, kaliteDurumu: DonusYeri['kaliteDurumu'], miktar: string, yolda = '0'): DonusYeri => ({ konumId, kaliteDurumu, miktar, yolda });
  const ver = (l: DonusYeri[], m: bigint, c: [DonenHal, bigint][], dahil = false, kalite: DonusYeri['kaliteDurumu'] = 'serbest') =>
    geriVerilecekler(l, { konumId: 5, kalite, miktar: m }, new Map(c), dahil).map((x) => [x.konumId, x.kaliteDurumu, x.miktar]);
  test('yalnız eksik kadarı, en sıkı kaliteden; kabul yeri karantinadan önce', () => {
    const yerler = [y(5, 'serbest', '1'), y(5, 'sartli', '1'), y(5, 'red', '1'), y(7, 'red', '3')];
    assert.deepEqual(ver(yerler, 1000n, [['red', 4000n], ['sartli', 1000n]]), []);
    assert.deepEqual(ver(yerler, 4000n, [['red', 2000n], ['sartli', 1000n]]), [[5, 'red', 1000n], [7, 'red', 1000n], [5, 'sartli', 1000n]]);
    assert.deepEqual(ver(yerler, 9000n, [['red', 9000n]]), [[5, 'red', 1000n], [7, 'red', 3000n]]);
  });
  test('girdiği kalitede karantinaya taşınan da aranır, ama yalnız bu girişten sonra taşınmışsa', () => {
    const yerler = [y(7, 'red', '2')];
    assert.deepEqual(ver(yerler, 2000n, [['karantinada', 2000n]], false, 'red'), [[7, 'red', 2000n]]);
    assert.deepEqual(ver(yerler, 2000n, [['red', 2000n]], false, 'red'), []);
  });
  test('yoldaki teslime ayrılan verilmez, istenirse yoldakiyle birlikte sayılır', () => {
    const yerler = [y(5, 'red', '2', '1'), y(5, 'serbest', '1', '1')];
    assert.deepEqual(ver(yerler, 2000n, [['red', 2000n]]), [[5, 'red', 1000n]]);
    assert.deepEqual(ver(yerler, 3000n, [['red', 2000n]], true), [[5, 'red', 2000n]]);
  });
  test('ileti kaliteyi adıyla yazar, iki yerdeki aynı kaliteyi toplar', () => {
    assert.equal(firmayaDonduUyarisi('ORN parça', null, [{ konumId: 5, kaliteDurumu: 'red', miktar: 1000n }, { konumId: 7, kaliteDurumu: 'red', miktar: 500n }, { konumId: 5, kaliteDurumu: 'serbest', miktar: 1000n }]),
      'ORN parça: 1,5 adet red, 1 adet serbest olarak firmaya döndü; yeniden kabulde aynı durumla girer.');
  });
});
