import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  KART_ADEDI_FAZLA,
  bolunenLotAdedi,
  fasonTeslimMiktari,
  kartAdediEngeli,
  kartAdediOnerisi,
  receteDisiLot,
  receteDisiMetni,
} from './kurallar.ts';

describe('4348 A1: reçete dışı lot', () => {
  test('girdide ya da onaylı ikamede (ana ya da alternatif) olan malzeme reçete içidir; reçetesiz emirde denetim yok', () => {
    const ikame = [{ anaMalzemeNo: 5, alternatifMalzemeNo: 6 }];
    assert.equal(receteDisiLot([1, 2], [], 1), false, 'girdi');
    assert.equal(receteDisiLot([1, 2], [], 3), true, 'girdide yok');
    assert.equal(receteDisiLot([1, 6], ikame, 5), false, 'ikamenin ana kartı');
    assert.equal(receteDisiLot([1, 5], ikame, 6), false, 'ikamenin alternatifi');
    assert.equal(receteDisiLot([1, 2], ikame, 7), true, 'başka ikamenin dışında');
    assert.equal(receteDisiLot(null, [], 3), false, 'emir okunamadı');
    assert.equal(receteDisiLot([], [], 3), false, 'girdisiz emir');
  });
  test('metin malzemeyi ve emri adıyla söyler', () => {
    assert.equal(receteDisiMetni('ORN çubuk', 'ORN-UE-1'), 'ORN çubuk emir ORN-UE-1 reçetesinde yok. Yanlış lot olabilir.');
  });
  test('reçete dışı kartın adet önerisi emrin kalanını geçmez (girdisi bilinmeyen malzemede brüt yok)', () => {
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 4, brut: null, miktar: '500' }), 6);
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 10, brut: null, miktar: '500' }), null);
  });
});

describe('3337-3 a: kart adedi önerisi', () => {
  test('lot miktarının karşıladığı parça emrin kalanıyla sınırlı; bilinmeyende kalan; pozitif değilse null', () => {
    // Emir 10 adet, parça başı 2 kg (brüt 20): 8 kg lot 4 parça taşır.
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 0, brut: 20, miktar: '8.000' }), 4);
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 8, brut: 20, miktar: '8.000' }), 2, 'kalan sınırlar');
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 3, brut: null, miktar: '8.000' }), 7, 'girdi bilinmezse kalan');
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 3, brut: 20, miktar: null }), 7, 'miktar bilinmezse kalan');
    assert.equal(kartAdediOnerisi({ emirAdet: 3, ayrilmis: 0, brut: 1.5, miktar: '1.5' }), 3, 'ondalık bölme tam çıkar');
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 10, brut: 20, miktar: '8' }), null);
    assert.equal(kartAdediOnerisi({ emirAdet: 10, ayrilmis: 0, brut: 20, miktar: '1' }), null, 'bir parçaya yetmeyen lot');
  });
  test('bölünen lottan ayrılan adet emrin kalanına bakmaz; üst lotun kalanını geçmez, bilinmeyende uydurulmaz', () => {
    assert.equal(bolunenLotAdedi({ ustKalan: 10, miktar: '8.000', adetBasina: 2 }), 4);
    assert.equal(bolunenLotAdedi({ ustKalan: 3, miktar: '8.000', adetBasina: 2 }), 3);
    assert.equal(bolunenLotAdedi({ ustKalan: null, miktar: '8.000', adetBasina: 2 }), 4, 'üst lotun adedi bilinmese de ayrılanınki bellidir');
    assert.equal(bolunenLotAdedi({ ustKalan: 10, miktar: '1.5', adetBasina: 0.5 }), 3, 'ondalık bölme tam çıkar');
    assert.equal(bolunenLotAdedi({ ustKalan: 10, miktar: '1', adetBasina: 2 }), null, 'bir parçaya yetmeyen miktar');
    assert.equal(bolunenLotAdedi({ ustKalan: 10, miktar: '8', adetBasina: null }), null);
  });
  test('depocunun adedi emrin adedini geçemez', () => {
    assert.equal(kartAdediEngeli(10, 10), null);
    assert.equal(kartAdediEngeli(11, 10), KART_ADEDI_FAZLA);
  });
});

describe('fason dönüşünün siparişe teslimi (4828)', () => {
  const kart = { stokBirimi: 'kg', kgBasina: 1, birimKg: null, alisBirimi: 'Boy', alisKatsayisi: '10' };
  const teslim = (siparisBirimi: string, k: Parameters<typeof fasonTeslimMiktari>[0]['kart'] = kart) => fasonTeslimMiktari({ adet: '2', stokMiktari: '5', siparisBirimi, kart: k });
  test('adet siparişe dönen adet, öteki birime kartın karşılığı; bilinmeyen birim null', () => {
    assert.deepEqual(['adet', ' ADET ', 'kg', 'boy', 'm2'].map((b) => teslim(b)), ['2', '2', '5', '0.5', null]);
  });
  test('parça başına birden çok birim giden adetli kartta da sipariş adedi dönen adettir', () => {
    assert.equal(teslim('adet', { ...kart, stokBirimi: 'adet', kgBasina: null }), '2');
  });
  test('kartı ya da stok birimi bilinmeyen dönüş yalnız adet siparişe yazılır', () => {
    assert.deepEqual([teslim('adet', undefined), fasonTeslimMiktari({ adet: '2', stokMiktari: '5', siparisBirimi: 'kg', kart: undefined }), teslim('kg', { ...kart, stokBirimi: null })], ['2', null, null]);
  });
});
