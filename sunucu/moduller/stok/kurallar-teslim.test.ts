import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  FASON_DONUS_KARANTINA,
  KISI_KODU_SURESI_SN,
  adimMiktarEngeli,
  baskaIsMetni,
  baskaIsNotu,
  buradakiIstasyon,
  elleSarfMahsubu,
  fasonDonusKonumuEngeli,
  fasonaAyir,
  fisNoKimligi,
  hareketinFisBagi,
  istekAcilisDurumu,
  istekKapsamindanMuafMi,
  istekKarsilamalari,
  istekListeEngeli,
  istekliTeslimEngeli,
  kaliteKarariHareketiMi,
  kapananEmrinIstegiDuserMi,
  kapsamdakiAtananlar,
  karantinaEngeli,
  katalogEtiketiStokKodu,
  kisiKoduAyristir,
  kisiKoduEngeli,
  kisiKoduGovdesi,
  malzemeFisiGonderilebilir,
  malzemeFisiNo,
  notuBasa,
  onaydanCokMu,
  partiEtiketi,
  sayiyaIyelik,
  sevkAdediBinde,
  sevkKaynaklariSec,
  sevkeUygunLotlar,
  teslimAlimMiktariEngeli,
  teslimAlmaEngeli,
  teslimFazlasi,
  teslimKapanisEngeli,
  urunSevkAdimlari,
} from './kurallar.ts';

