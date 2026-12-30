import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BAKILACAK_IS_NEDENLERI } from '#paylasilan/sozlesme/stok.ts';
import { donenKapanmayan, donenMalzemeSatiri, eksikDalSatiri, eksikTeslimSatiri, gecenSatiri, girmeyenSatiri, islemeyenLotSatiri, kararBekleyeniDus, karisanSatiri, onceMi, satirSirasi, yerMetni } from './bakilacak-isler-kurallar.ts';
import type { DonusHareketi, GecenIs, GecenIsYeri } from './sorgular/bakilacak-isler/sorgular.ts';

// 5515. Numaralar uydurmadır.
const yer = (ek: Partial<GecenIsYeri>): GecenIsYeri => ({ opNo: null, lot: 'ORN-LT-1', yer: 'ORN-RAF', isler: null, cikis: null, kalite: 'serbest', adet: '2.50', ...ek });
const gecen = (ek: Partial<GecenIs>): GecenIs => ({ neden: 'gecmis', kok: 7, opNo: 10, adet: '3', red: 3, saglam: 5, bekleyen: 0, bekleyenOp: null, yeniden: 0, kol: null, oncekiAcik: false, yerler: [], ...ek });
const NOLAR = new Map([[8, 'ORN-IS-8'], [9, 'ORN-IS-9']]);

