import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { AdimYonetimi } from '../uretim-emirleri/disari.ts';
import { devirSiniri, esitlemedenOnceMi, hareketKapanmasi, kapanmaNedeni, ortakPay } from './devralma-kurallar.ts';
import { yenidenAcilmaMetni } from './kurallar.ts';

const y = (ek: Partial<AdimYonetimi> = {}): AdimYonetimi => ({ devralindi: true, sayim: 'al', sinir: null, esitlemeAni: null, sahip: 'acik', durakladi: false, ...ek });
const an = (g: number) => new Date(Date.UTC(2030, 0, g));

describe('4850 devralınan emirde SmartES kaydı', () => {
  test('kapanma: SmartES yönetirken yok; Durdur\'da her kayıt, Al\'da yalnız terminalin ya da elle girişin saydığı çalışma', () => {
    assert.deepEqual([kapanmaNedeni(null), kapanmaNedeni(y({ devralindi: false, sayim: null, sahip: 'terminal' }))], [null, null]);
    // Devralma sürerken okuma turunun elinde kalan kayıt da kapanır.
    assert.deepEqual((['smartes', 'acik', 'terminal', null] as const).map((sahip) => kapanmaNedeni(y({ sayim: 'durdur', sahip }))), Array(4).fill('devralma'));
    assert.deepEqual((['smartes', 'acik', null, 'terminal', 'elle'] as const).map((sahip) => kapanmaNedeni(y({ sahip }))), [null, null, null, 'baska-kanal', 'baska-kanal']);
  });
  test('duraklatılmış işte SmartES duruşu kapanır, devam ve bitiş yazılır', () => {
    assert.deepEqual(['ayar', 'duraklat', 'durdur', 'devam', 'bitir'].map((t) => hareketKapanmasi(y({ durakladi: true }), t)), ['devralma', 'devralma', 'devralma', null, null]);
    assert.equal(hareketKapanmasi(y(), 'duraklat'), null);
  });
  test('sınır: Durdur\'da hiçbir kayıt alınmaz; Al\'da sınırdan, sınır yoksa açılıştan sonra başlayan', () => {
    assert.equal(devirSiniri(y({ sayim: 'durdur' }), an(1)), null);
    assert.deepEqual([devirSiniri(y(), an(1)), devirSiniri(y({ sinir: an(3) }), an(1)), devirSiniri(y({ sinir: an(1) }), an(2))], [an(1), an(3), an(2)]);
  });
  test('eşitlemeden önce başlamış kayıt', () => {
    assert.deepEqual([an(1), an(2), an(3), null].map((b) => esitlemedenOnceMi(y({ esitlemeAni: an(2) }), b)), [true, false, false, false]);
    assert.equal(esitlemedenOnceMi(y(), an(1)), false);
  });
  test('ortak pay yalnız aynı yönde', () => {
    assert.deepEqual([ortakPay(7, 10), ortakPay(-3, -2), ortakPay(3, -2), ortakPay(0, 5)], [7, -2, 0, 0]);
  });
});

test('SmartES biten işi açınca metin: emir bitmişse yazılır, malzeme cümlesi yalnız ayırma eksik geldiyse eklenir (5098)', () => {
  assert.equal(yenidenAcilmaMetni(false, null), null);
  for (const a of ['yok', 'tam'] as const) assert.equal(yenidenAcilmaMetni(true, null, a), 'Emir bitmişti, SmartES üretimi sürdürüyor.');
  const eksik = yenidenAcilmaMetni(true, 'ORN-T1', 'eksik')!;
  assert.match(eksik, /tamamı geri gelmedi/);
  assert.match(eksik, /Telafi emri ORN-T1 açık/);
});