describe('stok kuralları (saf)', () => {
  test('STK-H1 açık hazırlık listesindeki istek tek başına teslim edilmez; liste kapanınca engel kalkar', () => {
    assert.equal(istekListeEngeli({ toplamaNo: null, toplamaDurumu: null }), null);
    // 4927: [durum, üst emir, bekleyen adım, katıldığı emir] -> istek düşer mi.
    for (const [durum, ustEmirId, siradakiIsEmriId, katildigi, duser] of [
      ['basladi', null, 5, null, false], ['bitti', null, null, null, true], ['iptal', null, 5, null, true], ['iptal', 1, 5, 1, true],
      ['iptal', 1, null, 1, false], ['iptal', 1, 5, 2, false], ['iptal', null, 5, 2, false],
    ] as const) assert.equal(kapananEmrinIstegiDuserMi({ durum, ustEmirId, siradakiIsEmriId }, katildigi), duser, `${durum} ${String(ustEmirId)} ${String(siradakiIsEmriId)} ${String(katildigi)}`);
    assert.equal(istekListeEngeli({ toplamaNo: 'TL-000003', toplamaDurumu: 'bitti' }), null);
    assert.match(istekListeEngeli({ toplamaNo: 'TL-000003', toplamaDurumu: 'topluyor' })!, /TL-000003/);
  });
  test('STK-H2 adımda planlanandan azı kısmi toplanır; fazlası ve sıfır reddedilir', () => {
    assert.equal(adimMiktarEngeli('2.000', '2'), null);
    assert.equal(adimMiktarEngeli('2.000', '0.5'), null);
    assert.match(adimMiktarEngeli('2.000', '2.001')!, /en çok 2/);
    assert.notEqual(adimMiktarEngeli('2.000', '0'), null);
  });
  test('STK-H3 yolda teslimi olan isteğe ikinci teslim, listedeki isteğe tek teslim bağlanmaz', () => {
    const istek = { durum: 'acik' as const, malzemeId: 1, istasyonId: 7 };
    const teslim = { malzemeId: 1, hedefIstasyonId: 7, depoIslemi: true };
    assert.equal(istekliTeslimEngeli(istek, { ...teslim, kalan: 1n }), null);
    assert.match(istekliTeslimEngeli(istek, { ...teslim, kalan: 0n })!, /yolda/);
    assert.match(istekliTeslimEngeli({ ...istek, toplamaNo: 'TL-000004', toplamaDurumu: 'topluyor' }, teslim)!, /hazırlık listesinde/);
  });
  test('STK-H4 toplanan, aynı malzemenin isteklerine açılış sırasıyla dağıtılır; fazlası yazılmaz, kalmayan açık kalır', () => {
    const istekler = [{ id: 1, malzemeId: 9, miktar: '3' }, { id: 2, malzemeId: 9, miktar: '3' }, { id: 3, malzemeId: 9, miktar: '1' }, { id: 4, malzemeId: 8, miktar: '1' }];
    const k = istekKarsilamalari(istekler, new Map([[9, '4.5']]));
    assert.deepEqual([...k], [[1, '3'], [2, '1.5']]);
    assert.equal(k.has(3), false, 'kalmayan istek karşılanmaz');
    assert.equal(k.has(4), false, 'toplanmayan malzeme karşılanmaz');
    assert.deepEqual([...istekKarsilamalari(istekler.slice(0, 1), new Map([[9, '10']]))], [[1, '3']], 'istenenden fazlası yazılmaz');
  });
  test('STK-T1..T7 malzeme · teslim: açılış durumu, kapanış, alan taraf ve isteğe bağlı teslim', () => {
    assert.equal(istekAcilisDurumu('5.000', '5'), 'acik');
    assert.equal(istekAcilisDurumu('4.999', '5'), 'stok_yok');
    assert.equal(teslimKapanisEngeli('yolda'), null);
    assert.notEqual(teslimKapanisEngeli('teslim'), null);
    assert.notEqual(teslimAlmaEngeli(true, { tur: 'depo', depoIslemi: true }), null, 'depoya gideni gönderen alamaz');
    assert.equal(teslimAlmaEngeli(true, { tur: 'istasyon', kapsamda: true }), null, '4748 a: istasyona gideni gönderen de alır');
    assert.notEqual(teslimAlmaEngeli(true, { tur: 'istasyon', kapsamda: false }), null, 'kapsam dışı gönderen alamaz');
    assert.equal(teslimAlmaEngeli(false, { tur: 'istasyon', kapsamda: true }), null);
    assert.notEqual(teslimAlmaEngeli(false, { tur: 'istasyon', kapsamda: false }), null);
    assert.notEqual(teslimAlmaEngeli(false, { tur: 'depo', depoIslemi: false }), null);
    assert.equal(teslimAlmaEngeli(false, { tur: 'istasyon', kapsamda: true }, true), null, 'Soru 133: kişiye teslimi istasyon da alır');
    assert.notEqual(teslimAlmaEngeli(false, { tur: 'istasyon', kapsamda: false }, true), null, 'kapsam dışı yine alamaz');
    assert.equal(teslimAlmaEngeli(false, { tur: 'depo', depoIslemi: true }, true), 'Bu teslim başka bir kişiye geliyor.');
    const istek = { durum: 'stok_yok' as const, malzemeId: 1, istasyonId: 7 };
    const teslim = { malzemeId: 1, hedefIstasyonId: 7, depoIslemi: true };
    assert.equal(istekliTeslimEngeli(istek, teslim), null);
    assert.match(istekliTeslimEngeli(istek, { ...teslim, depoIslemi: false })!, /depo/);
    assert.match(istekliTeslimEngeli({ ...istek, durum: 'iptal' }, teslim)!, /kapandı/);
    assert.match(istekliTeslimEngeli(istek, { ...teslim, malzemeId: 2 })!, /malzeme/);
    assert.match(istekliTeslimEngeli({ ...istek, istasyonId: null }, teslim)!, /İstasyonsuz/);
    assert.match(istekliTeslimEngeli(istek, { ...teslim, hedefIstasyonId: 8 })!, /istasyonuna/);
    assert.equal(teslimAlimMiktariEngeli('5.000', '5', '5.000'), null);
    assert.match(teslimAlimMiktariEngeli('5.000', '5.001', '9')!, /fazla/);
    assert.match(teslimAlimMiktariEngeli('5.000', '5', '4.999')!, /Kaynakta/);
    // 4404 k1: fazla yalnız onayla ve gönderenin serbest payından (bakiye eksi yolda, bu teslim dahil).
    assert.match(teslimAlimMiktariEngeli('5.000', '6', '9', { yolda: '5', onay: false })!, /1 fazla; fazlayla almak için onaylayın/);
    assert.equal(teslimAlimMiktariEngeli('5.000', '6', '9', { yolda: '5', onay: true }), null);
    assert.equal(teslimAlimMiktariEngeli('5.000', '9', '9', { yolda: '5', onay: true }), null, 'serbest tam fazla kadar');
    assert.match(teslimAlimMiktariEngeli('5.000', '9.001', '9', { yolda: '5', onay: true })!, /serbest 4 var/);
    assert.match(teslimAlimMiktariEngeli('5.000', '6', '7', { yolda: '8', onay: true })!, /serbest 0 var/, 'eksi serbest sıfır yazılır');
    assert.equal(teslimAlimMiktariEngeli('5.000', '4', '9', { yolda: '5', onay: false }), null, 'eksik alımda onay aranmaz');
    assert.equal(teslimFazlasi('5.000', '6.5'), '1.5');
    assert.equal(teslimFazlasi('5.000', '5'), null);
    assert.equal(buradakiIstasyon(4, [3, 4]), 4, 'açık iş kapsamda');
    assert.equal(buradakiIstasyon(9, [3, 4]), null, 'kapsam dışı açık iş seçilmez');
    assert.equal(buradakiIstasyon(null, [3]), 3, 'tek istasyon');
    assert.equal(buradakiIstasyon(null, []), null);
    // 4653: açık iş, sonra kapsamdaki tek atama, sonra kapsamdaki tek istasyon.
    assert.equal(buradakiIstasyon(null, [3, 4, 5], [4]), 4, 'üç istasyonlu kapsamda tek atama');
    assert.equal(buradakiIstasyon(null, [3, 4, 5], [4, 4]), 4, 'istasyon ve makine ataması aynı istasyon: tek sayılır');
    assert.equal(buradakiIstasyon(null, [3, 4, 5], [3, 4]), null, 'iki istasyona atanmış kişi seçer');
    assert.equal(buradakiIstasyon(5, [3, 4, 5], [4]), 5, 'açık iş atamadan önce');
    assert.equal(buradakiIstasyon(null, [3, 4], [9]), null, 'kapsam dışı atama kullanılmaz');
    assert.equal(buradakiIstasyon(null, [3], [9]), 3, 'kapsam dışı atama sıradaki kurala geçer');
    assert.equal(buradakiIstasyon(null, [3, 4, 5], [9, 4]), 4, 'kapsam dışı atama sayıya girmez');
    assert.deepEqual(kapsamdakiAtananlar([3, 4, 5], [5, 9, 3, 5]), [5, 3]);
  });
});

