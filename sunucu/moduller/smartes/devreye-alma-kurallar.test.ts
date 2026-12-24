import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bitmisSecimi, CORE_FAZLA, farkSecimi, GECMIS_OKUNUYOR, girdiSecimi, onSecimi, SAYIM_ESKI, sayimFarki, sonrakiAralik, yetmeyenIletisi } from './devreye-alma-kurallar.ts';

describe('devreye alma: sayım farkı (4760)', () => {
  const g = { smartes: 130, core: 100, dusen: 0, telafi: 0, bekleyen: 12, terminalde: 0, sonradan: { enAz: 0, enCok: 0 }, gecmisBitti: true, gecmisHata: null, sayimGuncel: true };
  test('fark SmartES eksi CORE eksi bekleyendir', () => {
    assert.deepEqual(sayimFarki(g), { fark: 18, engel: null });
    assert.deepEqual(sayimFarki({ ...g, smartes: null }), { fark: null, engel: null }, 'SmartES satırı olmayan adım');
  });
  test('4851: terminalde sayıldığı için yazılmayan adet fark sayılmaz; SmartES adedi ondan önce okunduysa da uydurulmaz', () => {
    assert.deepEqual(sayimFarki({ ...g, smartes: 15, core: 10, bekleyen: 0, terminalde: 5 }), { fark: 0, engel: null });
    assert.deepEqual(sayimFarki({ ...g, smartes: 10, core: 10, bekleyen: 0, terminalde: 5, sonradan: { enAz: 0, enCok: 5 } }), { fark: 0, engel: null });
  });
  test('4770 K31b: telafi SmartES farkı sayılmaz; azı ve fazlası', () => {
    assert.deepEqual(sayimFarki({ ...g, smartes: 50, core: 45, telafi: -5, bekleyen: 0 }), { fark: 0, engel: null });
    assert.deepEqual(sayimFarki({ ...g, smartes: 50, core: 60, telafi: 10, bekleyen: 0 }), { fark: 0, engel: null });
    assert.deepEqual(sayimFarki({ ...g, smartes: 52, core: 60, telafi: 10, bekleyen: 0 }), { fark: 2, engel: null });
  });
  test('4770 K31b: sağlamdan sonradan düşen adet SmartES farkı sayılmaz', () => {
    assert.deepEqual(sayimFarki({ ...g, smartes: 50, core: 47, dusen: 3, bekleyen: 0 }), { fark: 0, engel: null });
    assert.deepEqual(sayimFarki({ ...g, smartes: 50, core: 10, dusen: 50, telafi: 10, bekleyen: 0 }), { fark: 0, engel: null });
  });
  test('4770 K31b: SmartES adedi son sayımlardan önce okunduysa fark, kesin olan kadardır', () => {
    const f = (smartes: number, core: number, ...sayimlar: number[]) => sayimFarki({ ...g, smartes, core, sonradan: sonrakiAralik(sayimlar.map((adet) => ({ no: 'ORN-1', adet }))), bekleyen: 0 });
    assert.deepEqual(f(50, 60, 10), { fark: 0, engel: null }, 'artan sayım adette yok');
    assert.deepEqual(f(55, 50, -5), { fark: 0, engel: null }, 'azalan sayım adette yok');
    assert.deepEqual(f(100, 105, 10), { fark: 0, engel: null }, 'bir kısmı adette var');
    assert.deepEqual(f(110, 105, 3), { fark: 5, engel: null });
    assert.deepEqual(f(50, 60, 4), { fark: -6, engel: CORE_FAZLA });
    assert.deepEqual(f(60, 55, 10, -5), { fark: 0, engel: null }, 'artıp azalan: adet ikisinin arasında okunmuş');
    assert.deepEqual(f(40, 45, -10, 5), { fark: 0, engel: null }, 'azalıp artan');
    assert.deepEqual(sonrakiAralik([{ no: 'ORN-1', adet: 10 }, { no: 'ORN-2', adet: -5 }, { no: 'ORN-1', adet: -4 }]), { enAz: -9, enCok: 6 }, 'iş emirleri ayrı okunur');
  });
  test('yazılamayan farkın nedeni; geçmiş okuması hatası kendi metniyle, eski okuma eksi farktan önce söylenir', () => {
    assert.deepEqual(sayimFarki({ ...g, gecmisBitti: false }), { fark: 18, engel: GECMIS_OKUNUYOR });
    assert.deepEqual(sayimFarki({ ...g, gecmisBitti: false, gecmisHata: 'ORN hata' }), { fark: 18, engel: 'ORN hata' });
    assert.deepEqual(sayimFarki({ ...g, sayimGuncel: false }), { fark: 18, engel: SAYIM_ESKI });
    assert.deepEqual(sayimFarki({ ...g, smartes: 90 }), { fark: -22, engel: CORE_FAZLA });
    assert.deepEqual(sayimFarki({ ...g, smartes: 112, gecmisBitti: false }), { fark: 0, engel: null }, 'farkı olmayan adım engelli görünmez');
  });
  test('seçim metni: boş hiçbiri, tekrarlanan adım geçersiz', () => {
    assert.deepEqual(farkSecimi(''), new Map());
    assert.deepEqual(farkSecimi('7:10,8:3'), new Map([[7, 10], [8, 3]]));
    assert.equal(farkSecimi('7:10,7:3'), null);
  });
  test('hammadde seçimi: yer verilmemişse öneri sırası, lotsuz yer 0 lotla; aynı satır iki kez geçerse geçersiz', () => {
    assert.deepEqual(girdiSecimi(''), new Map());
    assert.deepEqual(girdiSecimi('7:3:10,7:4:0,8:3:5:6:0,9:3:5:6:2'), new Map([
      ['7:3', { adet: 10, yer: null }], ['7:4', { adet: 0, yer: null }], ['8:3', { adet: 5, yer: { konumId: 6, partiId: null } }], ['9:3', { adet: 5, yer: { konumId: 6, partiId: 2 } }],
    ]));
    assert.equal(girdiSecimi('7:3:10,7:3:5:6:2'), null);
  });
  test('ara parça seçimi öncül başınadır (birleşmede dal başına bir satır)', () => {
    assert.deepEqual(onSecimi(''), new Map());
    assert.deepEqual(onSecimi('7:10:4,7:20:0'), new Map([['7:10', 4], ['7:20', 0]]));
    assert.equal(onSecimi('7:10:4,7:10:4'), null);
  });
  test('bitmiş parça seçimi: boş metin seçim değildir, 0 satırı çıkarır, yer verilmemişse null', () => {
    assert.equal(bitmisSecimi(''), null);
    assert.deepEqual(['0', '12', '12:5'].map(bitmisSecimi), [{ adet: 0, konumId: null }, { adet: 12, konumId: null }, { adet: 12, konumId: 5 }]);
  });
  test('yetmeyen satırın iletisi eksik miktarı ve birimi söyler', () => {
    assert.equal(yetmeyenIletisi({ opNo: 10, ad: 'ORN çubuk', eksik: '7.5', birim: 'kg' }), 'OP 10 · ORN çubuk: CORE stoğunda 7,5 kg eksik. Hiçbir şey yazılmadı.');
    assert.match(yetmeyenIletisi({ opNo: 10, ad: 'ORN', eksik: '3', birim: null }), /stoğunda 3 eksik/);
  });
});
