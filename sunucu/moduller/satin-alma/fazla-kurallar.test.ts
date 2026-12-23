import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fazlaDurumu, fazlaHesabi, fazlaKabuluGecerliMi } from './fazla-kurallar.ts';

describe('4827 siparişten fazla (kurallar)', () => {
  const adet = { miktar: '7', birim: 'adet', islenenBirimi: null };
  const t = (net: string, stokNet = net, stoksuz = net === stokNet) => ({ net, stokNet, stoksuz });

  test('fazla net teslimin siparişi aşan kısmıdır; teslim yoksa gerçekleşen de yoktur', () => {
    assert.deepEqual(fazlaHesabi(adet, [t('5'), t('4')]), { gerceklesen: '9', fazla: '2', karsilastirilamadi: false });
    assert.deepEqual(fazlaHesabi(adet, [t('7')]), { gerceklesen: '7', fazla: null, karsilastirilamadi: false });
    assert.deepEqual(fazlaHesabi(adet, []), { gerceklesen: null, fazla: null, karsilastirilamadi: false });
  });

  test('çevrilen teslimde bir stok biriminin yüzde birine kadar fark yuvarlamadır; stok karşılığı yazılmamışsa pay yoktur', () => {
    const kg = { miktar: '33.33', birim: 'kg', islenenBirimi: null };
    assert.equal(fazlaHesabi(kg, [t('33.333', '10')]).fazla, null);
    assert.equal(fazlaHesabi(kg, [t('33.37', '10')]).fazla, '0.04');
    assert.equal(fazlaHesabi(kg, [t('33.333')]).fazla, '0.003');
  });

  test('fason siparişinde stok birimiyle yazılmış eski teslim karşılaştırılamaz; birim aynıysa ya da karşılığı yazılıysa hesaplanır', () => {
    const f = { miktar: '40', birim: 'kg', islenenBirimi: 'adet' };
    assert.deepEqual(fazlaHesabi(f, [t('100')]), { gerceklesen: '100', fazla: null, karsilastirilamadi: true });
    assert.equal(fazlaHesabi({ ...f, islenenBirimi: ' KG ' }, [t('100')]).fazla, '60');
    assert.equal(fazlaHesabi(f, [t('50', '100')]).fazla, '10');
    assert.equal(fazlaHesabi(f, [t('30')]).karsilastirilamadi, false, 'aşmayan teslimde söylenecek bir şey yok');
  });

  test('kabul: aynı ya da düzeltmeyle azalan fazlada geçer; artışta, yeni malda, kapanıp açılınca ve sipariş miktarı değişince geçmez', () => {
    const k = (sonraki: string[], simdi: { miktar?: string; fazla?: string } = {}) =>
      fazlaKabuluGecerliMi({ siparisMiktari: '7.0000', fazla: '5.0000', sonraki }, { miktar: '7', fazla: '5', ...simdi });
    assert.equal(k([]), true);
    assert.equal(k(['-2'], { fazla: '3' }), true);
    assert.equal(k(['1'], { fazla: '6' }), false);
    assert.equal(k(['-3', '2'], { fazla: '4' }), false);
    assert.equal(k(['-5', '0'], { fazla: '1' }), false);
    assert.equal(k([], { miktar: '8', fazla: '4' }), false);
    assert.equal(k([], { fazla: '5.5' }), false, 'hareketsiz artış da geçmez');
  });

  test('durum: kabul edilmemiş teslim fazlası ya da bildirim açıktır; karşılaştırılamayan ancak bildirim kapandıysa öyle okunur', () => {
    const d = (x: Partial<Parameters<typeof fazlaDurumu>[0]>) => fazlaDurumu({ fazla: null, fazlaKabul: false, karsilastirilamadi: false, acikBildirim: false, ...x });
    assert.deepEqual([d({ fazla: '2' }), d({ fazla: '2', fazlaKabul: true }), d({ fazla: '2', fazlaKabul: true, acikBildirim: true }), d({ karsilastirilamadi: true }), d({ karsilastirilamadi: true, acikBildirim: true }), d({})],
      ['acik', 'kabul', 'acik', 'karsilastirilamadi', 'acik', 'kabul']);
  });
});