describe('stok kuralları: parti etiketi emir numarası (borç #419)', () => {
  const emirli = { lotNo: 'L-1', tedarikciPartiNo: null, dokumNo: null, uretimEmriId: 41 };
  test('emir numarası varsa numara yazılır, kimlik yazılmaz', () => {
    assert.equal(partiEtiketi(emirli, 'UE-0041'), 'L-1 · Emir UE-0041');
  });
  test('numara bilinmiyorsa kimlik yedek olarak kalır; numara uydurulmaz', () => {
    assert.equal(partiEtiketi(emirli), 'L-1 · Emir #41');
    assert.equal(partiEtiketi(emirli, null), 'L-1 · Emir #41');
  });
  test('emirsiz partide numara görmezden gelinir', () => {
    assert.equal(partiEtiketi({ ...emirli, uretimEmriId: null, tedarikciPartiNo: 'TP-9' }, 'UE-0041'), 'L-1 · TP-9');
    assert.equal(partiEtiketi(null, 'UE-0041'), null);
  });

  test('235 a: sevk durumu adımlara açılır; havuz ile planlandı aynıdır, atlanan ara durum iki adımdır', () => {
    assert.deepEqual(urunSevkAdimlari('planlandi', 'yolda'), ['yola_cik']);
    assert.deepEqual(urunSevkAdimlari('havuzda', 'tamamlandi'), ['yola_cik', 'teslim']);
    assert.deepEqual(urunSevkAdimlari('tamamlandi', 'havuzda'), ['teslim_geri', 'yola_geri']);
    assert.deepEqual(urunSevkAdimlari('yolda', 'planlandi'), ['yola_geri']);
    assert.deepEqual(urunSevkAdimlari('havuzda', 'planlandi'), []);
  });
  test('1222 a: red parça serbest ve şartlı bitmeden alınmaz; verilen sıra öbürlerinde korunur', () => {
    const b = (partiId: number, kaliteDurumu: 'serbest' | 'sartli' | 'red', miktar: string, konumTuru: 'sevkiyat' | 'raf_gozu' = 'raf_gozu') =>
      ({ konumId: partiId, konumTuru, partiId, statuId: null, kaliteDurumu, miktar, ayrilan: '0' });
    const r = sevkKaynaklariSec([b(1, 'red', '5', 'sevkiyat'), b(2, 'serbest', '3'), b(3, 'sartli', '2')], 6000n);
    assert.deepEqual(r.secim.map((s) => [s.partiId, s.alinan]), [[2, 3000n], [3, 2000n], [1, 1000n]]);
    assert.deepEqual(sevkKaynaklariSec([b(1, 'red', '5', 'sevkiyat'), b(2, 'serbest', '3')], 2000n).secim.map((s) => s.partiId), [2]);
  });
  test('1222 a: açık NCR\'li parti hiç alınmaz, kalitesi ne olursa olsun; miktarı ayrıca döner', () => {
    const b = (partiId: number, kaliteDurumu: 'serbest' | 'red' | 'karar_bekliyor', miktar: string) =>
      ({ konumId: partiId, konumTuru: 'raf_gozu' as const, partiId, statuId: null, kaliteDurumu, miktar, ayrilan: '0' });
    const r = sevkKaynaklariSec([b(1, 'red', '4'), b(2, 'serbest', '3'), b(3, 'serbest', '2'), b(4, 'karar_bekliyor', '1')], 9000n, new Set([1, 3]));
    assert.deepEqual(r.secim.map((s) => s.partiId), [2]);
    assert.deepEqual([r.eksik, r.engelli, r.ncrEngelli], [6000n, 1000n, 6000n]);
    assert.equal(sevkKaynaklariSec([b(2, 'serbest', '3')], 1000n).ncrEngelli, 0n);
  });
  test('5031: fasona ayrılan pay sevke alınmaz, miktarı ayrıca döner', () => {
    const b = (partiId: number, miktar: string, fasonaAyrilan?: bigint) =>
      ({ konumId: partiId, konumTuru: 'sevkiyat' as const, partiId, statuId: null, kaliteDurumu: 'serbest' as const, miktar, ayrilan: '0', ...(fasonaAyrilan === undefined ? {} : { fasonaAyrilan }) });
    const r = sevkKaynaklariSec([b(1, '7', 4000n), b(2, '2', 2000n), b(3, '1')], 5000n);
    assert.deepEqual(r.secim.map((s) => [s.partiId, s.alinan]), [[1, 3000n], [3, 1000n]]);
    assert.deepEqual([r.eksik, r.fasonaAyrilan], [1000n, 6000n]);
  });
  test('5313: sevke uygun lotlar: aynı öncelikteki bütün lotlar sayılır, bekleyen toplam dolunca sonrakine geçilmez; karar bekleyen, karantina, açık NCR ve fasona ayrılan sayılmaz', () => {
    const b = (lotNo: string, miktar: string, ek: { konumTuru?: 'sevkiyat' | 'raf_gozu' | 'karantina'; statuId?: number | null; kaliteDurumu?: 'serbest' | 'sartli' | 'red' | 'karar_bekliyor'; partiId?: number; fasonaAyrilan?: bigint } = {}) =>
      ({ konumId: 1, konumTuru: 'raf_gozu' as const, partiId: 1, statuId: null, kaliteDurumu: 'serbest' as const, miktar, ayrilan: '0', lotNo, ...ek });
    const yok = new Set<number>();
    assert.deepEqual(sevkeUygunLotlar([], 1000n, yok), []);
    assert.deepEqual(sevkeUygunLotlar([b('A', '6'), b('B', '4')], 5000n, yok), ['A', 'B'], 'ilki 5 adede yetse de hangi lotun konacağı bilinmez');
    assert.deepEqual(sevkeUygunLotlar([b('A', '6'), b('A', '4')], 10000n, yok), ['A']);
    const alanda = b('A', '6', { konumTuru: 'sevkiyat' });
    assert.deepEqual(sevkeUygunLotlar([b('B', '4'), alanda], 6000n, yok), ['A'], 'sevkiyat alanındaki bekleyenlerin hepsine yetiyor');
    assert.deepEqual(sevkeUygunLotlar([b('B', '4'), alanda], 10000n, yok), ['A', 'B'], 'iki sevk 6 ve 4 bekliyor: biri B alır');
    assert.deepEqual(sevkeUygunLotlar([b('B', '4', { statuId: 3 }), b('A', '6')], 6000n, yok), ['A'], 'son hâldeki parça önce çıkar');
    assert.deepEqual(sevkeUygunLotlar([b('B', '4', { statuId: 3 }), b('A', '6')], null, yok), ['A', 'B'], 'adedi bilinmeyen sevkte hepsi');
    const engelliler = [b('K', '4', { kaliteDurumu: 'karar_bekliyor' }), b('Q', '4', { konumTuru: 'karantina' }), b('N', '4', { partiId: 9 }), b('F', '4', { fasonaAyrilan: 4000n })];
    const ncr = new Set([9]);
    assert.deepEqual(sevkeUygunLotlar([...engelliler, b('A', '6')], 6000n, ncr), ['A']);
    for (const e of engelliler) assert.deepEqual(sevkeUygunLotlar([e, b('A', '6')], 7000n, ncr), ['A', e.lotNo], 'eksik kalan parça bu lottan tamamlanabilir');
    assert.deepEqual(sevkeUygunLotlar(engelliler, 7000n, ncr), [], 'çıkabilecek parça yok');
    assert.deepEqual(sevkeUygunLotlar([b('A', '6'), b('K', '0', { kaliteDurumu: 'karar_bekliyor' })], 7000n, ncr), ['A'], 'stoğu biten lot sayılmaz');
    assert.deepEqual(sevkeUygunLotlar([b('A', '6', { kaliteDurumu: 'sartli' })], 1000n, yok), ['A']);
    assert.deepEqual(sevkeUygunLotlar([b('A', '4', { konumTuru: 'sevkiyat', fasonaAyrilan: 4000n }), b('B', '4')], 4000n, yok), ['B'], 'alandakinin hepsi fasona gidecek');
  });
  test('5313: red lot serbest yetiyorsa sayılmaz; yetmiyorsa öteki lot tek başına yazılmasın diye sayılır; yalnız red kaldıysa liste boştur', () => {
    const b = (lotNo: string, miktar: string, kaliteDurumu: 'serbest' | 'red') => ({ konumId: 1, konumTuru: 'raf_gozu' as const, partiId: 1, statuId: null, kaliteDurumu, miktar, ayrilan: '0', lotNo });
    const stok = [b('R', '4', 'red'), b('A', '6', 'serbest')];
    assert.deepEqual(sevkeUygunLotlar(stok, 6000n, new Set()), ['A']);
    assert.deepEqual(sevkeUygunLotlar(stok, 7000n, new Set()), ['A', 'R']);
    assert.deepEqual(sevkeUygunLotlar([stok[0]!], 1000n, new Set()), []);
  });
  test('5031: fasona gidecek pay önce adımın yerinden, sonra alandan, sonra depodan ayrılır; bitmiş ürün paydan düşer', () => {
    const y = (sira: 0 | 1 | 2 | null, serbest: bigint, kaliteDurumu: 'serbest' | 'sartli' | 'red' = 'serbest', konumTuru: 'sevkiyat' | 'karantina' = 'sevkiyat', kendi = true) => ({ kendi, sira, serbest, kaliteDurumu, konumTuru });
    const pay = (l: readonly ReturnType<typeof y>[], gidecek: bigint, biten: bigint | null = null) => fasonaAyir(l, gidecek, biten).map((x) => [x.satir.sira, x.miktar]);
    assert.deepEqual(pay([y(2, 5000n), y(1, 3000n), y(0, 2000n)], 6000n), [[0, 2000n], [1, 3000n], [2, 1000n]]);
    assert.deepEqual(pay([y(1, 7000n)], 4000n, 3000n), [[1, 4000n]]);
    assert.deepEqual(pay([y(1, 3000n)], 4000n, 3000n), [], 'alandaki yalnız bitmiş ürünse pay yoktur');
    assert.deepEqual(pay([y(1, 4000n), y(null, 3000n)], 4000n, 3000n), [[1, 4000n]], 'bitmiş ürün başka yerdeyse alandaki paydır');
    assert.deepEqual(pay([y(1, 2000n, 'red'), y(1, 2000n, 'serbest', 'karantina'), y(1, -1000n), y(1, 1000n, 'sartli')], 9000n), [[1, 1000n]]);
    assert.deepEqual(pay([y(1, 2000n)], 0n), []);
    assert.deepEqual(pay([y(0, 1000n, 'serbest', 'sevkiyat', false), y(1, 3000n)], 3000n), [[1, 3000n]], 'işin kendi parçası üst işten artandan önce ayrılır');
  });
  test('sevk adedi dört haneli ondalıktan binde çevrilir; binde sığmayan kesir reddedilir', () => {
    assert.deepEqual([sevkAdediBinde('6.0000'), sevkAdediBinde('2'), sevkAdediBinde('1.2500'), sevkAdediBinde('1.0005'), sevkAdediBinde('x')], [6000n, 2000n, 1250n, null, null]);
  });
  test('denetim #1: elle sarf, sayımın ihtiyacı aşan kısmından mahsup edilir; elle sarf yoksa ya da ihtiyaç bilinmiyorsa mahsup yok', () => {
    const m = (istenen: bigint, elle: bigint, net: bigint, ihtiyac: bigint | null) => elleSarfMahsubu({ istenen, elle, net, ihtiyac });
    assert.deepEqual([m(10n, 10n, 10n, 10n), m(10n, 4n, 4n, 10n), m(6n, 4n, 4n, 10n), m(4n, 4n, 10n, 10n), m(10n, 0n, 0n, 10n), m(10n, 10n, 10n, null), m(4n, 10n, 14n, 10n)],
      [10n, 4n, 0n, 4n, 0n, 0n, 4n]);
  });
  test('denetim #16: yalnız kaliteyi değiştiren hareket kalite kararıdır; kaliteyle çıkış ve aynı kalitede taşıma değildir', () => {
    const k = (kaynakKaliteDurumu: 'serbest' | 'red' | null, hedefKaliteDurumu: 'serbest' | 'red' | null) => kaliteKarariHareketiMi({ kaynakKaliteDurumu, hedefKaliteDurumu });
    assert.deepEqual([k('serbest', 'red'), k('red', null), k('red', 'red'), k(null, 'serbest')], [true, false, false, false]);
  });
  test('denetim #15: karantinadan yalnız hurdaya taşıma ve fire çıkışı; başka konumdan her şey serbest', () => {
    const e = (kaynak: 'karantina' | 'raf_gozu', g: { cikisNedeni: string } | { hedefTuru: 'hurda' | 'kabul' | 'karantina' }) => karantinaEngeli(kaynak, g) === null;
    assert.deepEqual([e('karantina', { hedefTuru: 'hurda' }), e('karantina', { cikisNedeni: 'fire' }), e('karantina', { hedefTuru: 'kabul' }), e('karantina', { cikisNedeni: 'sevk' }),
      e('raf_gozu', { hedefTuru: 'karantina' }), e('raf_gozu', { cikisNedeni: 'diger' })], [true, true, false, false, true, true]);
  });
  test('1205: fason dönüşü yalnız karantina konumuna girer; kabul, raf ve istasyon reddedilir', () => {
    assert.equal(fasonDonusKonumuEngeli('karantina'), null);
    for (const tur of ['kabul', 'raf_gozu', 'istasyon', 'depo_zemini'] as const) assert.equal(fasonDonusKonumuEngeli(tur), FASON_DONUS_KARANTINA, tur);
  });

  test('STK-T8 kişi kodu: biçim çözülür, büyük-küçük harf imzayı bozmaz; süre geçen ya da imzası tutmayan reddedilir', () => {
    const govde = kisiKoduGovdesi(42, 1_800_000_000);
    assert.equal(govde, 'KSI-42-TRO8W0');
    const imza = 'ab'.repeat(16);
    assert.deepEqual(kisiKoduAyristir(` ${govde}-${imza.toUpperCase()} `), { govde, kisiId: 42, sonSn: 1_800_000_000, imza });
    for (const k of ['KSI-42-TRO8W0', `KSI-x-TRCU80-${imza}`, `KSI-42-TRO8W0-${imza}0`, `LOC-42-TRCU80-${imza}`]) assert.equal(kisiKoduAyristir(k), null, k);
    assert.equal(kisiKoduEngeli(100, 100, true), null, 'son saniyede geçerli');
    assert.match(kisiKoduEngeli(99, 100, true)!, /süresi geçti/);
    assert.match(kisiKoduEngeli(200, 100, false)!, /geçersiz/);
    assert.match(kisiKoduEngeli(101 + KISI_KODU_SURESI_SN, 100, true)!, /geçersiz/, 'süreden uzun ileri tarihli kod');
  });
});

