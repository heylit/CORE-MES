import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  type LogoSatirDurumu, satirinLogoOnayi, siparisinLogodakiHali, siparisLogodanFarkli, teklifinLogodakiHali, teklifLogodanFarkli,
} from './otomatik-alma/kurallar.ts';

// 4635 D3-D4 (saf): Logo'daki belgenin aynadan çıkan hali. Veri uydurmadır.
const satir = (ek: Partial<LogoSatirDurumu> = {}): LogoSatirDurumu =>
  ({ ref: 1, kod: 'ORN-1', miktar: '10', sevkEdilen: '0', kapali: false, iptal: false, onayDurumu: 4, ...ek });
const hal = (satirlar: LogoSatirDurumu[] | null, ek: { yok?: boolean; iptal?: boolean | null } = {}) =>
  siparisinLogodakiHali({ yok: false, iptal: false, satirlar, ...ek });

describe('4635 D3: siparişin Logo\'daki hali', () => {
  test('LGD-1 hepsi açık Açık; biri sevkli ya da kapalı Kısmi; hepsi kapalı ya da bütünü sevkli Kapandı', () => {
    assert.equal(hal([satir(), satir()])?.hal, 'acik');
    assert.equal(hal([satir({ sevkEdilen: '4' }), satir()])?.hal, 'kismi');
    assert.equal(hal([satir({ kapali: true }), satir()])?.hal, 'kismi');
    assert.equal(hal([satir({ kapali: true }), satir({ sevkEdilen: '10.000' })])?.hal, 'kapandi');
    assert.equal(hal([satir({ miktar: '0', sevkEdilen: '0' })])?.hal, 'acik');
  });
  test('LGD-2 iptal satır sayılmaz; bütün satırlar ya da başlık iptalse İptal; silinen fiş Yok', () => {
    assert.equal(hal([satir({ iptal: true, sevkEdilen: '3' }), satir()])?.hal, 'acik');
    assert.equal(hal([satir({ iptal: true })])?.hal, 'iptal');
    assert.equal(hal([satir()], { iptal: true })?.hal, 'iptal');
    assert.equal(hal([satir()], { yok: true, iptal: true })?.hal, 'yok');
  });
  test('LGD-3 satırı okunmamış ya da satırsız siparişin hali bilinmiyor; sıfır yazılmaz', () => {
    assert.equal(hal(null), null);
    assert.equal(hal([]), null);
    assert.equal(hal([], { iptal: null }), null);
  });
  test('LGD-4 öneri ve sevk edilemez yalnız açık satırda sayılır; hepsi öyleyse hal odur', () => {
    assert.deepEqual(hal([satir({ onayDurumu: 1 }), satir({ onayDurumu: 1 })]), { hal: 'oneri', oneri: 2, sevkEdilemez: 0 });
    assert.deepEqual(hal([satir({ onayDurumu: 2 })]), { hal: 'sevk-edilemez', oneri: 0, sevkEdilemez: 1 });
    assert.deepEqual(hal([satir({ onayDurumu: 2 }), satir({ onayDurumu: 1, kapali: true })]), { hal: 'kismi', oneri: 0, sevkEdilemez: 1 });
    assert.deepEqual([satirinLogoOnayi(1), satirinLogoOnayi(2), satirinLogoOnayi(4), satirinLogoOnayi(0), satirinLogoOnayi(null)],
      ['oneri', 'sevk-edilemez', 'sevk-edilebilir', null, null]);
  });
  test('LGD-5 fark: Logo\'da biten ama CORE\'da açık, CORE\'da biten ama Logo\'da açık sipariş', () => {
    assert.deepEqual((['acik', 'kismi', 'kapandi', 'iptal', 'yok'] as const).map((h) => siparisLogodanFarkli('onayli', h)), [false, false, true, true, true]);
    assert.deepEqual((['acik', 'kismi', 'kapandi', 'iptal', 'yok'] as const).map((h) => siparisLogodanFarkli('kapandi', h)), [true, true, false, true, true]);
    assert.deepEqual((['acik', 'kapandi', 'iptal', 'yok'] as const).map((h) => siparisLogodanFarkli('iptal', h)), [true, true, false, false]);
  });
});

describe('4635 D4: teklifin Logo\'daki hali', () => {
  test('LGD-6 kod eşlemesi; tanınmayan kod ve boş durum bilinmiyor', () => {
    const t = (logoDurumu: number | null, ek: { yok?: boolean; iptal?: boolean } = {}) => teklifinLogodakiHali({ yok: false, iptal: false, logoDurumu, ...ek });
    assert.deepEqual([t(0), t(1), t(2), t(3), t(4), t(null)], ['teklif-oneri', 'onay-bekliyor', 'onaylanmadi', null, 'onaylandi', null]);
    assert.deepEqual([t(4, { iptal: true }), t(4, { yok: true })], ['iptal', 'yok']);
  });
  test('LGD-7 fark CORE\'un beklediği duruma göredir; öneri ve onay bekliyor kararsız teklifle çelişmez', () => {
    const f = (b: 1 | 2 | 4) => (['teklif-oneri', 'onay-bekliyor', 'onaylanmadi', 'onaylandi', 'iptal'] as const).map((h) => teklifLogodanFarkli(b, h));
    assert.deepEqual(f(1), [false, false, true, true, true]);
    assert.deepEqual(f(2), [true, true, false, true, false]);
    assert.deepEqual(f(4), [true, true, true, false, true]);
  });
});
