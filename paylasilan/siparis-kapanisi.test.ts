import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { kapanisMetni, siparisKapanisi } from './siparis-kapanisi.ts';

const satir = (miktar: string, gelen: string | null, birim = 'adet') => ({ miktar, gelen, birim });
describe('kalanı kapatılan sipariş (5692)', () => {
  test('açık ve tam gelen siparişte kapanış yoktur; teslim kaydı varsa "kalanı", yoksa "gelmeden"', () => {
    assert.equal(siparisKapanisi({ kapatildi: false, tamGeldi: false, teslimVar: true }), null);
    assert.equal(siparisKapanisi({ kapatildi: true, tamGeldi: true, teslimVar: true }), null);
    assert.equal(siparisKapanisi({ kapatildi: true, tamGeldi: false, teslimVar: true }), 'kalani');
    assert.equal(siparisKapanisi({ kapatildi: true, tamGeldi: false, teslimVar: false }), 'gelmeden');
  });
  test('gelen miktar: aynı birim toplanır, fazla gelen ötekinin eksiğini örtmez, birimler farklıysa kalem sayılır', () => {
    assert.equal(kapanisMetni('kalani', [satir('10', '5')]), 'Kalanı kapatıldı, 5 / 10 geldi');
    assert.equal(kapanisMetni('kalani', [satir('10', '14'), satir('10', null)]), 'Kalanı kapatıldı, 10 / 20 geldi');
    assert.equal(kapanisMetni('kalani', [satir('0.1', '0.1', 'kg'), satir('0.2', '0.2', 'kg'), satir('1', '0', 'kg')]), 'Kalanı kapatıldı, 0,3 / 1,3 geldi');
    assert.equal(kapanisMetni('kalani', [satir('10', '10'), satir('4', '2', 'kg'), satir('3', null, 'm')]), 'Kalanı kapatıldı, 1 / 3 kalem tam geldi');
  });
  test('geleni iade edilmiş siparişte miktar değil iade yazar; hiç gelmeyende yalnız ad', () => {
    assert.equal(kapanisMetni('kalani', [satir('10', '0')]), 'Kalanı kapatıldı, gelen iade edildi');
    assert.equal(kapanisMetni('gelmeden', [satir('10', null)]), 'Gelmeden kapatıldı');
  });
});