describe('DEP-64 katalog etiketi', () => {
  test('MK önekinden stok kodu büyük harfle çıkar; önek yoksa, gövde boşsa ya da boşluk içeriyorsa null', () => {
    assert.equal(katalogEtiketiStokKodu('MK:HM-ABC-00001'), 'HM-ABC-00001');
    assert.equal(katalogEtiketiStokKodu(' mk : hm-abc-00001 '), 'HM-ABC-00001');
    for (const ham of ['MK:', 'MK: ', 'MLZ:12', 'HM-ABC-00001', 'MK:A B', 'XMK:HM-1']) assert.equal(katalogEtiketiStokKodu(ham), null, ham);
  });
});

describe('malzeme fişi kuralları (kart #492)', () => {
  const h = (tur: string, ek: { cikisNedeni?: string; girisKaynagi?: string; uretimEmriId?: number } = {}) =>
    ({ tur, cikisNedeni: ek.cikisNedeni ?? null, girisKaynagi: ek.girisKaynagi ?? null, uretimEmriId: ek.uretimEmriId ?? null });
  test('hareketin fişi: emirli sarf, fire, üretim girişi; sayım; taşıma ambar adayı; geri alma; emirsiz çıkış fişsiz', () => {
    assert.deepEqual(hareketinFisBagi(h('cikis', { cikisNedeni: 'uretime_sarf', uretimEmriId: 3 })), { tur: 'sarf', uretimEmriId: 3 });
    assert.deepEqual(hareketinFisBagi(h('cikis', { cikisNedeni: 'fire', uretimEmriId: 3 })), { tur: 'fire', uretimEmriId: 3 });
    assert.deepEqual(hareketinFisBagi(h('giris', { girisKaynagi: 'uretim', uretimEmriId: 3 })), { tur: 'uretim_girisi', uretimEmriId: 3 });
    assert.deepEqual(hareketinFisBagi(h('sayim_fazla')), { tur: 'sayim_fazlasi' });
    assert.deepEqual(hareketinFisBagi(h('sayim_eksik')), { tur: 'sayim_eksigi' });
    assert.deepEqual(hareketinFisBagi(h('transfer')), { tur: 'ambar_adayi' });
    assert.deepEqual(hareketinFisBagi(h('geri_alma')), { tur: 'geri_alma' });
    assert.equal(hareketinFisBagi(h('cikis', { cikisNedeni: 'fire' })), null);
    assert.equal(hareketinFisBagi(h('cikis', { cikisNedeni: 'sevk', uretimEmriId: 3 })), null);
    assert.equal(hareketinFisBagi(h('giris', { girisKaynagi: 'mal_kabul', uretimEmriId: 3 })), null);
  });
  test('fiş numarası: her tür önek ve kimlik, Logo sınırına (16) sığar; emir numarası numaraya girmez; arama önekli numarayı çözer', () => {
    assert.equal(malzemeFisiNo({ id: 4, tur: 'sarf' }), 'SR-000004');
    assert.equal(malzemeFisiNo({ id: 5, tur: 'uretim_girisi' }), 'UG-000005');
    assert.equal(malzemeFisiNo({ id: 6, tur: 'fire' }), 'FR-000006');
    assert.equal(malzemeFisiNo({ id: 12, tur: 'sayim_eksigi' }), 'SE-000012');
    assert.equal(malzemeFisiNo({ id: 12, tur: 'ambar' }), 'AF-000012');
    for (const tur of ['sarf', 'uretim_girisi', 'fire', 'sayim_fazlasi', 'sayim_eksigi', 'ambar'] as const) {
      assert.ok(malzemeFisiNo({ id: 2147483647, tur }).length <= 16, `${tur}: en büyük kimlik 16 karaktere sığar`);
    }
    assert.deepEqual(fisNoKimligi('sr-000004'), { tur: 'sarf', id: 4 });
    assert.deepEqual(fisNoKimligi('UG-5'), { tur: 'uretim_girisi', id: 5 });
    assert.deepEqual(fisNoKimligi('FR-000006'), { tur: 'fire', id: 6 });
    assert.deepEqual(fisNoKimligi('se-000012'), { tur: 'sayim_eksigi', id: 12 });
    assert.deepEqual(fisNoKimligi(' AF-7 '), { tur: 'ambar', id: 7 });
    assert.deepEqual(fisNoKimligi('mk-000031'), { tur: 'mal_kabul', id: 31 });
    assert.equal(fisNoKimligi('UE-1'), null);
    assert.equal(fisNoKimligi('SF-0'), null);
  });
  test('gönderilebilir: elle bekleyen ya da hatalı; kapalı tür, bilinmeyen durum ve boş yeni fiş gönderilmez', () => {
    const l = (durum: 'bekliyor' | 'gonderildi' | 'hata' | 'gonderilmez' | 'bilinmiyor', gonderimSekli: 'kapali' | 'otomatik' | 'elle' | null, kayitNo: string | null = null) => ({ durum, gonderimSekli, kayitNo });
    assert.equal(malzemeFisiGonderilebilir(l('bekliyor', 'elle'), true), true);
    assert.equal(malzemeFisiGonderilebilir(l('bekliyor', 'otomatik'), true), false);
    assert.equal(malzemeFisiGonderilebilir(l('hata', 'otomatik'), true), true);
    assert.equal(malzemeFisiGonderilebilir(l('gonderildi', 'elle'), true), false);
    assert.equal(malzemeFisiGonderilebilir(l('hata', 'kapali'), true), false);
    assert.equal(malzemeFisiGonderilebilir(l('bilinmiyor', null), true), false);
    assert.equal(malzemeFisiGonderilebilir(l('bekliyor', 'elle'), false), false);
    assert.equal(malzemeFisiGonderilebilir(l('bekliyor', 'elle', '55'), false), true);
  });
});