describe('bakılacak işlerin satırı (5515)', () => {
  test('parçanın yeri: rafta, üretimde, yolda, sevk edilmiş, başka işte', () => {
    assert.equal(yerMetni(yer({}), NOLAR), 'Ürün: 2,5 adet serbest, lot ORN-LT-1, ORN-RAF');
    assert.equal(yerMetni(yer({ opNo: 20, lot: null, kalite: 'karar_bekliyor' }), NOLAR), 'Üretimde, OP 20 sonrası: 2,5 adet karar bekliyor, ORN-RAF');
    assert.equal(yerMetni(yer({ cikis: 'yolda' }), NOLAR), 'Sevk için yolda: 2,5 adet, lot ORN-LT-1');
    assert.equal(yerMetni(yer({ cikis: 'sevk', yer: '22.12.2026' }), NOLAR), 'Sevk edildi: 2,5 adet, lot ORN-LT-1, son sevk 22.12.2026');
    assert.equal(yerMetni(yer({ cikis: 'uretime_sarf', yer: null, isler: [8, 9] }), NOLAR), 'Başka işte kullanıldı: 2,5 adet, lot ORN-LT-1, ORN-IS-8 ve 1 iş daha');
    assert.equal(yerMetni(yer({ cikis: 'uretime_sarf', yer: null, isler: null }), NOLAR), 'Başka işte kullanıldı: 2,5 adet, lot ORN-LT-1');
  });

  test('sevk edilen ve elde olan ayrı işaretlenir; yeri bilinmeyen elde sayılır', () => {
    const isaret = (yerler: GecenIsYeri[]) => { const s = gecenSatiri(gecen({ yerler }), NOLAR); return [s.sevkEdildi, s.elde]; };
    assert.deepEqual([isaret([]), isaret([yer({})]), isaret([yer({ cikis: 'sevk' })]), isaret([yer({ cikis: 'sevk' }), yer({ cikis: 'yolda' })])], [[false, true], [false, true], [true, false], [true, true]]);
    assert.deepEqual(gecenSatiri(gecen({ yeniden: 1 }), NOLAR).ayrinti, ['3 ret, 5 sağlam sayılmış', 'Bu işte 1 adet yeniden işlenmiş, geçenler onlar olabilir', 'Üretimde; yeri stokta izlenmiyor']);
  });

  test('takılı parçanın nedeni: önceki karar açık, işlenmemiş karar, katılmış kol', () => {
    const neden = (ek: Partial<GecenIs>) => gecenSatiri(gecen({ neden: 'takili', ...ek }), NOLAR).ayrinti[0];
    assert.equal(neden({ oncekiAcik: true }), 'Önceki operasyonun kararı verilmedi; vermeden önce bu operasyonun sayısını geri alın');
    assert.equal(neden({}), 'Karar verilmiş, parçaya işlenmemiş');
    assert.equal(neden({ kol: 'ORN-IS-7/1' }), 'ORN-IS-7/1 ana işe katıldı, kararı yazılamıyor');
  });

  test('eksik ürün adedi sayılandan girenin farkıdır; bilinmiyorsa ya da fark yoksa sayı uydurulmaz', () => {
    const miktar = (sayilan: number | null, giren: string) => girmeyenSatiri({ emirId: 1, malzemeId: 2, konumKod: 'ORN-IST', kalan: '30.000', sayilan, giren }).miktar;
    assert.deepEqual([miktar(6, '2.000'), miktar(null, '0'), miktar(6, '6.000')], ['4', null, null]);
  });

  test('eksik teslimden düşülen malzeme: miktarı bilinmeyende yerinde sayım söylenir', () => {
    const satir = (miktar: string | null) => eksikTeslimSatiri({ emirId: 1, malzemeId: 2, lot: 'ORN-UL-1', teslimler: ['ORN-T1', 'ORN-T2'], yer: 'ORN-A1', hedef: 'ORN-IST', miktar, orada: '0' });
    assert.deepEqual([satir('2.000').miktar, satir('2.000').ayrinti], ['2.000', ['Lot ORN-UL-1, malzemenin durduğu yer ORN-A1 (stokta 0 görünüyor), gittiği sanılan yer ORN-IST', 'Teslim ORN-T1, ORN-T2', "Sayım listesinde çıkmaz: 'Sistemde olmayan malzeme ekle' ile girin"]]);
    assert.deepEqual([satir(null).miktar, satir(null).ayrinti.at(-1)], [null, 'Bu lot oraya sonradan geri de dönmüş: fark kendiliğinden yazılmaz, yerinde sayılır']);
  });

  test('dönen malzemeden kapanmayan: teslimden önceki eksi önce dönenden kapanmalıydı', () => {
    type Adim = [tur: DonusHareketi['tur'], miktar: number, gonderim?: number];
    const akis = (l: readonly Adim[]): DonusHareketi[] => l.map(([tur, miktar, gonderim], i) => ({ tur, miktar: String(miktar), sira: String(i + 1), gonderim: tur === 'al' ? String(gonderim ?? i) : null, no: tur === 'al' ? `ORN-T${String(i + 1)}` : null }));
    const bul = (...l: Adim[]): [number, string[]] => { const k = donenKapanmayan(akis(l)); return [k.miktar, k.teslimler]; };
    assert.deepEqual(bul(['don', 5], ['eksi', 4], ['al', 3]), [2, ['ORN-T3']], 'alınan 3, dönenden 2');
    assert.deepEqual(bul(['don', 5], ['eksi', 4], ['al', 1]), [4, ['ORN-T3']]);
    assert.deepEqual(bul(['don', 5], ['eksi', 4], ['al', 1], ['kapat', 4]), [0, ['ORN-T3']], 'program kapatmış');
    assert.deepEqual(bul(['don', 5], ['al', 3], ['eksi', 4]), [0, []], 'eksi teslimden sonra');
    assert.deepEqual(bul(['don', 5], ['eksi', 4], ['al', 1, 1]), [0, []], 'eksi gönderimden sonra: gelenden kapanır');
    assert.deepEqual(bul(['don', 5], ['eksi', 4], ['azalt', 4], ['al', 1]), [0, []], 'sayım azaltılmış');
    assert.deepEqual(bul(['don', 5], ['cik', 5], ['eksi', 4], ['al', 1]), [0, []], 'dönen başka yere gitmiş');
    assert.deepEqual(bul(['don', 5], ['eksi', 4], ['al', 1], ['sayim', 1]), [0, []], 'yer sayılmış');
    // İlk teslimde dönenden 2 kapansaydı istasyonda 2 artacaktı: sonraki 2 sayım eksi açmazdı.
    assert.deepEqual(bul(['don', 6], ['eksi', 2], ['al', 2], ['eksi', 2], ['al', 1]), [2, ['ORN-T3']]);
  });

  test('dönen malzeme satırı: yanlış düşülen eklenir, duranı aşmaz, fark yoksa satır yoktur', () => {
    const d = { emirId: 1, malzemeId: 2, yer: 'ORN-A1', hedef: 'ORN-IST', lotlar: ['ORN-UL-1'], orada: '5.000', hareketler: [
      { tur: 'don', miktar: '5', sira: '1', gonderim: null, no: null }, { tur: 'eksi', miktar: '4', sira: '2', gonderim: null, no: null }, { tur: 'al', miktar: '3', sira: '3', gonderim: '2', no: 'ORN-T1' }] satisfies DonusHareketi[] };
    assert.deepEqual([donenMalzemeSatiri(d, 0)?.miktar, donenMalzemeSatiri(d, 1)?.miktar, donenMalzemeSatiri({ ...d, orada: '1.000' }, 0)?.miktar], ['2', '3', '1']);
    assert.deepEqual(donenMalzemeSatiri(d, 0)?.ayrinti, ['Dönen lot ORN-UL-1, durduğu yer ORN-A1 (stokta 5 görünüyor), eksinin olduğu yer ORN-IST', 'Teslim ORN-T1', 'Fark yazılandan büyük olabilir; iki yer sayılınca kesinleşir']);
    assert.equal(donenMalzemeSatiri({ ...d, hareketler: d.hareketler.slice(0, 2) }, 0), null);
  });

  test('5623: eksik dalın satırı sayılanı, gerekeni, geri açma engelini yazar', () => {
    const d = { isEmriId: 5, emirId: 7, opNo: 27, sayilan: 5, gereken: 9, eksik: 4, partiler: ['ORN-IS-7/1'], engel: null };
    const s = eksikDalSatiri(d);
    assert.deepEqual([s.neden, s.emirId, s.opNo, s.miktar, s.elde, s.sevkEdildi], ['eksik-dal', 7, 27, '4', true, false]);
    assert.deepEqual(s.ayrinti, ['Sayılan 5, gereken 9', 'Ayrı ilerleyen parti: ORN-IS-7/1']);
    assert.deepEqual(eksikDalSatiri({ ...d, engel: 'Kapanış onaylı.' }).ayrinti, ['Sayılan 5, gereken 9', 'Ayrı ilerleyen parti: ORN-IS-7/1', 'Kapanış onaylı.']);
  });

  test('5654: kararı bekleyen hatalı parça takılı sayılmaz; önce kendi lotundan, sonra hatanın önceki operasyonundan düşülür', () => {
    const y = (opNo: number | null, lot: string, adet: string): GecenIsYeri => ({ opNo, lot, yer: 'ORN-IST', isler: null, cikis: null, kalite: 'karar_bekliyor', adet });
    const takili = (opNo: number | null, ...yerler: GecenIsYeri[]) => gecen({ neden: 'takili', opNo, adet: '0', yerler });
    const h = (adet: number, opNo = 20, ...lotlar: string[]) => ({ kok: 7, opNo, adet, lotlar });
    const kalan = (l: readonly GecenIs[], ...hatalilar: ReturnType<typeof h>[]) => kararBekleyeniDus(l, hatalilar).map((g) => [g.opNo, g.adet, g.yerler.map((x) => `${String(x.lot)}:${x.adet}`).join(' ')]);
    assert.deepEqual(kalan([takili(10, y(10, 'A', '3.00'))], h(3)), [], 'hepsi kararını bekliyor');
    assert.deepEqual(kalan([takili(10, y(10, 'A', '3.00'), y(10, 'H', '3.00'))], h(3, 20, 'H')), [[10, '3', 'A:3']], 'lotu bilinen kendi lotundan');
    assert.deepEqual(kalan([takili(10, y(10, 'A', '2.00')), takili(null, y(null, 'U', '3.00')), takili(20, y(20, 'A', '1.00'))], h(3)), [[null, '3', 'U:3']], 'önceki operasyondan, sonra ilerlediği yerden; en son üründen');
    // Lotu bilinmeyen kayıt önce gelse de ötekinin lotunu almaz.
    assert.deepEqual(kalan([takili(10, y(10, 'H', '2.00'), y(10, 'A', '5.00'))], h(3), h(2, 20, 'H')), [[10, '2', 'A:2']]);
    const oteki = [gecen({ neden: 'takili', kok: 2 }), gecen({ neden: 'gecmis' }), gecen({ neden: 'takili', kol: 'ORN-1/1' })];
    assert.deepEqual(kararBekleyeniDus(oteki, [h(9)]), oteki, 'başka işin, başka nedenin ve katılmış kolun satırı değişmez');
    assert.deepEqual(kararBekleyeniDus([takili(10, y(10, 'A', '5.00'))], [h(3)]).map((g) => gecenSatiri(g, NOLAR).ayrinti),
      [['Fazladan karar bekliyor görünüyor', 'Bu işte hatalı ayrılan 3 adet kalite kararını bekliyor; önce o karar verilmeli', 'Üretimde, OP 10 sonrası: 2 adet karar bekliyor, lot A, ORN-IST']]);
  });

  test('önce bakılacaklar üsttedir, sonra iş ve operasyon sırası', () => {
    assert.deepEqual(BAKILACAK_IS_NEDENLERI.filter((n) => !onceMi(n)), ['kararda', 'takili', 'girmeyen', 'eksik-teslim', 'donen-malzeme', 'eksik-dal']);
    const tam = <T extends { neden: (typeof BAKILACAK_IS_NEDENLERI)[number] }>(s: T, emirNo: string) => ({ ...s, once: onceMi(s.neden), emirNo, birim: null });
    const karisan = (opNo: number) => karisanSatiri({ neden: 'karismis', kok: 1, opNo, adet: '1', serbest: '1', kirmizi: '0', urunde: '0' });
    const l = [
      tam(gecenSatiri(gecen({ neden: 'takili' }), NOLAR), 'ORN-1'), tam(karisan(20), 'ORN-2'), tam(karisan(10), 'ORN-2'),
      tam(islemeyenLotSatiri({ uygunsuzluk: 'u', alisLotu: 'a', uretimLotu: 'l', emirId: 1, malzemeId: 2, miktar: '5' }), 'ORN-1'),
    ].sort(satirSirasi);
    assert.deepEqual(l.map((s) => [s.neden, s.opNo]), [['alis-lotu', null], ['karismis', 10], ['karismis', 20], ['takili', 10]]);
  });
});