describe('3094 a istek kapsamı', () => {
  test('Stok transferi izni olan kişi istek ve toplama listelerinde kapsamdan muaftır; yalnız toplama ya da istek izni olan değildir', () => {
    assert.equal(istekKapsamindanMuafMi(['stok.transfer']), true);
    assert.equal(istekKapsamindanMuafMi(['stok.toplama', 'sayfa.stok']), false);
    assert.equal(istekKapsamindanMuafMi(['stok.istek']), false);
    assert.equal(istekKapsamindanMuafMi([]), false);
  });
});
describe('5279 başka iş için getirilen hammaddenin sorusu', () => {
  test('sayının eki okunuşuna uyar', () => {
    for (const x of ["1'i", "2'si", "3'ü", "4'ü", "5'i", "6'sı", "7'si", "8'i", "9'u", "10'u", "12'si", "20'si", "30'u", "40'ı", "50'si", "60'ı", "70'i", "80'i", "90'ı", "100'ü", "110'u", "1000'i", "1200'ü", "10000'i", "1000000'u", "0'ı", "1,5'i", "2,05'i", "0,125'i"]) {
      assert.equal(sayiyaIyelik(x.split("'")[0]!), x);
    }
  });
  test('ileti işleri ve miktarlarını yazar; adet dışındaki birim sayıyla birlikte söylenir', () => {
    const is = (n: number, miktar: string, birim: string | null = 'adet') => ({ emirNo: `ORN-${String(n)}`, miktar, birim });
    assert.equal(baskaIsMetni([is(1, '4.000')], 'gonder'), "Bu malzemenin 4'ü ORN-1 için getirildi. Gönderirseniz o iş eksik kalır.");
    assert.equal(baskaIsMetni([is(1, '4.000', null), is(2, '1000.000')], 'al'), "Bu malzemenin 4'ü ORN-1, 1000'i ORN-2 için getirildi. Alırsanız bu işler eksik kalır.");
    assert.equal(baskaIsMetni([is(1, '1.667', 'kg')], 'gonder'), 'Bu malzemenin 1,667 kg kadarı ORN-1 için getirildi. Gönderirseniz o iş eksik kalır.');
  });
  test('onay görülen iş ve miktar kadardır', () => {
    const onay = [{ uretimEmriId: 1, miktar: '4' }];
    const eksik = (...l: [is: number, miktar: bigint, malzeme?: number][]) => l.map(([uretimEmriId, miktar, malzemeId = 9]) => ({ uretimEmriId, miktar, malzemeId }));
    assert.equal(onaydanCokMu([], []), false);
    assert.equal(onaydanCokMu(eksik([1, 4000n]), []), true);
    assert.equal(onaydanCokMu(eksik([1, 4000n]), onay), false);
    assert.equal(onaydanCokMu(eksik([1, 3000n]), onay), false);
    assert.equal(onaydanCokMu(eksik([1, 4001n]), onay), true);
    assert.equal(onaydanCokMu(eksik([2, 4000n]), onay), true, 'başka işin onayı sayılmaz');
    assert.equal(onaydanCokMu(eksik([1, 4000n], [2, 1000n]), onay), true);
    const ikiMalzeme = eksik([1, 4000n], [1, 2000n, 10]);
    assert.equal(onaydanCokMu(ikiMalzeme, onay), true, 'malzemesi yazılmamış onay iki malzemeyi örtmez');
    assert.equal(onaydanCokMu(ikiMalzeme, [{ ...onay[0]!, malzemeId: 9 }]), true);
    assert.equal(onaydanCokMu(ikiMalzeme, [{ ...onay[0]!, malzemeId: 9 }, { uretimEmriId: 1, miktar: '2', malzemeId: 10 }]), false);
  });
  test('depodaki lotun sorusu (5594): iki malzemede adları yazılır', () => {
    const is = (n: number, miktar: string, birim: string, ek: object = {}) => ({ emirNo: `ORN-${String(n)}`, miktar, birim, ...ek });
    assert.equal(baskaIsMetni([is(1, '45', 'kg', { depoda: true })], 'gonder'), 'Bu malzemenin 45 kg kadarı ORN-1 için depoda duruyor. Gönderirseniz o iş eksik kalır.');
    assert.equal(baskaIsMetni([is(1, '45', 'kg', { depoda: true, malzemeId: 1, malzemeAd: 'ORN çelik' }), is(2, '20', 'adet', { depoda: true, malzemeId: 2, malzemeAd: null })], 'ver'),
      "ORN çelik: 45 kg kadarı ORN-1 için depoda duruyor. #2: 20'si ORN-2 için depoda duruyor. Verirseniz bu işler eksik kalır.");
    assert.equal(baskaIsMetni([is(1, '45', 'kg', { depoda: true }), is(1, '5', 'kg')], 'gonder'), 'Bu malzemenin 45 kg kadarı ORN-1 için depoda duruyor. Bu malzemenin 5 kg kadarı ORN-1 için getirildi. Gönderirseniz o iş eksik kalır.');
    const ikiYer = [{ malzemeId: 9, uretimEmriId: 1, miktar: 45_000n }, { malzemeId: 9, uretimEmriId: 1, miktar: 5000n }];
    assert.equal(onaydanCokMu(ikiYer, [{ uretimEmriId: 1, miktar: '45' }]), true, 'iki yerdeki malzemenin onayı ayrı sayılır');
    assert.equal(onaydanCokMu(ikiYer, [{ uretimEmriId: 1, miktar: '45' }, { uretimEmriId: 1, miktar: '5' }]), false);
    assert.equal(baskaIsNotu(['ORN-1'], true), 'ORN-1 için depoda duruyordu');
  });
  test('kimin için getirildiği notun başındadır; uzun not sondan kesilir', () => {
    assert.equal(notuBasa(null, 'ORN not'), 'ORN not');
    assert.equal(notuBasa(null, null), null);
    assert.equal(notuBasa(baskaIsNotu(['ORN-1', 'ORN-2']), null), 'ORN-1, ORN-2 için getirilmişti');
    const uzun = notuBasa(baskaIsNotu(['ORN-1']), 'x'.repeat(200))!;
    assert.equal(uzun.length, 200);
    assert.ok(uzun.startsWith('ORN-1 için getirilmişti · x'));
  });
});
